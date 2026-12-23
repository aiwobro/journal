"""Online backup engine and synthetic-only CLI. Production authorization lives in production_backup.py."""
import argparse
import contextlib
import fcntl
import json
import os
import re
import shutil
import sys
import time

import backup_policy as policy
import continuity as c
import online_source
import recovery as r
from recovery import require

REASONS = {'space', 'clock', 'media busy', 'media changed', 'file limit', 'database limit', 'index limit',
           'wal required', 'schema', 'unexpected file', 'unsafe source', 'source changed', 'release gate',
           'pin', 'key', 'release', 'missing dependency', 'binding', 'verification', 'io', 'timeout', 'interrupted',
           'disabled', 'configuration', 'first full required', 'locked'}


def reason(exc):
    if isinstance(exc, BlockingIOError):
        return 'locked'
    if isinstance(exc, TimeoutError):
        return 'timeout'
    if isinstance(exc, OSError):
        return 'io'
    return str(exc) if type(exc) is ValueError and str(exc) in REASONS else 'verification'


def private(path):
    r.directory(path)
    require(not path.stat().st_mode & 0o077, 'binding')


def check_volumes(base, action, mounted):
    source, archive, target = base/'source', base/'archive', base/'restore'
    paths = [archive]
    if action in ('tick', 'full', 'gate', 'preflight'):
        paths.append(source)
    if action in ('restore', 'gate'):
        paths.append(target)
    for path in paths:
        require(str(path) in mounted and not any(m.startswith(str(path)+'/') for m in mounted), 'binding')
        r.directory(path)
    require(len({p.stat().st_dev for p in paths}) == 1 and
            len({p.stat().st_ino for p in paths}) == len(paths), 'binding')
    if source in paths:
        private(source)
        require(os.statvfs(source).f_flag & os.ST_RDONLY, 'binding')
    if target in paths:
        private(target)
        require(not any(target.iterdir()), 'binding')
    private(archive)
    # Never initialize a production archive or mix it with existing backups.
    marker = archive/'.online-v1'
    require(r.regular(marker)[1] == 0 and
            all(p.name in ('.online-v1', 'points', 'pulse') for p in archive.iterdir()), 'binding')
    return source, archive, target


@contextlib.contextmanager
def locked(archive):
    private(archive)
    fd = os.open(archive, online_source.DIR)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def heartbeat(archive, now, update):
    pulse = archive/'pulse'
    # Measure the previous interval before advancing it. A first tick starts the clock.
    missed = not update
    if pulse.exists():
        age = now-r.regular(pulse)[2]
        require(age >= 0, 'clock')
        missed = age >= 3*c.HOUR//4
    elif update:
        pulse.open('xb').close()
    if update:
        os.utime(pulse, ns=(now, now), follow_symlinks=False)
    return missed


def failure(folder):
    path = folder/'failure'
    if path.exists() and r.regular(path)[1] <= 32:
        value = path.read_text(encoding='ascii')
        if value in REASONS:
            return value
    return 'interrupted'


def capture(source, archive, now, key, release, latest, force, *, bound):
    points = archive/'points'
    points.mkdir(mode=0o700, exist_ok=True)
    c.sync_dir(archive)
    stamp = str(now)
    require(re.fullmatch(c.STAMP, stamp), 'clock')
    work = points/('pending-'+stamp)
    work.mkdir(mode=0o700)
    c.sync_dir(points)
    try:
        c.space(work, c.MAX_INDEX)
        prior = None
        if latest and not force:
            prior, _ = c.load_index(points/('ready-'+latest), latest, key)
        with online_source.snapshot(source, bound=bound) as snapshot:
            result = c.seal(work, stamp, key, release, prior, *snapshot, transport=True)
        result['low_space'] |= shutil.disk_usage(points).free <= policy.WARNING
        result.update(last_success_stamp=stamp, last_full_stamp=stamp if result['full'] else prior['full'])
        c.publish(work, stamp)
        return result
    except Exception as exc:
        # A killed worker may leave no marker. The pending directory itself is durable.
        if work.exists():
            with (work/'failure').open('x', encoding='ascii') as out:
                out.write(reason(exc))
        raise


def drill(action, source, points, target, key, state, release, stamp, pin, *, bound):
    require(stamp and re.fullmatch(c.STAMP, stamp) and pin and re.fullmatch(c.SHA, pin), 'pin')
    folder = points/('ready-'+stamp)
    index, _ = c.load_index(folder, stamp, key, pin)

    def gate():
        require(index['release'] == release and index['full'] == stamp == state['stamp'] and
                not state['failures'] and 0 <= time.time_ns()-int(stamp) <= c.HOUR//4, 'release gate')

    if action == 'gate':
        gate()
        c.space(target, 2*c.restore_size(index))
    c.verify_objects(folder, index, key)
    dest = target/('drill-'+str(time.time_ns()))
    dest.mkdir(mode=0o700)
    result = c.recover(folder, index, key, destination=dest)
    if action == 'gate':
        online_source.verify_stopped(source, index, bound=bound)
        gate()
        result['state'] = 'rollback-checked'
    return result


def validate(action, key, release):
    require(len(key) == 32, 'key')
    require(action in ('tick', 'full', 'status', 'plan', 'gate', 'restore'), 'action')
    if action in ('tick', 'full', 'gate'):
        require(release and re.fullmatch(c.REV, release), 'release')


def run(action, key, *, lab, release=None, stamp=None, pin=None):
    require(isinstance(lab, str), 'binding')
    validate(action, key, release)
    with r.workspace(lab) as root:
        archive, target = root/'archive', root/'drills'
        if action in ('tick', 'full'):
            archive.mkdir(mode=0o700, exist_ok=True)
        if action in ('restore', 'gate'):
            target.mkdir(mode=0o700, exist_ok=True)
            private(target)
        with locked(archive):
            return execute(action, key, root/'source', archive, target, release, stamp, pin, bound=False)


def execute(action, key, source, archive, target, release, stamp, pin, *, bound):
    """Caller holds the archive lock; all paths come from a validated workspace or mount set."""
    validate(action, key, release)
    now = time.time_ns()
    ready, pending = c.history(archive)
    state = policy.schedule(ready, pending, now)
    points = archive/'points'
    if action in ('restore', 'gate'):
        return drill(action, source, points, target, key, state, release, stamp, pin, bound=bound)
    latest = state['stamp']
    if bound and action == 'tick':
        require(latest, 'first full required')
    state['missed_tick'] = heartbeat(archive, now, action == 'tick')
    if action == 'full' or action == 'tick' and state['due'] and not state['retry_after_seconds']:
        result = capture(source, archive, now, key, release, latest, action == 'full', bound=bound)
        if action == 'tick':
            result['missed_tick'] = state['missed_tick']
        return result
    if pending:
        state['last_failure'] = failure(points/('pending-'+pending[-1]))
        state['last_failure_stamp'] = pending[-1]
    free = shutil.disk_usage(archive).free
    state.update(free_bytes=free, low_space=free <= policy.WARNING, pending=len(pending))
    if latest:
        folder = points/('ready-'+latest)
        index, sha = c.load_index(folder, latest, key)
        state.update(sha256=sha, release=index['release'], schema=index['schema'],
                     last_success_stamp=latest, last_full_stamp=index['full'],
                     full_overdue=now-int(index['full']) >= c.FULL_INTERVAL)
        require(index['full'] in ready, 'missing dependency')
        state['low_space'] |= free <= r.RESERVE+2*c.restore_size(index)
        if action == 'status':
            c.verify_objects(folder, index, key)
            state['verified_stamp'] = latest
    if action == 'plan':
        state.update(policy.report(archive, ready, pending, key, now))
    state['state'] = ('failed' if state['failures'] else 'missing' if not latest else
                      'missed-tick' if state['missed_tick'] else 'due' if state['due'] else
                      'low-space' if state['low_space'] else 'scheduled')
    return state


def exit_code(result):
    ok = result['state'] in ('scheduled', 'verified', 'restored', 'rollback-checked', 'preflight')
    return 0 if ok and not any(result.get(k) for k in ('low_space', 'forecast_low', 'full_overdue', 'missed_tick')) else 2


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['tick', 'full', 'status', 'plan', 'gate', 'restore'])
    parser.add_argument('--lab', required=True)
    parser.add_argument('--release')
    parser.add_argument('--stamp')
    parser.add_argument('--sha256')
    args = parser.parse_args()
    try:
        result = run(args.action, sys.stdin.buffer.read(33), lab=args.lab, release=args.release,
                     stamp=args.stamp, pin=args.sha256)
    except Exception as exc:
        print(json.dumps(dict(state='error', reason=reason(exc))))
        sys.exit(1)
    print(json.dumps(result))
    sys.exit(exit_code(result))
