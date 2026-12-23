"""Synthetic production boundary. No mount, service manager or production credential access."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import subprocess
import sys
import time
from unittest.mock import patch

import backup_policy as policy
import continuity as c
from continuity_checks import reject
import online_backup as online
import production_backup as prod
import recovery as r

UNITS = Path(__file__).resolve().parents[1]/'backup-units'


def templates(lab):
    # Offline unit parser, with synthetic system targets and executable. No host unit search path.
    root = lab/'unit-root'
    units = root/'etc/systemd/system'
    units.mkdir(parents=True)
    python = root/'usr/bin/python3'
    python.parent.mkdir(parents=True)
    python.write_text('#!/bin/false\n')
    python.chmod(0o700)
    for name in ('sysinit.target', 'basic.target', 'local-fs.target', 'timers.target', 'shutdown.target',
                 'time-set.target', 'time-sync.target', 'umount.target', 'local-fs-pre.target', 'network-online.target', '-.mount'):
        (units/name).write_text('[Unit]\nDefaultDependencies=no\n')
    timer = 'shanwai-backup.timer'
    service = 'shanwai-backup@.service'
    for name in (service, timer):
        shutil.copyfile(UNITS/name, units/name)
    body = (units/service).read_text()
    for value in ('User=shanwai-backup', 'LoadCredential=archive.key:', 'ProtectSystem=strict',
                  'PrivateNetwork=yes', 'SystemCallFilter=~@network-io', 'TimeoutStartSec=45min',
                  'MemoryMax=490M', 'MemorySwapMax=80M', 'CPUQuota=75%', 'LimitCORE=0',
                  'CapabilityBoundingSet=\n', 'UMask=0077', '-I -B', '--bound %i', prod.ORIGINS['archive']):
        assert value in body
    assert 'Environment=' not in body and 'ExecStartPre=' not in body
    schedule = (units/timer).read_text()
    assert 'Persistent=yes' in schedule and 'OnCalendar=*-*-* *:00/15:00' in schedule
    mount = r'run-shanwai\x2dcontinuity-source.mount'
    spec = (UNITS/'source.mount.in').read_text()
    assert 'bind,ro,nodev,nosuid,noexec' in spec and prod.ORIGINS['source'] in spec
    (units/mount).write_text(spec.replace('BACKUP_UID', '12345').replace('SITE_UID', '12346'))
    remote = r'run-shanwai\x2dr2-archive.mount'
    spec = (UNITS/'r2-archive.mount.in').read_text()
    assert 'bind,ro,nodev,nosuid,noexec' in spec and prod.ORIGINS['archive'] in spec
    (units/remote).write_text(spec.replace('BACKUP_UID', '12345').replace('R2_UID', '12347'))
    for name in ('shanwai-r2.service', 'shanwai-r2.timer'):
        shutil.copy(UNITS/name, units)
    upload = (units/'shanwai-r2.service').read_text()
    assert 'User=shanwai-r2' in upload and 'archive.key' not in upload and 'LoadCredential=r2.json:' in upload
    assert 'AssertPathIsMountPoint=/run/shanwai-r2/archive' in upload and 'ProtectSystem=strict' in upload
    check = [timer, mount, remote, 'shanwai-r2.service', 'shanwai-r2.timer']
    for action in prod.ACTIONS:
        name = service.replace('@', '@'+action)
        check.append(name)
        drop = units/(name+'.d')
        drop.mkdir()
        if action in ('preflight', 'tick', 'full', 'gate'):
            shutil.copy(UNITS/'source.conf', drop)
        if action not in ('tick', 'full'):
            shutil.copy(UNITS/'read-only.conf', drop)
        if action in ('gate', 'restore'):
            shutil.copy(UNITS/'restore.conf', drop)
    proc = subprocess.run(['systemd-analyze', 'verify', '--root='+str(root), '--generators=no', '--man=no',
                           '--recursive-errors=no', *check], capture_output=True, timeout=15,
                          env={'PATH': '/usr/bin:/bin', 'LC_ALL': 'C'})
    assert not proc.returncode and not proc.stderr, proc.stderr.decode()[:800]
    print('PASS offline systemd verification: local and R2 mounts, timers and service instances')


def mount_table(action):
    lines = ['1 0 8:1 / / ro - ext4 fake rw']
    for i, (name, origin) in enumerate(prod.ORIGINS.items(), 2):
        flag = 'ro' if name == 'source' or name == 'archive' and action not in ('tick', 'full') else 'rw'
        lines.append(f'{i} 1 8:1 {origin} {prod.BASE/name} {flag} - ext4 fake rw')
    return lines


def boundaries(lab, config):
    for cli in ([], ['--bound', 'tick'], ['--bound', '../tick'], ['--lab', lab.name]):
        result = subprocess.run([sys.executable, '-I', '-B', 'scripts/production_backup.py', *cli],
                                stdin=subprocess.DEVNULL, capture_output=True, timeout=5)
        assert result.returncode == 1 and not result.stderr and json.loads(result.stdout)['reason'] == 'disabled'
    reject(lambda: prod.parse_approval((UNITS/'approval.json.example').read_bytes(), 'preflight'))
    reject(lambda: prod.parse_approval(b'{"enabled":true,"enabled":true}', 'full'))
    for change in ({'enabled': 1}, {'allow': 'tick'}, {'release': '0'*40}, {'release': '../bad'},
                   {'source': '../source'}, {'archive': 'archive'}, {'key_sha256': None}):
        reject(lambda: prod.parse_approval(json.dumps(config | change), 'full'))
    with patch.object(prod, 'APPROVAL', lab/'absent'), patch.object(prod, 'root_tree'):
        reject(lambda: prod.approval('tick'))
    private = lab/'synthetic'
    private.write_bytes(secrets.token_bytes(32))
    link = lab/'alias'
    link.symlink_to(private.name)
    reject(lambda: prod.read_fixed(link, os.geteuid(), 32))
    reject(lambda: prod.read_fixed(private, os.geteuid(), 32, private=True))  # writable
    private.chmod(0o400)
    assert len(prod.read_fixed(private, os.geteuid(), 32, private=True)) == 32
    os.link(private, lab/'hardlink')
    reject(lambda: prod.read_fixed(private, os.geteuid(), 32, private=True))
    lines = mount_table('gate')
    assert str(prod.BASE/'restore') in prod.check_origins(lines, 'gate')
    for wrong in (lines[:-1], lines+[lines[1]], lines+[lines[1].replace('source ', 'source/media ')],
                  [lines[0], lines[1].replace(' ro ', ' rw '), *lines[2:]],
                  [lines[0], lines[1].replace('8:1', '8:2'), *lines[2:]]):
        reject(lambda: prod.check_origins(wrong, 'gate'))
    for origin in prod.ORIGINS.values():
        for replacement in (origin+'2', origin+'/../data', prod.ORIGINS['source']+'/archive'):
            reject(lambda: prod.check_origins([line.replace(origin, replacement) for line in lines], 'gate'))
    print('PASS disabled checkout, strict approval, credentials, mount origins, alias and nesting denial')


def exercise_production(lab, seed):
    templates(lab)
    source, archive, target = lab/'source', lab/'archive', lab/'restore'
    archive.mkdir()
    target.mkdir()
    (archive/'.online-v1').touch()
    key = secrets.token_bytes(32)
    config = dict(enabled=True, allow='full', key_sha256=hashlib.sha256(key).hexdigest(), release='a'*40)
    boundaries(lab, config)
    start = time.time_ns()-10*policy.DAY
    epoch = (source/'.auth-epoch').stat()
    original_statvfs = os.statvfs

    def flags(path):
        if path == source:
            return type('ReadOnly', (), {'f_flag': os.ST_RDONLY})()
        return original_statvfs(path)

    def run(action, hours=0, point=None, secret=key, *, cli=False):
        cfg = config | {'allow': action}
        if action in ('status', 'plan', 'restore'):
            del cfg['release']
        if point:
            cfg.update(stamp=point['stamp'], sha256=point['sha256'])
        # Replace all host boundaries before invoking the production orchestrator.
        with (patch.object(prod, 'BASE', lab), patch.object(prod, 'check_identity'),
              patch.object(prod, 'approval', return_value=prod.parse_approval(json.dumps(cfg), action)),
              patch.object(prod, 'credential', return_value=secret), patch('os.statvfs', side_effect=flags),
              patch.object(prod, 'open', return_value=io.StringIO('\n'.join(mount_table(action))), create=True),
              patch('time.time_ns', return_value=start+int(hours*c.HOUR))):
            if cli:
                stream = io.StringIO()
                with contextlib.redirect_stdout(stream):
                    code = prod.main(action)
                return code, json.loads(stream.getvalue())
            return prod.run(action)

    def drill(point, hours):
        result = run('restore', hours, point)
        data = target/result['lab']/'restored/data'
        assert not (data/'.auth-epoch').exists() and r.validate(data, r.inventory(data)) == 'v6.5'
        with r.connect(data, frozen=True) as db:
            assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        assert (data/'media/large.webp').read_bytes() == large
        target.rename(lab/('completed-'+point['stamp']))
        target.mkdir()

    with contextlib.closing(sqlite3.connect(source/r.DB)) as writer:
        writer.execute('PRAGMA journal_mode=WAL')
        seed(source, writer)
        large = secrets.token_bytes(r.CHUNK+13)
        (source/'media/large.webp').write_bytes(large)
        budget = run('preflight')
        assert budget['gate_required_bytes'] > budget['required_bytes'] > r.RESERVE+2*len(large)
        with patch('shutil.disk_usage') as usage:
            usage.return_value.free = budget['required_bytes']+1
            assert run('preflight')['gate_low']
        assert run('tick', cli=True) == (1, {'state': 'error', 'reason': 'first full required'})
        assert run('full', secret=secrets.token_bytes(32), cli=True)[1]['reason'] == 'key'
        with online.locked(archive):
            assert run('full', cli=True)[1]['reason'] == 'locked'
        with patch('shutil.disk_usage') as usage:
            usage.return_value.free = r.RESERVE+2*r.CHUNK
            reject(lambda: run('preflight'))
        assert set(archive.iterdir()) == {archive/'.online-v1'}
        replaced = source/'media/replaced.webp'
        replaced.write_bytes(b'BEFORE')
        first = run('full')
        assert first['last_full_stamp'] == first['stamp']
        drill(first, 0.1)
        assert run('tick', 1)['state'] == 'scheduled'
        replaced.write_bytes(b'AFTER')
        second = run('tick', 6)
        assert second['reused'] and second['last_full_stamp'] == first['stamp']
        assert second['missed_tick'] and online.exit_code(second) == 2
        assert not run('tick', 6.05)['missed_tick']
        assert run('status', 6.1)['last_success_stamp'] == second['stamp']
        drill(second, 6.2)
        with patch('continuity.seal', side_effect=OSError('PRIVATE '+str(lab))):
            assert run('tick', 12, cli=True) == (1, {'state': 'error', 'reason': 'io'})
        state = run('status', 13.1)
        assert state['verified_stamp'] == second['stamp'] and state['overdue'] and state['failures'] == 1
        assert state['last_failure_stamp'] == str(start+12*c.HOUR) and state['last_failure'] == 'io'
        assert run('tick', 12.1)['retry_after_seconds'] > 0
        before = c.history(archive)
        assert run('plan', 13.2)['pending_bytes'] > 0 and before == c.history(archive)
        print('PASS preflight, key pin, lock, no bootstrap by timer, full/delta restore, redaction and stale status')

        # Interrupt a restore after authentication, never promote the incomplete plaintext.
        original = c.verify_objects

        def interrupt(folder, index, key, destination=None):
            if destination:
                raise InterruptedError()
            return original(folder, index, key)

        with patch.object(c, 'verify_objects', side_effect=interrupt):
            reject(lambda: run('restore', 14, second))
        assert list(target.glob('*/restored/.incomplete')) and not list(target.glob('*/restored/data'))
        reject(lambda: run('restore', 14.1, second))
        target.rename(lab/'interrupted')
        target.mkdir()
        base = archive/'points'/('ready-'+first['stamp'])
        index, _ = c.load_index(base, first['stamp'], key)
        # Even a superseded object in the independent baseline must survive retention.
        plan_copy = lab/'baseline-check'
        shutil.copytree(archive, plan_copy)
        old = base/str(index['files']['media/replaced.webp'][3])
        (plan_copy/old.relative_to(archive)).rename(lab/'detached-baseline')
        reject(lambda: policy.report(plan_copy, *before, key, start+400*policy.DAY))
        obj = base/str(index['files']['media/large.webp'][3])
        for mode in ('missing', 'truncated', 'altered', 'wrong-key'):
            copy = lab/mode
            shutil.copytree(archive, copy)
            path = copy/obj.relative_to(archive)
            candidate = key
            if mode == 'missing':
                path.rename(lab/'detached-object')
            elif mode == 'truncated':
                path.write_bytes(path.read_bytes()[:-1])
            elif mode == 'altered':
                raw = path.read_bytes()
                path.write_bytes(raw[:-1]+bytes([raw[-1] ^ 1]))
            else:
                candidate = secrets.token_bytes(32)
            with online.locked(copy):
                reject(lambda: online.execute('restore', candidate, source, copy, target, None,
                                              second['stamp'], second['sha256'], bound=True))
            assert not any(target.iterdir())
        assert run('status', 15)['verified_stamp'] == second['stamp']
        assert run('tick', 7*24)['full']
        assert epoch.st_ctime_ns == (source/'.auth-epoch').stat().st_ctime_ns
        print('PASS incomplete restore quarantine, missing/truncated/altered blocks, wrong key, clean weekly full')
