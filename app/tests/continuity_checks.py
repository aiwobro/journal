"""Synthetic point-in-time backup tests; run through tests/recovery.py --continuity."""
import contextlib
import json
import secrets
import sqlite3
import subprocess
import sys
import time
from unittest.mock import patch

from cryptography.exceptions import InvalidTag
import continuity as c
import recovery as r


def reject(fn):
    try:
        fn()
    except (OSError, ValueError, InvalidTag):
        return
    raise AssertionError('unsafe operation accepted')


def exercise_points(lab, seed):
    source, points = lab/'source', lab/'points'
    key = secrets.token_bytes(32)
    release = 'a'*40
    start = time.time_ns() - 10*24*c.HOUR

    def run(action, hours, point=None, revision=release):
        with patch('continuity.time.time_ns', return_value=start+int(hours*c.HOUR)):
            return c.run(action, lab.name, key, revision, point and point['stamp'], point and point['sha256'])

    def cli(action, raw_key, code):
        proc = subprocess.run([sys.executable, '-B', 'scripts/continuity.py', action, lab.name],
                              input=raw_key, capture_output=True, timeout=20, check=False)
        assert proc.returncode == code and not proc.stderr
        assert b'TEST-RESTRICTED' not in proc.stdout and str(lab).encode() not in proc.stdout
        return json.loads(proc.stdout)['state']

    assert cli('status', key, 2) == 'missing'
    assert cli('status', key+b'\n', 1) == 'error'
    reject(lambda: c.run('status', '../'+lab.name, key))
    with r.workspace(lab.name):
        reject(lambda: run('tick', 0))
    assert not points.exists()
    with contextlib.closing(sqlite3.connect(source/r.DB)) as db:
        db.execute('PRAGMA wal_autocheckpoint=0')
        seed(source, db)
        assert (source/(r.DB+'-wal')).stat().st_size > 0
        partial = source/'video/1/originals'/('c'*64+'.original')
        partial.write_bytes(b'x'*(2*r.CHUNK+1))
        extra = source/'media/extra.webp'
        extra.write_bytes((source/'media/demo.webp').read_bytes())
        db.execute("INSERT INTO posts(title) VALUES('UNCOMMITTED')")
        first = run('tick', 0)
        db.rollback()
        assert first['full'] and not first['reused']
        assert run('tick', 5)['state'] == 'healthy' and len(list(points.iterdir())) == 1
        assert run('status', 6)['state'] == 'due'
        assert cli('status', secrets.token_bytes(32), 1) == 'error'
        reject(lambda: run('status', -1))
        reject(lambda: run('restore', 1, dict(first, sha256='0'*64)))
        reject(lambda: run('rehearse', 1, first))
        reject(lambda: run('rehearse', 0.1, first, 'b'*40))
        with patch('continuity.shutil.disk_usage') as usage:
            usage.return_value.free = r.RESERVE + 1
            reject(lambda: run('rehearse', 0.1, first))
        old = r.RUNS/run('rehearse', 0.1, first)['lab']/'restored/data'
        assert (old/'media/extra.webp').is_file() and not (old/'.auth-epoch').exists()
        with r.connect(old, frozen=True) as frozen:
            assert frozen.execute('SELECT title FROM posts').fetchall() == [('TEST-RESTRICTED',)]
            assert frozen.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        print('PASS WAL, uncommitted exclusion, independent pin, release, expiry and lock gates')
        db.execute("UPDATE posts SET title='UPDATED-RESTRICTED' WHERE id=1")
        db.commit()
        reject(lambda: run('rehearse', 0.2, first))
        extra.rename(source/'media/renamed.webp')
        partial.write_bytes(b'y'*(2*r.CHUNK+1))  # changed bytes, same size
        second = run('tick', 6)
        assert not second['full'] and second['stored'] == 3 and second['reused'] == first['stored']-3
        reject(lambda: run('rehearse', 6.1, first))
        restored = r.RUNS/run('restore', 6.1, second)['lab']
        data = restored/'restored/data'
        assert r.hashes(data, r.inventory(data)).keys() == r.inventory(source, source=True).keys()
        assert not (data/'media/extra.webp').exists() and (data/'media/renamed.webp').is_file()
        assert (data/partial.relative_to(source)).read_bytes() == partial.read_bytes()
        with r.connect(data, frozen=True) as frozen:
            assert frozen.execute('SELECT title FROM posts').fetchone() == ('UPDATED-RESTRICTED',)
            assert frozen.execute('SELECT version_title FROM _posts_v').fetchone() == ('HISTORY',)
        print('PASS incremental restore: changed, reused, renamed and removed references, history and multi-frame media')
        with patch('continuity.shutil.disk_usage') as usage:
            usage.return_value.free = r.RESERVE + 1
            assert run('status', 7)['state'] == 'low-space'
            reject(lambda: run('full', 7))
            reject(lambda: run('restore', 7, second))
        assert run('status', 7.1)['state'] == 'failed'
        reject(lambda: run('rehearse', 7.1, second))
        assert run('tick', 7.2)['stored'] == 1
        verify = c.verify_objects
        def race(*args):
            verify(*args)
            db.execute("UPDATE posts SET title='RACE' WHERE id=1")
            db.commit()
        with patch('continuity.verify_objects', side_effect=race):
            reject(lambda: run('tick', 14))
        assert run('status', 15)['state'] == 'failed'
        assert run('tick', 15)['state'] == 'verified'
    assert len(c.history(lab)[1]) == 2
    print('PASS low space and concurrent writes leave quarantined runs and allow immediate retry')
    root = points/('ready-'+first['stamp'])
    index, _ = c.load_index(root, first['stamp'], key)
    assert '.auth-epoch' not in index['files']
    for path in root.iterdir():
        blob = path.read_bytes()
        assert b'TEST-RESTRICTED' not in blob and b'media/demo.webp' not in blob and b'SQLite format' not in blob
    obj = root/str(index['files']['media/demo.webp'][3])
    moved = root/'held'
    obj.rename(moved)
    reject(lambda: run('restore', 16, second))
    obj.symlink_to(moved.name)
    reject(lambda: run('restore', 16, second))
    obj.rename(root/'held-link')
    moved.rename(obj)
    with obj.open('r+b') as stream:
        stream.seek(-1, 2)
        byte = stream.read(1)[0]
        stream.seek(-1, 2)
        stream.write(bytes([byte ^ 1]))
    with patch('continuity.tempfile.mkdtemp', side_effect=AssertionError('plaintext before verification')):
        reject(lambda: run('restore', 16, second))
    reject(lambda: run('status', 16))
    weekly = run('tick', 7*24)
    assert weekly['full'] and weekly['reused'] == 0
    assert run('status', 7*24+1)['state'] == 'healthy'
    assert cli('status', key, 2) == 'due'
    assert run('restore', 7*24+1, weekly)['state'] == 'restored'
    print('PASS missing, linked or corrupt dependencies rejected; weekly full is independent')
    return restored
