"""Synthetic production boundary. No mount, service manager or production credential access."""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import stat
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
    for value in ('User=shanwai\n', 'OpenFile=/etc/shanwai-backup/archive.key:archive.key:read-only', 'ProtectSystem=strict',
                  'SystemCallErrorNumber=EPERM',
                  'PrivateNetwork=yes', 'SystemCallFilter=~@network-io', 'TimeoutStartSec=45min',
                  'MemoryMax=490M', 'MemorySwapMax=80M', 'CPUQuota=75%', 'LimitCORE=0',
                  'CapabilityBoundingSet=\n', 'UMask=0077', '-I -B', '--bound %i', prod.ORIGINS['archive']):
        assert value in body
    assert 'Environment=' not in body and 'ExecStartPre=' not in body
    schedule = (units/timer).read_text()
    assert 'Persistent=yes' in schedule and 'OnCalendar=*-*-* *:00/15:00' in schedule
    for role, kind in [('backup', 'archive'), ('r2', 'queue')]:
        rules = (UNITS/(role+'.tmpfiles.in')).read_text().splitlines()
        directory = Path(prod.ORIGINS[kind])
        assert f'd {directory.parent} 0700 root root -' in rules
        assert f'd {directory} 0700 shanwai shanwai -' in rules
        assert all(line.startswith(('#', 'd ')) for line in rules)
    assert 'd /var/lib/shanwai-backup 0700 root root -' in (UNITS/'backup.tmpfiles.in').read_text()
    assert 'BindReadOnlyPaths=/opt/shanwai/data:/run/shanwai-continuity/source' in (UNITS/'source.conf').read_text()
    assert 'BindReadOnlyPaths='+prod.ORIGINS['archive']+':/run/shanwai-continuity/archive' in (UNITS/'read-only.conf').read_text()
    for name in ('shanwai-r2.service', 'shanwai-r2.timer'):
        shutil.copy(UNITS/name, units)
    upload = (units/'shanwai-r2.service').read_text()
    assert 'archive.key' not in upload and 'OpenFile=/etc/shanwai-r2/r2.json:r2.json:read-only' in upload and 'r2.json' not in body
    assert 'InaccessiblePaths=-/opt/shanwai' in upload and 'StateDirectory=' not in upload
    assert 'BindReadOnlyPaths='+prod.ORIGINS['archive']+':/run/shanwai-r2/archive' in upload
    assert 'BindPaths='+prod.ORIGINS['queue']+':/run/shanwai-r2/queue' in upload
    for unit in (upload, body):
        assert {'User=shanwai', 'Group=shanwai', 'PrivatePIDs=yes', 'PrivateMounts=yes',
                'ProtectSystem=strict', 'NoNewPrivileges=yes'} <= set(unit.splitlines())
        assert 'idmap' not in unit and 'CapabilityBoundingSet=\n' in unit and 'LoadCredential=' not in unit
    check = [timer, 'shanwai-r2.service', 'shanwai-r2.timer']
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
    expected = {'archive'}
    if action in ('preflight', 'full', 'tick', 'gate'):
        expected.add('source')
    if action in ('restore', 'gate'):
        expected.add('restore')
    if action == 'r2':
        expected.add('queue')
    for i, (name, origin) in enumerate(prod.ORIGINS.items(), 2):
        if name not in expected:
            continue
        flag = 'ro' if name == 'source' or name == 'archive' and action not in ('tick', 'full') else 'rw'
        lines.append(f'{i} 1 8:1 {origin} {prod.BASE/name} {flag} - ext4 fake rw')
    return lines


def boundaries(lab, config):
    # Exercise Linux dump protection only inside a disposable child, never on the host service.
    subprocess.run([sys.executable, '-I', '-B', '-c',
                    "import sys; sys.path.insert(0, 'scripts'); import production_backup as p; p.protect_process()"],
                   check=True, timeout=5)
    with (patch.object(prod, 'os') as identity, patch.object(prod, 'root_tree'),
          patch.object(prod, 'protect_process') as protect, patch('pwd.getpwuid') as lookup):
        identity.getuid.return_value = identity.geteuid.return_value = identity.getegid.return_value = 999
        identity.getgroups.return_value = [999]
        lookup.return_value.pw_gid = 999
        for other in ('root', 'shanwai-backup', 'shanwai-r2', 'other'):
            lookup.return_value.pw_name = other
            reject(prod.check_identity)
        lookup.return_value.pw_name = 'shanwai'
        prod.check_identity()
        protect.assert_called_once()
        identity.getgroups.return_value = [999, 1000]
        reject(prod.check_identity)
    for action, path in [('tick', prod.ORIGINS['source']), ('status', Path(prod.ORIGINS['archive']).parent),
                         ('restore', Path(prod.ORIGINS['restore']).parent), ('r2', '/opt/shanwai'),
                         ('r2', Path(prod.ORIGINS['queue']).parent)]:
        with patch.object(prod.os, 'access', side_effect=lambda p, mode: p == path):
            reject(lambda: prod.check_host_access(action))
        with patch.object(prod.os, 'access', return_value=False):
            prod.check_host_access(action)
    print('PASS single UID, process protection, host alias and extra-group denial')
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
    with patch.dict(os.environ, {}, clear=True):
        reject(lambda: prod.service_secret(private, 32))
        with patch.dict(os.environ, {'LISTEN_PID': str(os.getpid()), 'LISTEN_FDS': '1', 'LISTEN_FDNAMES': 'wrong'}):
            reject(lambda: prod.service_secret(private, 32))
    private.chmod(0o400)
    # Model systemd's host LISTEN_PID and the child's private PID 1. Never use a real inherited fd.
    with (patch.object(prod, 'os') as system, patch.object(prod.fcntl, 'fcntl', return_value=os.O_RDONLY) as flags):
        system.environ = {'LISTEN_PID': '725', 'LISTEN_FDS': '1', 'LISTEN_FDNAMES': private.name}
        system.getpid.return_value, system.getppid.return_value = 1, 0
        system.R_OK, system.O_ACCMODE, system.O_RDONLY = os.R_OK, os.O_ACCMODE, os.O_RDONLY
        system.access.return_value = False
        system.path.samestat.return_value = True
        info = system.fstat.return_value
        info.st_mode, info.st_uid, info.st_nlink, info.st_size = stat.S_IFREG | 0o400, 0, 1, 32
        system.pread.return_value = secrets.token_bytes(32)
        assert len(prod.service_secret(private, 32)) == 32
        system.close.assert_called_once_with(3)
        system.path.samestat.return_value = False
        reject(lambda: prod.service_secret(private, 32))
        system.path.samestat.return_value = True
        system.access.return_value = True
        reject(lambda: prod.service_secret(private, 32))
        system.access.return_value = False
        flags.return_value = os.O_RDWR
        reject(lambda: prod.service_secret(private, 32))
        flags.return_value = os.O_RDONLY
        system.getpid.return_value = 725
        reject(lambda: prod.service_secret(private, 32))
        system.pread.assert_called_once()
    assert len(prod.read_fixed(private, os.geteuid(), 32, private=True)) == 32
    os.link(private, lab/'hardlink')
    reject(lambda: prod.read_fixed(private, os.geteuid(), 32, private=True))
    lines = mount_table('gate')
    assert str(prod.BASE/'restore') in prod.check_origins(lines, 'gate')
    for wrong in (lines[:-1], lines+[lines[1]], lines+[lines[1].replace('source ', 'source/media ')],
                  [lines[0], lines[1].replace(' ro ', ' rw '), *lines[2:]],
                  [lines[0], lines[1].replace('8:1', '8:2'), *lines[2:]]):
        reject(lambda: prod.check_origins(wrong, 'gate'))
    upload = mount_table('r2')
    prod.check_origins(upload, 'r2')
    for wrong in (upload[:-1], upload+[lines[1]], [upload[0], upload[1].replace(' ro ', ' rw '), upload[2]],
                  [upload[0], upload[1], upload[2].replace(' rw ', ' ro ')],
                  [upload[0].replace(' ro ', ' rw '), *upload[1:]]):
        reject(lambda: prod.check_origins(wrong, 'r2'))
    for name, origin in prod.ORIGINS.items():
        action, sample = ('r2', upload) if name == 'queue' else ('gate', lines)
        for replacement in (origin+'2', origin+'/../data', prod.ORIGINS['source']+'/archive'):
            reject(lambda: prod.check_origins([line.replace(origin, replacement) for line in sample], action))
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
        with (patch.object(prod, 'BASE', lab), patch.object(prod, 'check_identity'), patch.object(prod, 'check_host_access'),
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
