"""Optional read-only R2 downloader. Keep the offline key away from this machine."""
import contextlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys

if __name__ == '__main__':
    if not sys.flags.isolated or not sys.flags.dont_write_bytecode:
        sys.exit('请使用 python3 -I -B r2_download.py --list')
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from r2_s3 import R2, Failure, check

STAMP = r'[1-9][0-9]{18}'
OBJECT = re.compile(fr'v1/({STAMP})/full-({STAMP})/points/ready-({STAMP})/(index|0|[1-9][0-9]{{0,4}})')
RESERVE = 3*1024**3


def objects(client, prefix):
    for page in client.pages({'prefix': prefix}):
        for obj in page.findall('Contents'):
            name = obj.findtext('Key')
            match = OBJECT.fullmatch(name)
            check(match and name.startswith(prefix), 'unexpected object')
            first, full, stamp, leaf = match.groups()
            size = int(obj.findtext('Size'))
            check(first <= full <= stamp and 60 <= size <= 2**32+65580, 'unexpected object')
            yield name, first, full, stamp, leaf, size


def catalog(client):
    points = {}
    for _, first, full, stamp, leaf, _ in objects(client, 'v1/'):
        if leaf == 'index':
            check(stamp not in points and len(points) < 100000, 'ambiguous history')
            points[stamp] = (first, full)
    check(points, 'missing remote')
    return points


def download(client, root, stamp, limit):
    first, full = catalog(client)[stamp]
    prefix = f'v1/{first}/full-{full}/'
    output, work = root/'backup', root/'download.incomplete'
    check(not os.path.lexists(output) and not os.path.lexists(work), 'destination')
    # Keep original numerical paths. Without the key we fetch a superset, not a plaintext inventory.
    work.mkdir(mode=0o700)
    total = count = 0
    selected = False
    for name, _, _, point, leaf, size in objects(client, prefix):
        if point > stamp:
            continue
        total += size
        count += 1
        check(total <= limit and shutil.disk_usage(root).free > RESERVE+size+8192, 'budget')
        path = work/name[len(prefix):]
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with path.open('xb') as stream:
            status, _ = client.request('GET', name, expected=size, output=stream.write)
            check(status == 200 and stream.tell() == size, 'incomplete')
            stream.flush()
            os.fsync(stream.fileno())
        selected |= point == stamp and leaf == 'index'
    check(selected and not os.path.lexists(output), 'incomplete')
    work.rename(output)
    return dict(state='downloaded-not-authenticated', stamp=stamp, objects=count, bytes=total)


def main(args):
    os.umask(0o077)
    try:
        listing = args == ['--list']
        check(listing or len(args) == 2 and args[0] == '--download' and re.fullmatch(STAMP, args[1]), 'arguments')
        root = Path.cwd()
        check(root.stat().st_uid == os.geteuid() and not root.stat().st_mode & 0o077, 'directory')
        check(not any(root.glob('*.key')), 'separate keys')
        fd = os.open(root/'r2-read.json', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as f:
            info = os.fstat(fd)
            check(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1 and
                  not info.st_mode & 0o077 and info.st_size <= 2048, 'configuration')
            cfg = json.loads(f.read(2049))
        check(set(cfg) == {'account_id', 'access_key_id', 'secret_access_key', 'max_bytes'} and
              type(cfg['max_bytes']) is int and cfg['max_bytes'] > 0, 'configuration')
        with contextlib.closing(R2(cfg['account_id'], cfg['access_key_id'], cfg['secret_access_key'])) as client:
            if listing:
                for stamp, (_, full) in sorted(catalog(client).items(), reverse=True):
                    print(stamp, 'full' if full == stamp else 'delta')
            else:
                print(json.dumps(download(client, root, args[1], cfg['max_bytes'])))
        return 0
    except Exception as exc:
        reason = str(exc) if isinstance(exc, Failure) else 'download failed'
        print(json.dumps(dict(state='error', reason=reason)))
        return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
