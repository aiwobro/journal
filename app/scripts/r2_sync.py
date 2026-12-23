"""Installed, explicitly approved systemd adapter. Never loads an archive decryption key."""
import contextlib
import json
import os
from pathlib import Path
import pwd
import re
import stat
import sys
import time

INSTALL = Path('/usr/local/lib/shanwai-backup')
BASE = Path('/run/shanwai-r2')
STATE = Path('/var/lib/shanwai-r2')
APPROVAL = Path('/etc/shanwai-r2/approval.json')

if __name__ == '__main__':
    if not (sys.flags.isolated and sys.flags.dont_write_bytecode and Path(__file__) == INSTALL/'r2_sync.py'
            and sys.argv[1:] == ['--bound']):
        print('{"state":"error","reason":"disabled"}')
        sys.exit(1)
    sys.path.insert(0, str(INSTALL))

import continuity as c
import online_backup as online
import production_backup as prod
import r2_transfer
import recovery as r
from r2_s3 import R2, Failure, check


def config(raw):
    def unique(pairs):
        check(len(dict(pairs)) == len(pairs), 'configuration')
        return dict(pairs)

    cfg = json.loads(raw, object_pairs_hook=unique)
    check(type(cfg) is dict and cfg.get('enabled') is True, 'disabled')
    check(set(cfg) == {'enabled', 'account_id', 'mode', 'first', 'first_sha256', 'max_bytes'} and
          cfg['mode'] in ('plan', 'sync', 'audit') and type(cfg['max_bytes']) is int and cfg['max_bytes'] > 0,
          'configuration')
    for key, pattern in [('account_id', '[a-f0-9]{32}'), ('first', c.STAMP), ('first_sha256', c.SHA)]:
        check(type(cfg[key]) is str and re.fullmatch(pattern, cfg[key]) and cfg[key].strip('0'), 'configuration')
    return cfg


def client_for(cfg):
    directory = Path('/run/credentials/shanwai-r2.service')
    check(os.environ.get('CREDENTIALS_DIRECTORY') == str(directory), 'binding')
    prod.root_tree(directory.parent)
    info = directory.lstat()
    check(stat.S_ISDIR(info.st_mode) and info.st_uid in (0, os.geteuid()) and not info.st_mode & 0o027 and
          os.statvfs(directory).f_flag & os.ST_RDONLY, 'binding')
    pair = json.loads(prod.read_fixed(directory/'r2.json', os.geteuid(), 1024, private=True))
    check(set(pair) == {'access_key_id', 'secret_access_key'}, 'configuration')
    return R2(cfg['account_id'], pair['access_key_id'], pair['secret_access_key'], writable=cfg['mode'] == 'sync')


def category(exc):
    return str(exc) if isinstance(exc, Failure) else online.reason(exc)


def scheduled(archive, db, cfg, client):
    previous = db.execute('SELECT started,failures,reason FROM attempts WHERE id=1').fetchone()
    now = time.time_ns()
    failures = previous[1] if previous else 0
    health = {}
    if failures:
        check(now >= previous[0], 'clock')
        delay = min(6*c.HOUR, (c.HOUR//2) << min(4, failures-1))
        wait = max(0, (previous[0]+delay-now+10**9-1)//10**9)
        health.update(failures=failures, last_failure=previous[2], last_attempt_ns=previous[0],
                      retry_after_seconds=wait)
        if cfg['mode'] == 'sync' and wait:
            return dict(state='backoff', **health)
    if cfg['mode'] != 'sync':
        return r2_transfer.sync(archive, db, cfg, client) | health
    # Autocommit before any request; a killed service is a failed attempt, not an immediate retry.
    db.execute('INSERT OR REPLACE INTO attempts VALUES (1,?,?,?)', (now, failures+1, 'interrupted'))
    try:
        result = r2_transfer.sync(archive, db, cfg, client)
    except Exception as exc:
        db.execute('UPDATE attempts SET reason=? WHERE id=1', (category(exc),))
        raise
    db.execute('UPDATE attempts SET failures=0 WHERE id=1')
    return result


def run():
    uid = os.geteuid()
    check(uid == os.getuid() and uid != 0, 'binding')
    user = pwd.getpwuid(uid)
    check(user.pw_name == 'shanwai-r2' and os.getegid() == user.pw_gid != 0 and
          set(os.getgroups()) <= {user.pw_gid}, 'binding')
    for path in (INSTALL, APPROVAL.parent, BASE, STATE.parent):
        prod.root_tree(path)
    cfg = config(prod.read_fixed(APPROVAL, 0, 4096))
    with open('/proc/self/mountinfo', encoding='utf8', errors='surrogateescape') as lines:
        mounts = prod.check_origins(lines, 'status', mount_base=BASE)
    _, archive, _ = online.check_volumes(BASE, 'status', mounts)
    check(os.statvfs(archive).f_flag & os.ST_RDONLY and not archive.samefile(STATE), 'binding')
    path = STATE/(cfg['account_id']+'-'+cfg['first']+'.sqlite')
    with online.locked(STATE), contextlib.ExitStack() as stack:
        if cfg['mode'] != 'plan':
            c.space(STATE, 16*r.CHUNK)
        db = stack.enter_context(contextlib.closing(r2_transfer.open_state(path, readonly=cfg['mode'] == 'plan')))
        client = None if cfg['mode'] == 'plan' else stack.enter_context(contextlib.closing(client_for(cfg)))
        return scheduled(archive, db, cfg, client)


def main():
    os.umask(0o077)
    try:
        result = run()
    except Exception as exc:
        print(json.dumps(dict(state='error', reason=category(exc))))
        return 1
    print(json.dumps(result))
    return 2 if result.get('failures') or result['pending'] or result['overdue'] or result.get('over_budget') else 0


if __name__ == '__main__':
    sys.exit(main())
