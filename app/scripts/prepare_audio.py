"""One bounded, local, stdin-only audio import. No original file on disk."""
import fcntl
import json
import os
from pathlib import Path
import resource
import shutil
import subprocess
import sys
import zipfile

MiB = 1024**2
LIMIT = 30 * MiB
os.umask(0o077)
resource.setrlimit(resource.RLIMIT_AS, (384 * MiB,)*2)
resource.setrlimit(resource.RLIMIT_FSIZE, (32 * MiB,)*2)
resource.setrlimit(resource.RLIMIT_CPU, (14, 15))
resource.setrlimit(resource.RLIMIT_NOFILE, (48, 48))


def memory():
    return os.fdopen(os.memfd_create('audio', os.MFD_CLOEXEC), 'w+b', buffering=0)


def run(src, tool, args, out):
    src.seek(0)
    # Only inherited descriptors, no paths, network, external tracks or application environment.
    drop = dict(user=65534, group=65534, extra_groups=[]) if os.getuid() == 0 else {}
    subprocess.run(['/usr/bin/'+tool, '-v', 'error', '-max_alloc', str(24*MiB), *args],
                   stdin=src, stdout=out, stderr=subprocess.DEVNULL, env={'LANG':'C','MALLOC_ARENA_MAX':'2'},
                   timeout=18, check=True, cwd='/', **drop)
    out.seek(0)


def info(src, fmt):
    with memory() as dest:
        run(src, 'ffprobe', ['-threads','1','-f',fmt,'-protocol_whitelist','fd',
             '-show_entries','stream=codec_name,codec_type,channels,sample_rate,duration:stream_disposition=attached_pic:stream_tags:format_tags:format=duration',
             '-of','json','fd:'], dest)
        if os.fstat(dest.fileno()).st_size > 2*MiB:
            raise ValueError()
        return json.load(dest)


def metadata(src, fmt, size, probe, dest):
    # Keep the original MP4 metadata boxes (including artwork) or ID3/APE
    # blocks, not just normalized fields. Never extract executable file names.
    with zipfile.ZipFile(dest, 'w', compression=zipfile.ZIP_STORED) as archive:
        archive.writestr('tags.json', json.dumps(probe, ensure_ascii=False).encode())
        def save(start, n):
            if n <= 0 or n > 10*MiB or start+n > size or dest.tell()+n > 12*MiB:
                raise ValueError()
            src.seek(start)
            archive.writestr(str(start)+'.bin',src.read(n))
        pos = 0
        if fmt == 'mov':
            for _ in range(2048):
                if pos == size:
                    return
                src.seek(pos)
                head = src.read(8)
                length = int.from_bytes(head[:4],'big') or size-pos
                if length == 1:
                    length = int.from_bytes(src.read(8),'big')
                if length < 8 or pos+length > size:
                    raise ValueError()
                if head[4:] in (b'moov', b'udta', b'meta', b'uuid', b'XMP_'):
                    save(pos, length)
                pos += length
            raise ValueError()
        for _ in range(8):
            src.seek(pos)
            head = src.read(10)
            if not head.startswith(b'ID3'):
                break
            length = 0
            for b in head[6:]:
                if b >= 128:
                    raise ValueError()
                length = length*128 + b
            length += 10 + (10 if head[3] == 4 and head[5] & 16 else 0)
            save(pos,length)
            pos += length
        if size >= 128:
            src.seek(size-128)
            if src.read(3) == b'TAG':
                save(size-128,128)
                size -= 128
        if size >= 32:
            src.seek(size-32)
            tail = src.read(32)
            if tail.startswith(b'APETAGEX'):
                length = int.from_bytes(tail[12:16],'little')
                if tail[23] & 128:
                    length += 32
                save(size-length,length)


def prepare(folder, key, kind, expected):
    if folder.resolve(strict=True) != folder:
        sys.exit(2)
    # Same local cross-process lock as video processing, including across Next bundles.
    lock = os.open(folder.parent.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit(4)
    src, clean, tags = memory(), memory(), memory()
    while chunk := sys.stdin.buffer.read(65536):
        if src.tell()+len(chunk) > expected:
            raise ValueError()
        src.write(chunk)
    if src.tell() != expected or not 0 < expected <= LIMIT:
        raise ValueError()
    fmt = {'mp3':'mp3','m4a':'mov','aac':'aac'}[kind]
    src.seek(0)
    head = src.read(12)
    if fmt == 'mov' and head[4:8] != b'ftyp':
        raise ValueError()
    if fmt != 'mov' and not (head.startswith(b'ID3') or (head[0]==255 and head[1]&224==224)):
        raise ValueError()
    original = info(src, fmt)
    streams = original['streams']
    audio = [s for s in streams if s['codec_type']=='audio']
    if len(audio)!=1 or len(streams)>5 or any(s['codec_type']!='audio' and
            not (s['codec_type']=='video' and s['disposition']['attached_pic']) for s in streams):
        raise ValueError()
    a = audio[0]
    mp3 = fmt == 'mp3'
    if a['codec_name'] != ('mp3' if mp3 else 'aac') or not 1 <= a['channels'] <= 2 or not 8000 <= int(a['sample_rate']) <= 96000:
        raise ValueError()
    metadata(src,fmt,expected,original,tags)
    # Decode to a null sink for validation; stream-copy one audio track for delivery.
    flags = ['-nostdin','-xerror','-filter_threads','1','-threads','1','-err_detect','explode',
             '-protocol_whitelist','fd','-f',fmt,'-i','fd:','-map','0:a:0']
    mux = ['-id3v2_version','0','-write_id3v1','0','-f','mp3'] if mp3 else ['-movflags','+disable_chpl','-f','mp4']
    run(src,'ffmpeg',flags+['-map_metadata','-1','-map_metadata:s:a','-1','-map_chapters','-1',
        '-metadata:s:a:0','language=und','-c:a','copy','-fflags','+bitexact',*mux,'fd:','-map','0:a:0','-threads','1','-f','null','-'],clean)
    result = info(clean, 'mp3' if mp3 else 'mov')
    seconds = float(result['format']['duration'])
    if not 0 < seconds <= 1800 or len(result['streams']) != 1:
        raise ValueError()
    # Only muxer constants may survive; never release source tag values.
    allowed = {'major_brand':'isom','minor_version':'512','compatible_brands':'isomiso2mp41',
               'language':'und','handler_name':'SoundHandler','vendor_id':'[0][0][0][0]'}
    for part in [result['format'], result['streams'][0]]:
        if any(allowed.get(k) != v for k,v in part.get('tags',{}).items()):
            raise ValueError()
    length = os.fstat(clean.fileno()).st_size
    total = length + os.fstat(tags.fileno()).st_size
    items = list(folder.iterdir())
    if any(p.is_symlink() for p in items):
        sys.exit(2)
    if not 0 < length <= LIMIT or len(items) >= 3000 or sum(p.stat().st_size for p in items)+total+4096 > 1024*MiB or shutil.disk_usage(folder).free <= 3*1024*MiB+total+4096:
        sys.exit(3)
    values = {k.lower():v for k,v in original['format'].get('tags',{}).items()}
    label = str(values.get('title',''))[:100]
    record = dict(key=key, label=label, seconds=seconds, format='mp3' if mp3 else 'm4a', size=length)
    for suffix, data in [('audio',clean),('zip',tags)]:
        data.seek(0)
        with (folder/(key+'.'+suffix)).open('xb') as out:
            shutil.copyfileobj(data,out,65536)
    # Write the tiny manifest last. Interrupted/uncommitted files are not addressable.
    (folder/(key+'.json')).open('x').write(json.dumps(record))
    print(json.dumps(record))


if __name__ == '__main__':
    try:
        prepare(Path(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4]))
    except Exception:
        sys.exit(2)
