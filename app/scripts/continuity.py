"""Repeatable encrypted recovery points for synthetic recovery-* labs only."""
import argparse
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile
import time

from cryptography.exceptions import InvalidTag

import recovery as r
from recovery import CHUNK, DB, RESERVE, require
import vault

HOUR = 3600 * 10**9
INTERVAL = 6 * HOUR
FULL_INTERVAL = 7 * 24 * HOUR
MAX_DB = 48 * CHUNK  # bounded in-memory SQLite backup; no plaintext staging database
MAX_INDEX = 4 * CHUNK
MAX_FILES = 12000
MAGIC = b'SWPOINT\x01'
STAMP = r'[1-9][0-9]{18}'
REV = r'[0-9a-f]{40}'
SHA = r'[0-9a-f]{64}'


def sync_dir(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def space(path, needed):
    require(shutil.disk_usage(path).free > RESERVE + needed, 'space')


def write_object(path, stream, size, key):
    # One fresh salt per object. The encrypted index binds names, lengths, hashes and locations.
    require(0 <= size < 2**32, 'size')
    header = MAGIC + os.urandom(32) + size.to_bytes(4, 'big')
    encrypt = vault.frames(key, header)
    with path.open('xb') as out:
        out.write(header)
        for block in (vault.blocks(stream, size) if size else [b'']):
            space(path.parent, len(block) + vault.TAG)
            out.write(encrypt(block))
        require(not stream.read(1), 'changed')
        out.flush()
        os.fsync(out.fileno())


def read_object(path, key, size=None, out=None, *, cipher=None):
    length = r.regular(path)[1]
    with path.open('rb') as stream:
        header = stream.read(vault.HEADER)
        require(len(header) == vault.HEADER and header.startswith(MAGIC), 'header')
        n = int.from_bytes(header[-4:], 'big')
        require((0 < n <= MAX_INDEX) if size is None else n == size, 'size')
        require(length == vault.HEADER + n + vault.TAG * max(1, (n+CHUNK-1)//CHUNK), 'length')
        if cipher is not None:
            cipher.update(header)
        decrypt = vault.frames(key, header, decrypt=True)
        digest = hashlib.sha256()
        for block in (vault.blocks(stream, n, vault.TAG) if n else [stream.read(vault.TAG)]):
            plain = decrypt(block)
            if cipher is not None:
                cipher.update(block)
            digest.update(plain)
            if out is not None:
                out.write(plain)
        require(not stream.read(1), 'length')
    return digest.hexdigest()


def history(lab):
    points = lab/'points'
    if not points.exists():
        require(not points.is_symlink(), 'path')
        return [], []
    r.directory(points)
    ready, failed = [], []
    for entry in points.iterdir():
        r.directory(entry)
        match = re.fullmatch(f'(ready|pending)-({STAMP})', entry.name)
        require(match, 'unknown generation')
        (ready if match[1] == 'ready' else failed).append(match[2])
    return sorted(ready), sorted(failed)


def load_index(folder, stamp, key, pin=None):
    r.directory(folder)
    path = folder/'index'
    require(r.regular(path)[1] <= MAX_INDEX + 1024, 'index')
    sha = r.digest(path)
    require(pin is None or pin == sha, 'pin')
    buf = io.BytesIO()
    read_object(path, key, out=buf)
    require(r.digest(path) == sha, 'changed')
    index = json.loads(buf.getvalue())
    require(index['format'] == 1 and index['stamp'] == stamp and re.fullmatch(REV, index['release']) and
            re.fullmatch(STAMP, index['full']) and index['full'] <= stamp, 'index')
    files = index['files']
    require(isinstance(files, dict) and DB in files and len(files) <= MAX_FILES, 'index')
    for name, (size, checksum, origin, number) in files.items():
        require(name == DB or r.FILES.fullmatch(name), 'path')
        require(type(size) is int and 0 <= size < 2**32 and re.fullmatch(SHA, checksum), 'file')
        require(re.fullmatch(STAMP, origin) and index['full'] <= origin <= stamp and
                type(number) is int and 0 <= number < MAX_FILES, 'origin')
    require(files[DB][2] == stamp and 0 < files[DB][0] <= MAX_DB, 'database')
    return index, sha


def verify_objects(folder, index, key, target=None, *, transport=None):
    for name, (size, checksum, origin, number) in index['files'].items():
        base = folder if origin == index['stamp'] else folder.parent/('ready-'+origin)
        r.directory(base)
        if target is not None:
            space(target, size + 4096)
            (target/name).parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with ((target/name).open('xb') if target is not None else contextlib.nullcontext()) as out:
            path = base/str(number)
            cipher = hashlib.sha256() if transport is not None else None
            require(read_object(path, key, size, out, cipher=cipher) == checksum, 'checksum')
            if cipher is not None:
                transport.append([origin, number, r.regular(path)[1], cipher.hexdigest()])


def restore_size(index):
    return sum(row[0] + 8192 for row in index['files'].values()) + MAX_INDEX


def snapshot(db, source, items, *, read_manifest=None, after_copy=None):
    def progress(status, remaining, total):
        require(total * page_size <= MAX_DB and time.monotonic() < deadline, 'database limit')
    page_size = db.execute('PRAGMA page_size').fetchone()[0]
    require(db.execute('PRAGMA page_count').fetchone()[0] * page_size <= MAX_DB, 'database limit')
    deadline = time.monotonic() + 120
    with contextlib.closing(sqlite3.connect(':memory:')) as dest:
        dest.execute('PRAGMA trusted_schema=OFF')
        db.backup(dest, pages=256, progress=progress)
        if after_copy:
            after_copy()
        schema = r.identify(dest)
        require(dest.execute('PRAGMA integrity_check').fetchall() == [('ok',)] and
                dest.execute('PRAGMA foreign_key_check').fetchone() is None, 'database')
        r.check_media(source, items, dest, read_manifest=read_manifest)
        return schema, dest.serialize()


@contextlib.contextmanager
def frozen_source(lab):
    source = lab/'source'
    r.inventory(source, source=True)
    with r.connect(source) as db:
        version = db.execute('PRAGMA data_version').fetchone()
        items = r.inventory(source, source=True)
        require(len(items) <= MAX_FILES, 'file limit')
        schema, raw = snapshot(db, source, items)
        yield source, items, schema, raw
        require(items == r.inventory(source, source=True) and version == db.execute('PRAGMA data_version').fetchone(),
                'concurrent write')


def check_source(lab, index):
    # A recent backup is still stale if a single write slipped in after the freeze.
    with frozen_source(lab) as (source, items, schema, raw):
        require(schema == index['schema'] and items.keys() == index['files'].keys(), 'source changed')
        for name, row in index['files'].items():
            checksum = hashlib.sha256(raw).hexdigest() if name == DB else r.digest(source/name)
            require(checksum == row[1], 'source changed')


def seal(folder, stamp, key, release, prior, items, schema, raw, open_media, *, transport=False):
    """Write and authenticate a pending point. Caller must still validate the source before publication."""
    if prior and (prior['schema'] != schema or int(stamp)-int(prior['full']) >= FULL_INTERVAL):
        prior = None
    files, new = {}, []
    for i, name in enumerate(sorted(items)):
        if name == DB:
            size, checksum = len(raw), hashlib.sha256(raw).hexdigest()
        else:
            with open_media(name) as stream:
                size, checksum = items[name][1], hashlib.file_digest(stream, 'sha256').hexdigest()
        old = prior['files'].get(name) if prior else None
        if name != DB and old and old[:2] == [size, checksum]:
            files[name] = old
        else:
            files[name] = [size, checksum, stamp, i]
            new.append(name)
    index = dict(format=1, stamp=stamp, release=release, schema=schema, files=files,
                 full=prior['full'] if prior else stamp)
    manifest = json.dumps(index, sort_keys=True, separators=(',', ':')).encode()
    require(len(manifest) <= MAX_INDEX, 'index limit')
    # Keep room for a separate recovery copy, including existing failed runs in disk_usage.
    needed = sum(files[name][0] + 8192 + vault.TAG * (files[name][0]//CHUNK + 1)
                 for name in new) + len(manifest) + 8192
    space(folder, needed + restore_size(index) + (MAX_INDEX if transport else 0))
    for name in new:
        size, _, _, number = files[name]
        with (io.BytesIO(raw) if name == DB else open_media(name)) as stream:
            write_object(folder/str(number), stream, size, key)
    write_object(folder/'index', io.BytesIO(manifest), len(manifest), key)
    decoded, sha = load_index(folder, stamp, key)
    require(decoded == index, 'index mismatch')
    objects = [] if transport else None
    verify_objects(folder, index, key, transport=objects)
    if transport:
        # Local only: no paths, plaintext hashes, release details or keys. Publish with the point.
        receipt = [stamp, index['full'], sorted(objects), r.regular(folder/'index')[1], sha]
        raw_receipt = json.dumps(receipt, separators=(',', ':')).encode('ascii')
        require(len(raw_receipt) <= MAX_INDEX, 'index limit')
        space(folder, len(raw_receipt)+restore_size(index))
        with (folder/('transport-'+hashlib.sha256(raw_receipt).hexdigest())).open('xb') as out:
            out.write(raw_receipt)
            out.flush()
            os.fsync(out.fileno())
    space(folder, restore_size(index))
    low = shutil.disk_usage(folder).free <= RESERVE + 2*restore_size(index)
    return dict(state='verified', low_space=low, stamp=stamp, sha256=sha, full=index['full'] == stamp,
                stored=len(new), reused=len(files)-len(new), schema=schema, release=release)


def publish(folder, stamp):
    sync_dir(folder)
    folder.rename(folder.parent/('ready-'+stamp))
    sync_dir(folder.parent)


def capture(lab, folder, stamp, key, release, prior):
    with frozen_source(lab) as (source, items, schema, raw):
        result = seal(folder, stamp, key, release, prior, items, schema, raw, lambda name: (source/name).open('rb'))
    publish(folder, stamp)
    return result


def recover(folder, index, key, *, destination=None):
    # An offline download may live on a different, read-only volume.
    space(destination or r.RUNS, restore_size(index))
    lab = destination or Path(tempfile.mkdtemp(prefix='recovery-', dir=r.RUNS))
    work = r.stage(lab, 'restored', restore_size(index))
    verify_objects(folder, index, key, work)
    items = r.inventory(work)
    require(r.hashes(work, items) == {name: row[:2] for name, row in index['files'].items()}, 'restore mismatch')
    require(r.validate(work, items) == index['schema'], 'schema')
    work.rename(work.parent/'data')
    return dict(state='restored', lab=lab.name, stamp=index['stamp'], schema=index['schema'], release=index['release'])


def run(action, name, key, release=None, stamp=None, pin=None):
    require(len(key) == 32, 'key')
    with r.workspace(name) as lab:
        ready, failed = history(lab)
        now = time.time_ns()
        latest = ready[-1] if ready else None
        interrupted = bool(failed and (not latest or failed[-1] > latest))
        points = lab/'points'
        if action in ('restore', 'rehearse'):
            require(stamp in ready and pin and re.fullmatch(SHA, pin), 'pin')
            folder = points/('ready-'+stamp)
            index, _ = load_index(folder, stamp, key, pin)
            if action == 'rehearse':
                space(folder, 2*restore_size(index))
                require(not interrupted and latest == stamp and 0 <= now-int(stamp) <= HOUR//4 and
                        release == index['release'], 'release gate')
            verify_objects(folder, index, key)  # no plaintext before full authentication
            result = recover(folder, index, key)
            if action == 'rehearse':
                check_source(lab, index)
                require(0 <= time.time_ns()-int(stamp) <= HOUR//4, 'release gate')
                result['state'] = 'rehearsed'
            return result
        require(now > max([int(x) for x in (latest, failed[-1] if failed else None) if x] or [0]), 'clock')
        age = now-int(latest) if latest else None
        due = age is None or age >= INTERVAL or interrupted
        if action in ('tick', 'full'):
            require(release and re.fullmatch(REV, release), 'release')
            if action == 'full' or due:
                points.mkdir(mode=0o700, exist_ok=True)
                sync_dir(lab)
                stamp = str(now)
                require(re.fullmatch(STAMP, stamp), 'clock')
                work = points/('pending-'+stamp)
                work.mkdir(mode=0o700)
                sync_dir(points)
                prior = load_index(points/('ready-'+latest), latest, key)[0] if latest and action != 'full' else None
                return capture(lab, work, stamp, key, release, prior)
        else:
            require(action == 'status', 'action')
        if not latest:
            return dict(state='failed' if failed else 'missing', pending=len(failed))
        folder = points/('ready-'+latest)
        index, sha = load_index(folder, latest, key)
        verify_objects(folder, index, key)
        free = shutil.disk_usage(points).free
        low = free <= RESERVE + 2*restore_size(index)
        return dict(state='failed' if interrupted else 'low-space' if low else 'due' if due else 'healthy',
                    stamp=latest, sha256=sha, age_seconds=age//10**9, pending=len(failed), due=due,
                    low_space=low, free_bytes=free, release=index['release'], schema=index['schema'])


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['tick', 'full', 'status', 'restore', 'rehearse'])
    parser.add_argument('lab')
    parser.add_argument('--release')
    parser.add_argument('--stamp')
    parser.add_argument('--sha256')
    args = parser.parse_args()
    try:
        result = run(args.action, args.lab, sys.stdin.buffer.read(33), args.release, args.stamp, args.sha256)
    except (OSError, ValueError, sqlite3.Error, InvalidTag, KeyError, TypeError, OverflowError) as exc:
        # Never echo paths, record values, arguments or key bytes.
        reason = str(exc) if type(exc) is ValueError and str(exc) in ('space', 'clock', 'concurrent write',
                 'database limit', 'file limit', 'index limit', 'source changed', 'release gate', 'pin', 'key') else 'verification'
        print(json.dumps(dict(state='error', reason=reason)))
        sys.exit(1)
    print(json.dumps(result))
    success = result['state'] in ('verified', 'healthy', 'restored', 'rehearsed')
    sys.exit(0 if success and not result.get('low_space') else 2)
