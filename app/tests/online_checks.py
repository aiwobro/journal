"""Only called by tests/recovery.py --online; real SQLite, synthetic site, simulated clock."""
import contextlib
import fcntl
import json
import os
import secrets
import sqlite3
import subprocess
import sys
import time
from unittest.mock import patch

import backup_policy as policy
import continuity as c
from continuity_checks import reject
import online_backup as online
import online_source
import production_backup as production
import recovery as r


def check_bindings(lab):
    # Simulate mount metadata only. No real mounts, credentials, or production paths.
    root = lab/'bindings'
    root.mkdir()
    source, archive, target = (root/name for name in ('source', 'archive', 'restore'))
    for path in (source, archive, target):
        path.mkdir()
    mounted = {str(p) for p in root.iterdir()}
    check = online.check_volumes
    reject(lambda: check(root, 'status', mounted))
    (archive/'.online-v1').touch()
    reject(lambda: check(root, 'tick', mounted))  # writable source
    with patch('online_backup.os.statvfs') as fs:
        fs.return_value.f_flag = os.ST_RDONLY
        assert check(root, 'gate', mounted) == (source, archive, target)
        reject(lambda: check(root, 'tick', mounted-{str(source)}))
        reject(lambda: check(root, 'tick', mounted|{str(source/'media')}))
        (target/'existing').touch()
        reject(lambda: check(root, 'restore', mounted))
        (archive/'unexpected').touch()
        reject(lambda: check(root, 'tick', mounted))
    print('PASS simulated mount boundary: required archive marker, RO source, no submounts, empty restore destination')


def exercise_online(lab, seed):
    source, archive = lab/'source', lab/'archive'
    points = archive/'points'
    key = secrets.token_bytes(32)
    release = 'd'*40
    start = (time.time_ns()//policy.DAY-80)*policy.DAY

    def run(action, hours, point=None, rev=release):
        with patch('time.time_ns', return_value=start+int(hours*c.HOUR)):
            return online.run(action, key, lab=lab.name, release=rev,
                              stamp=point and point['stamp'], pin=point and point['sha256'])

    def restored(result):
        data = lab/'drills'/result['lab']/'restored/data'
        assert not (data/'.auth-epoch').exists()
        assert r.validate(data, r.inventory(data)) == 'v6.5'
        return data

    check_bindings(lab)
    reject(lambda: online.run('tick', key, lab='../'+lab.name, release=release))
    reject(lambda: online.run('tick', key, lab=lab.name, release='bad'))
    reject(lambda: online.run('tick', b'', lab=lab.name, release=release))
    with patch('online_backup.os.geteuid', return_value=0):
        reject(production.check_identity)
        reject(lambda: online.run('tick', key, lab=None, release=release))
    with r.workspace(lab.name):
        reject(lambda: run('tick', 0))
    assert not archive.exists()
    epoch = (source/'.auth-epoch').stat()
    with contextlib.closing(sqlite3.connect(source/r.DB, timeout=0)) as writer:
        assert writer.execute('PRAGMA journal_mode=WAL').fetchone() == ('wal',)
        writer.execute('PRAGMA wal_autocheckpoint=0')
        seed(source, writer)
        assert (source/(r.DB+'-wal')).stat().st_size > 0
        original_copy, original_seal = c.snapshot, c.seal

        def save(title):
            writer.execute('UPDATE posts SET title=?, updated_at=? WHERE id=1', (title, title))
            writer.execute('INSERT INTO _posts_v(parent_id,version_owner_id,version_title) VALUES(1,1,?)', (title,))
            writer.commit()

        def during_copy(*args, **kwargs):
            save('SAVE-1')  # commit after read transaction starts, before backup_step
            return original_copy(*args, **kwargs)

        def during_seal(*args, **kwargs):
            save('SAVE-2')
            assert writer.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0] == 0
            return original_seal(*args, **kwargs)

        with patch('continuity.snapshot', side_effect=during_copy), patch('continuity.seal', side_effect=during_seal):
            first = run('tick', 0)
        assert first['full'] and first['state'] == 'verified'
        assert writer.execute('SELECT title FROM posts').fetchone() == ('SAVE-2',)
        assert run('tick', 0.1)['state'] == 'scheduled'
        assert run('status', 1)['state'] == 'missed-tick'
        assert run('status', 7)['overdue']
        old = restored(run('restore', 0.12, first))
        with r.connect(old, frozen=True) as db:
            assert db.execute('SELECT title FROM posts').fetchone() == ('TEST-RESTRICTED',)
            assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        reject(lambda: run('gate', 0.13, first))  # subsequent writes forbid a code-only rollback
        second = run('tick', 6)
        assert not second['full'] and second['stored'] == 1 and second['reused']
        current = restored(run('restore', 6.1, second))
        with r.connect(current, frozen=True) as db:
            assert db.execute('SELECT title FROM posts').fetchone() == ('SAVE-2',)
            assert db.execute('SELECT count(*) FROM _posts_v').fetchone() == (3,)
        reject(lambda: run('gate', 6.12, second))
        print('PASS pinned WAL, concurrent saves, checkpoint during encryption, exact restore including likes/history')

        for i, folder in enumerate([source, source/'video/1']):
            lock = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                reject(lambda: run('tick', 12+i/2))
            finally:
                os.close(lock)
            state = run('tick', 12.1+i/2)
            assert state['state'] == 'failed' and state['last_failure'] == 'media busy'
            assert 0 < state['retry_after_seconds'] <= 1800
        partial = source/'video/1/originals'/('c'*64+'.original')

        def upload(*args, **kwargs):
            result = original_seal(*args, **kwargs)
            partial.write_bytes(b'NEXT')  # same size, different contents
            return result

        with patch('continuity.seal', side_effect=upload):
            reject(lambda: run('tick', 13))
        assert run('tick', 14)['retry_after_seconds'] == 4*3600
        assert run('status', 14)['last_failure'] == 'media changed'
        assert len(c.history(archive)[0]) == 2
        save('SAVE-3')
        third = run('tick', 18)
        assert third['stored'] == 2 and not run('status', 18.1)['failures']
        assert (restored(run('restore', 18.11, third))/partial.relative_to(source)).read_bytes() == b'NEXT'
        print('PASS transcode/chunk contention, same-size mutation quarantine, bounded retries, writing still available')

        with patch('online_backup.shutil.disk_usage') as usage:
            usage.return_value.free = policy.WARNING
            assert run('status', 19)['low_space']
            usage.return_value.free = r.RESERVE+1
            reject(lambda: run('tick', 24))
        assert run('status', 24.1)['last_failure'] == 'space'
        interrupted = points/('pending-'+str(start+25*c.HOUR))
        interrupted.mkdir()
        assert run('status', 25.1)['last_failure'] == 'interrupted'
        full = run('full', 26)
        reject(lambda: run('gate', 26.01, dict(full, sha256='0'*64)))
        reject(lambda: run('gate', 26.01, full, 'e'*40))
        assert run('gate', 26.02, full)['state'] == 'rollback-checked'
        save('SAVE-4')
        reject(lambda: run('gate', 26.04, full))
        reject(lambda: run('gate', 26.3, full))
        print('PASS capacity floor, interrupted attempt, full-only rollback gate, pin/revision/age/current data checks')

        with patch('continuity.seal', side_effect=TimeoutError):
            reject(lambda: run('tick', 33))
        assert run('status', 33.1)['last_failure'] == 'timeout'
        save('SAVE-5')
        assert run('tick', 33.5)['state'] == 'verified'
        # Multiple points on the same UTC day; the last delta references its earlier full.
        base = run('full', 48)
        delta = run('tick', 54)
        assert not delta['full']
        before = c.history(archive)
        report = run('plan', 54.1)
        assert report['retained_points'] == len(before[0]) and report['forecast_7d_bytes'] > 0
        assert report['retained_bytes']+report['pending_bytes'] == report['allocated_bytes']
        assert base['stamp'] in run('plan', 12*24)['dependency_generations']
        assert c.history(archive) == before
        folder = points/('ready-'+base['stamp'])
        index, _ = c.load_index(folder, base['stamp'], key)
        obj = folder/str(index['files']['media/demo.webp'][3])
        with obj.open('r+b') as stream:
            stream.seek(-1, 2)
            byte = stream.read(1)[0]
            stream.seek(-1, 2)
            stream.write(bytes([byte ^ 1]))
        reject(lambda: run('status', 55))
        reject(lambda: run('restore', 55, delta))
        weekly = run('tick', 48+7*24)
        assert weekly['full'] and weekly['reused'] == 0
        print('PASS retention dependency closure, no deletion, damaged reused object rejected, independent weekly full')

    assert epoch.st_ino == (source/'.auth-epoch').stat().st_ino and epoch.st_ctime_ns == (source/'.auth-epoch').stat().st_ctime_ns
    link = source/'media/bad.webp'
    link.symlink_to('demo.webp')
    reject(lambda: online_source.inventory(source))
    proc = subprocess.run([sys.executable, '-B', 'scripts/online_backup.py', 'status', '--lab', lab.name],
                          input=key, capture_output=True, timeout=20)
    assert proc.returncode == 2 and not proc.stderr and json.loads(proc.stdout)['missed_tick']
    assert b'TEST-RESTRICTED' not in proc.stdout and str(lab).encode() not in proc.stdout
    print('PASS private workspace, epoch untouched, links denied, CLI stale heartbeat and sanitized output')
