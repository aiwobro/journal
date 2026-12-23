"""Cold-start recovery with only a portable tool, synthetic key and downloaded ciphertext."""
import contextlib
import hashlib
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch
from zipfile import ZipFile

import build_restore_kit as builder
import continuity as c
import online_backup as online
import recovery as r


def exercise_kit(lab, seed):
    kit = builder.build()
    assert {f.name for f in kit.iterdir()} == {'restore.py', builder.GUIDE}
    with ZipFile(kit/'restore.py') as bundle:
        assert set(bundle.namelist()) == {'__main__.py', 'recovery.py', 'site_schema.py', 'continuity.py', 'vault.py'}
        assert bundle.testzip() is None
    print('KIT', kit.relative_to(builder.APP), hashlib.sha256((kit/'restore.py').read_bytes()).hexdigest())
    key = secrets.token_bytes(32)
    source = lab/'source'
    large = secrets.token_bytes(r.CHUNK+23)
    start = time.time_ns()-20*c.HOUR

    def tick(hour):
        with patch('time.time_ns', return_value=start+hour*c.HOUR):
            return online.run('tick', key, lab=lab.name, release='a'*40)

    with contextlib.closing(sqlite3.connect(source/r.DB)) as writer:
        writer.execute('PRAGMA journal_mode=WAL')
        seed(source, writer)
        (source/'media/large.webp').write_bytes(large)
        full = tick(0)
        (source/'media/new.webp').write_bytes(b'SECOND')
        delta = tick(6)
        writer.execute("UPDATE posts SET title='PRIVATE-THIRD' WHERE id=1")
        writer.commit()
        latest = tick(12)
    assert full['full'] and not delta['full'] and latest['stored'] == 1
    archive = lab/'archive/points'
    old = archive/('ready-'+full['stamp'])
    index, _ = c.load_index(old, full['stamp'], key)
    number = str(index['files']['media/large.webp'][3])

    def download(name):
        work = lab/name
        work.mkdir()
        shutil.copyfile(kit/'restore.py', work/'restore.py')
        shutil.copytree(archive, work/'backup/points')
        return work

    def run(work, *args, fail=False):
        proc = subprocess.run([sys.executable, '-I', '-B', 'restore.py', *args], cwd=work,
                              env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C.UTF-8'}, stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=20)
        logs = proc.stdout+proc.stderr
        assert proc.returncode == int(fail), logs[-350:]
        assert b'Traceback' not in logs and b'PRIVATE-THIRD' not in logs and key not in logs
        assert str(lab).encode() not in logs
        return logs.decode()

    @contextlib.contextmanager
    def secret(work, data=key):
        # Only the disposable synthetic key exists for the lifetime of the child invocation.
        with tempfile.NamedTemporaryFile(dir=work, suffix='.key', delete_on_close=False) as tmp:
            tmp.write(data)
            tmp.close()
            path = work/'shanwai-backup.key'
            assert not os.path.lexists(path)
            os.rename(tmp.name, path)
            try:
                yield path
            finally:
                os.rename(path, tmp.name)

    work = download('cold')
    assert latest['stamp'] in run(work, '--list')
    assert '密钥' in run(work, fail=True)
    with secret(work):
        assert '密文及全部依赖认证通过' in run(work, '--verify-only')
        assert not (work/'restored').exists()
        assert latest['sha256'] in run(work)
        data = work/'restored/data'
        assert not (data/'.auth-epoch').exists() and not (data/(r.DB+'-wal')).exists()
        assert (data/'media/large.webp').read_bytes() == large
        assert (data/'media/new.webp').read_bytes() == b'SECOND'
        with r.connect(data, frozen=True) as db:
            assert db.execute('SELECT title FROM posts').fetchone() == ('PRIVATE-THIRD',)
            assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        before = r.digest(data/r.DB)
        assert 'restored 已存在' in run(work, fail=True)
        assert r.digest(data/r.DB) == before
    print('PASS clean standalone launch, default latest, multi-generation dependencies, epoch exclusion, no overwrite')

    work = download('selected')
    with secret(work):
        run(work, '--sha256', '0'*64, fail=True)
        run(work, '--stamp', '../../index', fail=True)
        run(work, '--key', '../alias.key', fail=True)
        run(work, '--backup', str(work/'backup'), fail=True)
        (work/'link').symlink_to('backup')
        run(work, '--backup', 'link', fail=True)
        (work/'alias.key').symlink_to('shanwai-backup.key')
        run(work, '--key', 'alias.key', fail=True)
        assert not (work/'restored').exists()
        run(work, '--key', 'shanwai-backup.key', '--backup', './backup', '--stamp', full['stamp'],
            '--sha256', full['sha256'])
        assert not (work/'restored/data/media/new.webp').exists()
        with r.connect(work/'restored/data', frozen=True) as db:
            assert db.execute('SELECT title FROM posts').fetchone() == ('TEST-RESTRICTED',)
    print('PASS explicit full, trusted pin, path traversal and link rejection')

    work = download('invalid')
    for bad in (secrets.token_bytes(32), key+b'\n'):
        with secret(work, bad):
            run(work, fail=True)
    with secret(work) as path:
        path.chmod(0o640)
        run(work, fail=True)
        path.chmod(0o600)
        obj = work/'backup/points'/old.name/number
        obj.rename(work/'detached')
        assert '密文缺失' in run(work, fail=True)
        obj.write_bytes((work/'detached').read_bytes()[:-1])
        assert '密文缺失' in run(work, fail=True)
        newest = work/'backup/points'/('ready-'+latest['stamp'])/'index'
        raw = newest.read_bytes()
        newest.write_bytes(raw[:-1]+bytes([raw[-1] ^ 1]))
        assert '索引认证失败' in run(work, fail=True)
        assert not (work/'restored').exists()
    print('PASS wrong/unsafe keys, missing and truncated dependencies, no silent fallback on damaged latest index')
