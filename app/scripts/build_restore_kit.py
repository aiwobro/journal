"""Build one portable Python ZIP application and its operator guide, never a key."""
import hashlib
import os
from pathlib import Path
import stat
import tempfile
from zipfile import ZipFile, ZipInfo

SCRIPTS = Path(__file__).resolve().parent
APP = SCRIPTS.parent
GUIDE = '恢复说明书.md'


def build():
    runs = APP/'.runs'
    runs.mkdir(mode=0o700, exist_ok=True)
    info = runs.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o022:
        raise ValueError('不安全的输出父目录')
    target = Path(tempfile.mkdtemp(prefix='restore-kit-', dir=runs))
    # Fixed member names and timestamps: reproducible, never walk the checkout or include data.
    with ZipFile(target/'restore.py', 'x') as bundle:
        for name in ('restore.py', 'continuity.py', 'recovery.py', 'site_schema.py', 'vault.py'):
            bundle.writestr(ZipInfo('__main__.py' if name == 'restore.py' else name), (SCRIPTS/name).read_bytes())
    with (target/GUIDE).open('xb') as output:
        output.write((APP/GUIDE).read_bytes())
    return target


if __name__ == '__main__':
    os.umask(0o077)
    directory = build()
    print(directory)
    print('restore.py SHA256:', hashlib.sha256((directory/'restore.py').read_bytes()).hexdigest())
