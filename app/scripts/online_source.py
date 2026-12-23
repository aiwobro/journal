"""Read a live WAL database without pausing the site. Linux, local filesystem only."""
import contextlib
import fcntl
import hashlib
import os
import stat

import continuity as c
import recovery as r
from recovery import DB, require

DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


def identity(info):
    return info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def trusted(info, device):
    require(info.st_dev == device and info.st_uid == os.geteuid() and not info.st_mode & 0o022, 'unsafe source')


def probe(fd):
    # Existing audio/video workers take nonblocking EX locks. Never hold a lock
    # across a scan, a SQLite operation, or encryption. This is a hint, not a fence.
    try:
        fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        raise ValueError('media busy') from None
    fcntl.flock(fd, fcntl.LOCK_UN)


def inventory(source):
    device = source.lstat().st_dev
    files, dirs = {}, {}

    def walk(fd, prefix):
        before = os.fstat(fd)
        trusted(before, device)
        if not prefix or prefix.startswith('video/') and prefix.count('/') == 1:
            probe(fd)
        with os.scandir(fd) as entries:
            for entry in entries:
                name = prefix + '/' + entry.name if prefix else entry.name
                info = entry.stat(follow_symlinks=False)
                trusted(info, device)
                if r.DIRS.fullmatch(name):
                    child = os.open(entry.name, DIR, dir_fd=fd)
                    try:
                        walk(child, name)
                    finally:
                        os.close(child)
                    continue
                require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, 'unsafe source')
                if name == '.auth-epoch':
                    require(info.st_size == 64 and not info.st_mode & 0o077, 'unsafe source')
                    continue  # Never open the installation's authorization file.
                if name in (DB+'-wal', DB+'-shm'):
                    continue
                require(name == DB or r.FILES.fullmatch(name), 'unexpected file')
                require(info.st_size < 2**32 and len(files) < c.MAX_FILES, 'file limit')
                files[name] = identity(info)
        if prefix:
            dirs[prefix] = identity(before)
            require(dirs[prefix] == identity(os.fstat(fd)), 'media changed')

    root = os.open(source, DIR)
    try:
        walk(root, '')
    finally:
        os.close(root)
    require(DB in files and files[DB][1] > 0, 'database')
    # Checkpoints may change SQLite's size/timestamps. Replacement is never OK.
    files[DB] = (files[DB][0],)
    return files, dirs


@contextlib.contextmanager
def media(source, items, name):
    # Anchor every component. A rename or symlink swap must not redirect a read.
    require(r.FILES.fullmatch(name), 'path')
    *parents, leaf = name.split('/')
    with contextlib.ExitStack() as stack:
        fd = os.open(source, DIR)
        stack.callback(os.close, fd)
        for parent in parents:
            fd = os.open(parent, DIR, dir_fd=fd)
            stack.callback(os.close, fd)
        raw = os.open(leaf, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        stream = stack.enter_context(os.fdopen(raw, 'rb'))
        info = os.fstat(raw)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and identity(info) == items[name], 'media changed')
        yield stream
        require(identity(os.fstat(raw)) == items[name], 'media changed')


@contextlib.contextmanager
def snapshot(source, *, stopped=False, bound=False):
    items, dirs = inventory(source)
    if bound:
        # No creation of SHM on a read-only view, no immutable fallback, no epoch reads.
        require(r.regular(source/'.auth-epoch')[1] == 64, 'unsafe source')
        require(r.regular(source/(DB+'-shm'))[1] > 0, 'wal required')
        r.regular(source/(DB+'-wal'))  # May be empty immediately after checkpoint.

    def open_media(name):
        return media(source, items, name)

    def manifest(name):
        with open_media(name) as stream:
            return stream.read(r.CHUNK+1)

    with r.connect(source) as db:
        require(db.execute('PRAGMA journal_mode').fetchone() == ('wal',), 'wal required')
        version = db.execute('PRAGMA data_version').fetchone()
        # Pin only the copy. Release the WAL reader before integrity checks and
        # all bulk I/O. Later text, likes and moderation commits belong to the next point.
        db.execute('BEGIN')
        db.execute('SELECT count(*) FROM sqlite_schema').fetchone()
        schema, raw = c.snapshot(db, source, items, read_manifest=manifest, after_copy=db.rollback)
        require(schema == 'v6.5', 'schema')
        require((items, dirs) == inventory(source), 'media changed')
        yield items, schema, raw, open_media
        require((items, dirs) == inventory(source), 'media changed')
        if stopped:
            require(version == db.execute('PRAGMA data_version').fetchone(), 'source changed')


def verify_stopped(source, index, *, bound=False):
    # Only for an externally enforced maintenance window, not an online cutover.
    with snapshot(source, stopped=True, bound=bound) as (items, schema, raw, open_media):
        require(items.keys() == index['files'].keys() and schema == index['schema'], 'source changed')
        for name, row in index['files'].items():
            if name == DB:
                digest = hashlib.sha256(raw)
            else:
                with open_media(name) as stream:
                    digest = hashlib.file_digest(stream, 'sha256')
            require(digest.hexdigest() == row[1], 'source changed')
