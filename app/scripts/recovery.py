"""Offline recovery rehearsal. Only isolated .runs/recovery-*/ workspaces are allowed."""
import argparse
import contextlib
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import stat
import sys
import time

from site_schema import identify, upgrade_copy

RUNS = Path(__file__).resolve().parents[1] / '.runs'
DB = 'site.sqlite'
CHUNK = 1024 * 1024
RESERVE = 3 * 1024**3
DIRS = re.compile(r'media|(?:audio|video)(?:/[1-9]\d*)?|video/[1-9]\d*/originals')
FILES = re.compile(r'media/[^/]+\.webp|audio/[1-9]\d*/[a-f0-9]{32}\.(?:audio|zip|json)|'
                   r'video/[1-9]\d*/(?:originals/[a-f0-9]{64}\.original|[a-f0-9]{64}\.(?:plan|mp4|poster|thumb|json))')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def directory(path):
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o022,
            '需要可信的本地目录，不接受链接或共享写入')


def regular(path):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.geteuid(), '不接受链接或特殊文件')
    return info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def inventory(root, source=False):
    directory(root)
    result = {}
    def scan(folder):
        for item in folder.iterdir():
            name = item.relative_to(root).as_posix()
            if DIRS.fullmatch(name):
                directory(item)
                scan(item)
                continue
            info = regular(item)
            if source and name == '.auth-epoch':
                require(info[1] == 64 and not item.stat().st_mode & 0o077 and
                        re.fullmatch(rb'[0-9a-f]{64}', item.read_bytes()), '授权代次文件不安全')
                continue  # Never replay this installation's signing generation on a restore.
            if source and name in (DB+'-shm', DB+'-wal'):
                continue  # SQLite reads committed WAL frames. Never attach sidecars to a snapshot.
            require(name == DB or FILES.fullmatch(name), '发现非预期文件，拒绝打包')
            result[name] = info
    scan(root)
    require(DB in result and result[DB][1] > 0, '缺少数据库')
    return result


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def hashes(root, items):
    return {name: [info[1], digest(root/name)] for name, info in items.items()}


def connect(root, frozen=False):
    uri = (root/DB).as_uri() + '?mode=ro' + ('&immutable=1' if frozen else '')
    db = sqlite3.connect(uri, uri=True, timeout=2)
    db.execute('PRAGMA trusted_schema=OFF')
    db.execute('PRAGMA query_only=ON')
    return contextlib.closing(db)


def photo_ids(field, data):
    if field == 'cover_id':
        yield data
    elif field == 'photos':
        for frame in json.loads(data):
            yield frame['id']
    else:
        nodes = [json.loads(data)['root']]
        while nodes:
            node = nodes.pop()
            if node['type'] == 'upload':
                require(node['relationTo'] == 'media', '未知正文媒体类型')
                value = node['value']
                ref = value['id'] if isinstance(value, dict) else value
                yield int(ref) if isinstance(ref, str) and ref.isdecimal() else ref
            else:
                nodes.extend(node.get('children', []))


def check_media(root, files, db, *, read_manifest=None):
    def expect(name, size=None):
        require(name in files and files[name][1] > 0 and (size is None or files[name][1] == size), '媒体缺失或大小不符')

    owners = {}
    for media_id, owner, filename, size in db.execute('SELECT id,owner_id,filename,filesize FROM media'):
        expect(f'media/{filename}', size)
        owners[media_id] = owner
    tables = {row[0] for row in db.execute("SELECT name FROM sqlite_schema WHERE type='table'")}
    # JSON references have no SQLite foreign key. Include drafts and history.
    for collection in ('posts', 'albums', 'moments', 'music', 'videos'):
        if collection not in tables:
            continue
        for table, prefix in ((collection, ''), ('_'+collection+'_v', 'version_')):
            fields = {r[1] for r in db.execute('SELECT * FROM pragma_table_info(?)', (table,))}
            for field in ('cover_id', 'photos', 'body'):
                col = prefix + field
                if col not in fields:
                    continue
                for owner, data in db.execute(f'SELECT {prefix}owner_id,{col} FROM {table} WHERE {col} IS NOT NULL'):
                    for ref in photo_ids(field, data):
                        require(owner and type(ref) is int and owners.get(ref) == owner, '作品或历史版本图片引用不符')
    for table, folder in [('music', 'audio'), ('videos', 'video')]:
        if table not in tables:
            continue
        for owner, key in db.execute(f'''SELECT owner_id,source_key FROM {table} WHERE source_key IS NOT NULL
            UNION SELECT version_owner_id,version_source_key FROM _{table}_v WHERE version_source_key IS NOT NULL'''):
            if key != '':
                expect(f'{folder}/{owner}/{key}.json')
    # Also protect completed assets with no current work. Unfinished plans and
    # partial originals are still copied and hashed, not mistaken for finished clips.
    for name in files:
        if not name.endswith('.json'):
            continue
        require(files[name][1] <= CHUNK, '媒体清单过大')
        record = json.loads(read_manifest(name) if read_manifest else (root/name).read_bytes())
        base = name[:-5]
        folder, owner, key = base.split('/')
        require(isinstance(record, dict) and record.get('key') == key, '媒体清单键不符')
        if folder == 'audio':
            expect(base+'.audio', record['size'])
            expect(base+'.zip')
        else:
            expect(base+'.mp4', record['bytes'])
            expect(f'video/{owner}/originals/{key}.original', record['size'])
            for suffix in ('.poster', '.thumb', '.plan'):
                expect(base+suffix)


def validate(root, items):
    with connect(root, frozen=True) as db:
        version = identify(db)
        require(db.execute('PRAGMA integrity_check').fetchall() == [('ok',)], 'SQLite 完整性检查失败')
        require(db.execute('PRAGMA foreign_key_check').fetchone() is None, '存在失效外键')
        check_media(root, items, db)
    return version


def stage(lab, name, space):
    require(shutil.disk_usage(lab).free > space + RESERVE, '磁盘余量不足')
    dest = lab/name
    dest.mkdir(mode=0o700)  # exclusive; failed runs remain quarantined
    work = dest/'.incomplete'
    work.mkdir(mode=0o700)
    return work


def copy_files(src, dst, names):
    copied = {}
    for name in names:
        target = dst/name
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        checksum = hashlib.sha256()
        with (src/name).open('rb') as source, target.open('xb') as out:
            while block := source.read(CHUNK):
                checksum.update(block)
                out.write(block)
            copied[name] = [out.tell(), checksum.hexdigest()]
    return copied


def backup(lab):
    src = lab/'source'
    inventory(src, source=True)
    with connect(src) as db:
        version = identify(db)
        revision = db.execute('PRAGMA data_version').fetchone()
        items = inventory(src, source=True)
        wal = src/(DB+'-wal')
        space = sum(info[1] for info in items.values()) + (regular(wal)[1] if wal.exists() else 0)
        work = stage(lab, 'backup', space)
        deadline = time.monotonic() + 120
        def progress(*_):
            require(time.monotonic() < deadline, '数据库备份超时')
        with contextlib.closing(sqlite3.connect(work/DB)) as dest:
            db.backup(dest, pages=256, progress=progress)
        media = copy_files(src, work, items.keys() - {DB})
        require(items == inventory(src, source=True) and revision == db.execute('PRAGMA data_version').fetchone(),
                '备份期间检测到写入，必须停写后重试')
    copied = inventory(work)
    require(validate(work, copied) == version, '快照版本不符')
    files = hashes(work, copied)
    require(media == {key: value for key, value in files.items() if key != DB}, '媒体复制校验失败')
    report = {'format': 1, 'schema': version, 'files': files}
    manifest = work.parent/'manifest.json'
    with manifest.open('x', encoding='utf8') as out:
        json.dump(report, out, sort_keys=True, separators=(',', ':'))
    require(regular(manifest)[1] <= 32 * CHUNK, '清单超出大小限制')
    checksum = digest(manifest)
    work.rename(work.parent/'data')
    return {'schema': version, 'files': len(copied), 'manifest_sha256': checksum}


def verify(lab, expected):
    folder = lab/'backup'
    directory(folder)
    manifest = folder/'manifest.json'
    require(regular(manifest)[1] <= 32 * CHUNK, '清单超出大小限制')
    raw = manifest.read_bytes()
    require(hmac.compare_digest(hashlib.sha256(raw).hexdigest(), expected), '备份清单摘要不符')
    report = json.loads(raw)
    src = folder/'data'
    items = inventory(src)
    # Enumerate locally: never use untrusted manifest paths as copy instructions.
    require(report['format'] == 1 and hashes(src, items) == report['files'], '快照文件增减或损坏')
    require(validate(src, items) == report['schema'], '备份版本不符')
    return report


def restore(lab, expected, upgrade=False):
    report = verify(lab, expected)
    src = lab/'backup/data'
    items = inventory(src)
    space = sum(info[1] for info in items.values()) + (items[DB][1] if upgrade else 0)
    work = stage(lab, 'upgraded' if upgrade else 'restored', space)
    copied = copy_files(src, work, items)
    require(copied == report['files'] == hashes(work, inventory(work)), '恢复副本与备份清单不符')
    version = report['schema']
    if upgrade:
        with contextlib.closing(sqlite3.connect(work/DB)) as db:
            version = upgrade_copy(db)
    require(validate(work, inventory(work)) == version, '恢复版本不符')
    work.rename(work.parent/'data')
    return {'from': report['schema'], 'schema': version, 'files': len(items)}


@contextlib.contextmanager
def workspace(name):
    require(re.fullmatch(r'recovery-[a-zA-Z0-9_-]{6,64}', name), '只允许隔离演练目录名')
    lab = RUNS/name
    directory(RUNS)
    directory(lab)
    require(not lab.stat().st_mode & 0o077, '演练目录必须为私有目录')
    with contextlib.ExitStack() as stack:
        fd = os.open(lab, os.O_DIRECTORY | os.O_NOFOLLOW)
        stack.callback(os.close, fd)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield lab


def run(action, name, expected=None):
    with workspace(name) as lab:
        if action == 'inspect':
            inventory(lab/'source', source=True)
            with connect(lab/'source') as db:
                return {'schema': identify(db)}
        if action == 'backup':
            return backup(lab)
        require(expected and re.fullmatch('[a-f0-9]{64}', expected), '必须提供独立保存的清单 SHA-256')
        if action == 'verify':
            report = verify(lab, expected)
            return {'schema': report['schema'], 'files': len(report['files'])}
        require(action in ('restore', 'upgrade'), '未知操作')
        return restore(lab, expected, action == 'upgrade')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['inspect', 'backup', 'verify', 'restore', 'upgrade'])
    parser.add_argument('lab', help='basename only, e.g. recovery-ABC123')
    parser.add_argument('--sha256')
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.action, args.lab, args.sha256)))
    except (OSError, sqlite3.Error, ValueError, KeyError, TypeError) as error:
        print('演练中止：', str(error) if type(error) is ValueError else type(error).__name__, file=sys.stderr)
        sys.exit(1)
