"""Isolated V6.3 experiment, NOT an upload handler. Run from app/ with python3 -B tests/video-lab.py.
Only generates synthetic footage. Separate transient scopes; no existing media or CMS.
"""
import fcntl
import json
import os
from pathlib import Path
import re
import resource
import select
import signal
import shutil
import subprocess
import sys
import tempfile
import time

MiB = 1024**2
stages = ('avc', 'hevc', 'copy', 'decode', 'poster', 'convert', 'invalid', 'interrupt')
os.umask(0o077)


def lab():
    folder = tempfile.mkdtemp(dir='.runs', prefix='video-lab-')
    print(folder, flush=True)
    for stage in stages:
        available = int(re.search(r'MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text())[1])
        if available < 550*1024 or shutil.disk_usage(folder).free < 3*1024*MiB:
            raise RuntimeError('Insufficient headroom')
        subprocess.run(['systemd-run', '--user', '--scope', '--quiet', '-p', 'MemoryMax=320M',
                        '-p', 'MemorySwapMax=0', '-p', 'CPUQuota=75%', '-p', 'IOWeight=10', '--',
                        'nice', '-n', '14', 'timeout', '-k', '3s', '70s', '/usr/bin/python3', '-IB',
                        __file__, folder, stage], check=True)


def run(tool, args, src, out, check=True):
    if src is not None:
        src.seek(0)
    drop = dict(user=65534, group=65534, extra_groups=[]) if os.getuid() == 0 else {}
    return subprocess.run(['/usr/bin/'+tool, '-v', 'error', '-max_alloc', str(32*MiB), *args],
                          stdin=src if src is not None else subprocess.DEVNULL, stdout=out,
                          cwd='/', env={'LANG': 'C', 'MALLOC_ARENA_MAX': '2'}, timeout=60,
                          stderr=None if check else subprocess.DEVNULL, check=check, **drop)


source = ['-threads', '1', '-protocol_whitelist', 'fd', '-f', 'mov']
base = ['-nostdin', '-xerror', '-filter_threads', '1']
read = base + source + ['-err_detect', 'explode', '-i', 'fd:']
tracks = ['-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_metadata:s', '-1',
          '-map_chapters', '-1', '-fflags', '+bitexact']
# Reserve index space for these short fixtures; don't reopen an fd: URL by filename.
mp4 = ['-moov_size', '32768', '-f', 'mp4', 'fd:']
validate = ['-map', '0:v:0', '-map', '0:a:0?', '-threads', '1', '-f', 'null', '-']


def probe(src):
    data = run('ffprobe', source + ['-show_entries', 'format=duration:format_tags:stream=codec_name,width,height,pix_fmt:stream_tags:stream_side_data=rotation',
                                    '-of', 'json', 'fd:'], src, subprocess.PIPE).stdout
    return json.loads(data)


def synthetic(stage, out):
    codec = ['-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryfast'] if stage == 'avc' else [
        '-c:v', 'libx265', '-preset', 'ultrafast', '-tune', 'zerolatency', '-x265-params',
        'pools=none:frame-threads=1:wpp=0:rc-lookahead=0:bframes=0:ref=1:log-level=error', '-tag:v', 'hvc1']
    run('ffmpeg', base + ['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=8',
                          '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=8',
                          '-metadata', 'title=LAB_PRIVATE', '-metadata', 'location=+12.1234+012.3456/',
                          *codec, '-threads:v', '1', '-b:v', '5M', '-g', '30', '-pix_fmt', 'yuv420p',
                          '-c:a', 'aac', '-threads:a', '1', '-f', 'mov', 'fd:'], None, out)


def anonymous():
    return os.fdopen(os.open('.', os.O_TMPFILE | os.O_RDWR, 0o600), 'w+b')


def interrupt():
    # Model two workers using the same private directory inode. No CMS or real
    # upload traffic. Only the synthetic child owns the unnamed temporary file.
    names = set(os.listdir('.'))
    reader, writer = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(reader)
        lock = os.open('.', os.O_RDONLY | os.O_DIRECTORY)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with anonymous() as partial:
            for _ in range(128):
                partial.write(bytes(65536))
            partial.flush()
            info = os.fstat(partial.fileno())
            assert info.st_size == 8*MiB and info.st_nlink == 0
            os.write(writer, b'1')
            signal.alarm(5)
            signal.pause()
        os._exit(1)
    os.close(writer)
    other = os.open('.', os.O_RDONLY | os.O_DIRECTORY)
    try:
        try:
            assert select.select([reader], [], [], 3)[0] and os.read(reader, 1) == b'1'
            assert set(os.listdir('.')) == names
            try:
                fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                pass
            else:
                raise AssertionError('overlapping import')
        finally:
            os.kill(pid, signal.SIGKILL)
            os.waitpid(pid, 0)
        fcntl.flock(other, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert set(os.listdir('.')) == names
        return {'blocked_second_worker': True, 'lock_recovered': True, 'new_names': 0}
    finally:
        os.close(other)
        os.close(reader)


def measure(stage):
    start = time.monotonic()
    if stage == 'interrupt':
        return interrupt()
    if stage in ('avc', 'hevc'):
        with open(stage+'.mov', 'x+b') as out:
            synthetic(stage, out)
            tags = probe(out)['format']['tags']
            assert tags['title'] == 'LAB_PRIVATE' and 'location' in tags
            return {'bytes': os.fstat(out.fileno()).st_size}
    with open('hevc.mov' if stage == 'convert' else 'avc.mov', 'rb') as src:
        meta = probe(src)
        video, audio = meta['streams']
        assert video['codec_name'] == ('hevc' if stage == 'convert' else 'h264')
        assert audio['codec_name'] == 'aac' and video['pix_fmt'] == 'yuv420p'
        assert (video['width'], video['height']) == (1920, 1080)
        if stage == 'invalid':
            with anonymous() as bad:
                bad.write(b'not a video')
                assert run('ffprobe', source + ['fd:'], bad, subprocess.DEVNULL, False).returncode != 0
            with open('copy.mp4', 'rb') as good, anonymous() as bad:
                bad.write(good.read(256*1024))
                assert run('ffmpeg', read + validate, bad, subprocess.DEVNULL, False).returncode != 0
            return {'rejected': ['fake', 'truncated']}
        if stage == 'decode':
            run('ffmpeg', read + validate, src, subprocess.DEVNULL)
            return {'seconds': float(meta['format']['duration'])}
        if stage == 'poster':
            with open('copy.mp4', 'rb') as rotated, anonymous() as out:
                run('ffmpeg', read + ['-map', '0:v:0', '-map_metadata', '-1', '-frames:v', '1',
                                      '-vf', 'scale=-2:720', '-c:v', 'mjpeg', '-threads', '1', '-f', 'image2pipe', 'fd:'], rotated, out)
                out.seek(0)
                head = out.read(4096)
                assert head.startswith(b'\xff\xd8') and b'LAB_PRIVATE' not in head
                info = run('ffprobe', ['-protocol_whitelist', 'fd', '-f', 'mjpeg', '-show_entries', 'stream=width,height', '-of', 'json', 'fd:'], out, subprocess.PIPE)
                dims = json.loads(info.stdout)['streams'][0]
                assert dims['height'] == 720 and dims['width'] < 720
                return {**dims, 'bytes': os.fstat(out.fileno()).st_size}
        with open(stage+'.mp4', 'x+b') as out:
            if stage == 'copy':
                # Model a portrait display matrix without rotating or re-encoding pixels.
                args = base + source + ['-display_rotation:v:0', '90', '-i', 'fd:', *tracks, '-c', 'copy']
            else:
                args = read + tracks + ['-vf', 'scale=1280:720', '-c:v', 'libx264', '-preset', 'veryfast',
                                        '-crf', '23', '-threads:v', '1', '-c:a', 'copy']
            run('ffmpeg', args + ['-bsf:v', 'filter_units=remove_types=6', *mp4], src, out)
            elapsed = time.monotonic() - start
            result = probe(out)
            v, a = result['streams']
            assert v['codec_name'] == 'h264' and a['codec_name'] == 'aac'
            assert abs(float(result['format']['duration'])-8) < .1
            if stage == 'copy':
                assert v['side_data_list'][0]['rotation'] == 90
            else:
                assert (v['width'], v['height']) == (1280, 720)
            out.seek(0)
            head = out.read(65536)
            assert 0 < head.index(b'moov') < head.index(b'mdat')
            assert b'LAB_PRIVATE' not in head and b'+12.1234' not in head
            assert 'location' not in result['format']['tags'] and 'title' not in result['format']['tags']
            return {'probe_and_process_s': round(elapsed, 3), 'bytes': os.fstat(out.fileno()).st_size}


def scoped(folder, stage):
    assert re.fullmatch(r'video-lab-[\w-]+', Path(folder).name) and stage in stages
    assert Path(folder).resolve().parent == Path('.runs').resolve()
    os.chdir(folder)
    group = Path('/sys/fs/cgroup') / Path('/proc/self/cgroup').read_text().strip().split('::')[1].lstrip('/')
    def metric(name):
        return int((group/name).read_text())
    assert metric('memory.max') <= 320*MiB and metric('memory.swap.max') == 0
    quota, period = map(int, (group/'cpu.max').read_text().split())
    assert 0 < quota/period <= .75
    for key, maximum in [(resource.RLIMIT_AS, 768*MiB), (resource.RLIMIT_CPU, 45),
                         (resource.RLIMIT_FSIZE, 16*MiB), (resource.RLIMIT_NOFILE, 64)]:
        resource.setrlimit(key, (maximum, maximum))
    start = time.monotonic()
    result = measure(stage)
    cpu = resource.getrusage(resource.RUSAGE_CHILDREN)
    print(stage, json.dumps(dict(**result, elapsed_s=round(time.monotonic()-start, 3),
          child_cpu_s=round(cpu.ru_utime+cpu.ru_stime, 3), peak_MiB=round(metric('memory.peak')/MiB, 2),
          swap_MiB=metric('memory.swap.peak')/MiB)), flush=True)


if __name__ == '__main__':
    if len(sys.argv) == 1:
        lab()
    else:
        scoped(*sys.argv[1:])
