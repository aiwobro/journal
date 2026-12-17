"""One authenticated request. Immutable chunk plan, private original and manifest-last commit."""
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import resource
import shutil
import subprocess
import sys
from fractions import Fraction

MiB = 1024**2
LIMIT, CHUNK, QUOTA = 300*MiB, 2*MiB, 5*1024*MiB
os.umask(0o077)
for kind, cap in [(resource.RLIMIT_AS, 768*MiB), (resource.RLIMIT_CPU, 520),
                  (resource.RLIMIT_FSIZE, LIMIT+MiB), (resource.RLIMIT_NOFILE, 64)]:
    resource.setrlimit(kind, (cap, cap))


def require(ok, code=2):
    if not ok:
        sys.exit(code)


def take(folder):
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        sys.exit(4)
    # Keep the lock for the worker's lifetime.


def digest(data):
    return hashlib.sha256(data).hexdigest()


def sync_write(path, data):
    with path.open('wb') as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())


def commit(path, data):
    temp = path.with_suffix('.pending')
    sync_write(temp, json.dumps(data).encode())
    temp.rename(path)
    os.fsync(os.open('.', os.O_RDONLY | os.O_DIRECTORY))


def worker(tool, args, src, out, timeout):
    src.seek(0)
    drop = dict(user=65534, group=65534, extra_groups=[]) if os.getuid() == 0 else {}
    subprocess.run(['/usr/bin/'+tool, '-v', 'error', '-max_alloc', str(32*MiB), *args],
                   stdin=src, stdout=out, stderr=subprocess.DEVNULL, check=True, cwd='/',
                   env={'LANG':'C', 'MALLOC_ARENA_MAX':'2'}, timeout=timeout, **drop)
    out.seek(0)


source = ['-threads', '1', '-protocol_whitelist', 'fd', '-f', 'mov', '-enable_drefs', '0', '-use_absolute_path', '0']
read = ['-nostdin', '-xerror', '-filter_threads', '1', *source, '-err_detect', 'explode', '-i', 'fd:']


def probe(src, final=False):
    # No raw probe report returned to Node. Original tags remain in the private source.
    with os.fdopen(os.open('.', os.O_TMPFILE | os.O_RDWR, 0o600), 'w+b') as out:
        entries = ('format=duration:stream=codec_name,codec_type,profile,level,width,height,pix_fmt,field_order,'
                   'color_transfer,color_primaries,color_space,avg_frame_rate,r_frame_rate,nb_frames,duration,'
                   'sample_aspect_ratio,sample_rate,channels,codec_tag_string:stream_disposition=attached_pic:'
                   'stream_side_data=rotation,side_data_type')
        if final:
            entries += ':format_tags:stream_tags'
        worker('ffprobe', [*source, '-show_entries', entries, '-of', 'json', 'fd:'], src, out, 15)
        require(os.fstat(out.fileno()).st_size <= 128*1024)
        result = json.load(out)
    streams = result['streams']
    videos = [s for s in streams if s['codec_type'] == 'video']
    sounds = [s for s in streams if s['codec_type'] == 'audio']
    require(len(videos) == 1 and len(sounds) <= 1 and len(streams) <= 6)
    require(all(s['codec_type'] in ('video','audio','data') for s in streams))
    if sounds:
        a = sounds[0]
        require(a['codec_name'] == 'aac' and a['profile'] == 'LC' and a['channels'] in (1,2)
                and 8000 <= int(a['sample_rate']) <= 48000)
    v = videos[0]
    require(not v['disposition']['attached_pic'] and v['codec_name'] in ('hevc','h264'))
    require(v['pix_fmt'] == 'yuv420p' and v.get('field_order','unknown') in ('progressive','unknown'))
    require(v.get('sample_aspect_ratio','1:1') in ('1:1','N/A'))
    require(v.get('color_transfer') in (None,'bt709','smpte170m','unknown','bt470bg','iec61966-2-1'))
    require(not any(v.get(k,'').startswith('bt2020') for k in ('color_space','color_primaries')))
    require(v.get('codec_tag_string') in ('avc1','hvc1','hev1'))
    rotation = 0
    for item in v.get('side_data_list', []):
        require(item['side_data_type'] in ('Display Matrix','CPB properties'))
        if item['side_data_type'] == 'Display Matrix':
            rotation = item['rotation']
            require(rotation in (0,90,-90,180,-180))
    w,h = v['width'],v['height']
    require(16 <= min(w,h) <= 1080 and max(w,h) <= 1920 and not (w%2 or h%2))
    if abs(rotation) == 90:
        w,h = h,w
    duration = float(result['format']['duration'])
    require(0 < duration <= 300 and 0 < float(v['duration']) <= 300)
    require(0 < Fraction(v['avg_frame_rate']) <= 60 and 0 < int(v['nb_frames']) <= 18000)
    if final:
        require(len(streams) == 1+len(sounds) and v['codec_name']=='h264')
        allowed = {'encoder':'Lavc libx264','major_brand':'isom','minor_version':'512','compatible_brands':'isomiso2avc1mp41',
                   'language':'und','vendor_id':'[0][0][0][0]'}
        for part in [result['format'], *streams]:
            tags = part.get('tags', {})
            for k,value in tags.items():
                if k == 'handler_name':
                    require(value in ('VideoHandler','SoundHandler'))
                else:
                    require(k in allowed and allowed[k] == value)
    return dict(width=w, height=h, seconds=duration, audio=bool(sounds), codec=v['codec_name'],
                frames=int(v['nb_frames']), level=v['level'], profile=v['profile'])


def process(src, key, size, available):
    require(src.read(12)[4:8] == b'ftyp')
    info = probe(src)
    convert = info['codec']=='hevc'
    if not convert:
        require(info['profile'] in ('Constrained Baseline','Baseline','Main','High') and info['level'] <= 42)
    # One video and at most one AAC track. No metadata/data tracks, subtitles,
    # chapters, source SEI or stream tags. Reserve index space, never reopen a path.
    args = read + ['-map','0:v:0','-map','0:a:0?','-map_metadata','-1','-map_metadata:s','-1',
                   '-map_chapters','-1','-fflags','+bitexact','-c:a','copy','-metadata:s:v','language=und',
                   '-metadata:s:a','language=und']
    if convert:
        width,height = info['width'],info['height']
        scale = min(1,1280/max(width,height),720/min(width,height))
        dims = [max(2,round(side*scale/2)*2) for side in (width,height)]
        args += ['-vf', 'scale=%d:%d,setsar=1'%tuple(dims), '-c:v','libx264','-preset','veryfast',
                 '-crf','23','-maxrate','5M','-bufsize','8M','-pix_fmt','yuv420p','-threads:v','1','-fps_mode','vfr']
    else:
        args += ['-c:v','copy']
    index_size = 16384 + math.ceil(info['seconds']*3400)
    args += ['-bsf:v','filter_units=remove_types=6','-moov_size',str(index_size),'-f','mp4','fd:']
    # Decode the source, including audio, in addition to stream-copying it.
    if not convert:
        args += ['-map','0:v:0','-map','0:a:0?','-threads','1','-f','null','-']
    elif info['audio']:
        args += ['-map','0:a:0','-threads','1','-f','null','-']
    with open(key+'.mp4','w+b') as clean:
        worker('ffmpeg', args, src, clean, 680)
        os.fsync(clean.fileno())
        output = os.fstat(clean.fileno()).st_size
        require(0 < output <= LIMIT+MiB and output+3*MiB <= available, 3)
        final = probe(clean, True)
        require(abs(final['seconds']-info['seconds']) < .25 and info['audio']==final['audio'])
        require(final['frames']==info['frames'])
        for suffix, edge in [('poster',1280),('thumb',540)]:
            width,height = final['width'],final['height']
            scale = min(1,edge/max(width,height))
            dims = [max(2,round(side*scale/2)*2) for side in (width,height)]
            with open(key+'.'+suffix,'w+b') as image:
                worker('ffmpeg', read + ['-map','0:v:0','-map_metadata','-1','-map_metadata:s','-1',
                    '-frames:v','1','-vf','scale=%d:%d'%tuple(dims),'-threads','1','-c:v','mjpeg',
                    '-q:v','3','-f','image2pipe','fd:'], clean, image, 20)
                require(image.read(2) == b'\xff\xd8' and os.fstat(image.fileno()).st_size <= MiB)
                os.fsync(image.fileno())
    record = {k:final[k] for k in ('width','height','seconds','audio')}
    record.update(key=key, size=size, bytes=output, codec=final['codec'], sourceCodec=info['codec'], converted=convert)
    commit(Path(key+'.json'), record)
    return record


def main(folder, action, key, size, index):
    size, index = int(size), int(index)
    require(0 < size <= LIMIT and re.fullmatch('[0-9a-f]{64}',key))
    require(Path(folder).resolve(strict=True) == Path(folder))
    os.chdir(folder)
    if action == 'finish':
        take('../..')  # same inode as the audio import lock
    take('.')          # quota, offsets and commit are serialized per author
    vault = Path('originals')
    vault.mkdir(mode=0o700, exist_ok=True)
    require(not vault.is_symlink() and vault.is_dir())
    # All files used for restart, resume or replacement must be private regular files.
    for target in [*(Path(key+'.'+suffix) for suffix in ('json','pending','plan','mp4','poster','thumb')),
                   vault / (key+'.original')]:
        require(not target.is_symlink() and (not target.exists() or
                (target.is_file() and target.stat().st_nlink == 1)))
    manifest = Path(key+'.json')
    if manifest.exists():
        require(manifest.stat().st_size <= 8192)
        record = json.loads(manifest.read_text())
        require(record.get('key') == key and record.get('size') == size)
        return record
    entries = [*Path('.').iterdir(), *vault.iterdir()]
    require(all(not p.is_symlink() for p in entries))
    plan = Path(key+'.plan')
    original = vault / (key+'.original')
    require(not plan.exists() or plan.stat().st_size <= 9600)
    require(len(entries) < 6000 and shutil.disk_usage('.').free > 3*1024*MiB+LIMIT, 3)
    used = sum(p.stat().st_size for p in entries)
    count = math.ceil(size/CHUNK)
    if action == 'start':
        data = sys.stdin.buffer.read(9601)
        require(len(data)==64*count and re.fullmatch(b'[0-9a-f]+',data))
        require(digest(str(size).encode()+b':'+data)==key)
        if not plan.exists():
            require(sum(p.suffix=='.plan' for p in entries)<1000 and used+size+len(data) <= QUOTA, 3)
            sync_write(plan, data)
        elif plan.read_bytes()!=data:
            # A killed start request may have left a short plan. Only the
            # SHA-256 preimage matching this key can restore it.
            sync_write(plan, data)
    hashes = plan.read_text()
    require(len(hashes)==64*count and digest((str(size)+':'+hashes).encode())==key)
    def valid(n, block):
        return len(block)==min(CHUNK,size-n*CHUNK) and digest(block)==hashes[n*64:n*64+64]
    if action == 'chunk':
        block = sys.stdin.buffer.read(CHUNK+1)
        require(0 <= index < count and valid(index, block))
        length = original.stat().st_size if original.exists() else 0
        require(index*CHUNK <= length <= (index+1)*CHUNK, 5)
        require(used+max(0,index*CHUNK+len(block)-length) <= QUOTA, 3)
        with original.open('r+b' if original.exists() else 'xb') as f:
            f.seek(index*CHUNK)
            f.write(block)
            f.flush()
            os.fsync(f.fileno())
        os.fsync(os.open(vault, os.O_RDONLY | os.O_DIRECTORY))
        return {'next':index+1}
    if not original.exists():
        return {'next':0}
    with original.open('rb') as src:
        for n in range(count):
            if not valid(n, src.read(CHUNK)):
                return {'next':n}
        require(not src.read(1))
        if action == 'start':
            return {'next':count}
        require(action=='finish')
        remaining = QUOTA-used+sum(p.stat().st_size for p in entries if p.stem==key and p.suffix in ('.mp4','.thumb','.poster'))
        require(remaining > 3*MiB, 3)
        resource.setrlimit(resource.RLIMIT_FSIZE, (min(LIMIT+MiB,remaining-3*MiB),)*2)
        src.seek(0)
        return process(src,key,size,remaining)


if __name__ == '__main__':
    try:
        print(json.dumps(main(*sys.argv[1:])))
    except Exception:
        sys.exit(2)
