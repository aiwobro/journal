"""Systemd-only adapter. Never take paths, a release or key material from the CLI."""
import ctypes
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import stat
import sys
import time

INSTALL = Path('/usr/local/lib/shanwai-backup')
BASE = Path('/run/shanwai-continuity')
APPROVAL = Path('/etc/shanwai-backup/approval.json')
ORIGINS = {'source': '/opt/shanwai/data', 'archive': '/var/backups/shanwai/private/continuous',
           'restore': '/var/lib/shanwai-backup/restore', 'queue': '/var/lib/shanwai-r2/queue'}
ACTIONS = ('preflight', 'full', 'tick', 'status', 'plan', 'restore', 'gate')

# Fail before resolving any host account, mounts, configuration or credentials in a checkout.
if __name__ == '__main__':
    if not (sys.flags.isolated and sys.flags.dont_write_bytecode and
            Path(__file__) == INSTALL/'production_backup.py' and len(sys.argv) == 3 and
            sys.argv[1] == '--bound' and sys.argv[2] in ACTIONS):
        print('{"state":"error","reason":"disabled"}')
        sys.exit(1)
    sys.path.insert(0, str(INSTALL))

import backup_policy as policy
import continuity as c
import online_backup as online
import online_source
import recovery as r
from recovery import require


def root_tree(directory):
    for path in (*reversed(directory.parents), directory):
        info = path.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == 0 and not info.st_mode & 0o022, 'binding')


def protect_process():
    # Same UID as the website: block ordinary ptrace and /proc/<pid>/{root,fd} inspection.
    prctl = ctypes.CDLL(None).prctl
    pr_set_dumpable, pr_get_dumpable = 4, 3
    require(prctl(pr_set_dumpable, 0, 0, 0, 0) == 0 and prctl(pr_get_dumpable, 0, 0, 0, 0) == 0, 'binding')


def check_identity(*, mount_base=None):
    uid = os.geteuid()
    require(uid != 0 and uid == os.getuid(), 'binding')
    account = pwd.getpwuid(uid)
    require(account.pw_name == 'shanwai' and os.getegid() == account.pw_gid != 0 and
            set(os.getgroups()) <= {account.pw_gid}, 'binding')
    protect_process()
    root_tree(INSTALL)
    root_tree(BASE if mount_base is None else mount_base)


def check_host_access(action):
    # Only the service-private bind destinations should be usable, not their host aliases.
    private = ['archive']
    if action in ('restore', 'gate'):
        private.append('restore')
    if action == 'r2':
        private.append('queue')
        require(not os.access('/opt/shanwai', os.X_OK), 'binding')
    elif action in ('preflight', 'tick', 'full', 'gate'):
        require(not os.access(ORIGINS['source'], os.W_OK), 'binding')
    for name in private:
        require(not os.access(Path(ORIGINS[name]).parent, os.X_OK), 'binding')


def read_fixed(path, owner, limit, *, private=False):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid in (0, owner) and
                not info.st_mode & (0o337 if private else 0o022) and info.st_size <= limit, 'binding')
        data = stream.read(limit+1)
        require(len(data) == info.st_size, 'binding')
        return data


def parse_approval(raw, action):
    def unique(pairs):
        require(len(dict(pairs)) == len(pairs), 'configuration')
        return dict(pairs)

    try:
        config = json.loads(raw, object_pairs_hook=unique)
    except (ValueError, RecursionError):
        raise ValueError('configuration') from None
    require(type(config) is dict and config.get('enabled') is True, 'disabled')
    require(action in ACTIONS and (config.get('allow') == action or
            config.get('allow') == 'tick' and action in ('plan', 'status')), 'disabled')
    fields = {'key_sha256': c.SHA}
    if action in ('preflight', 'full', 'tick', 'gate') or config['allow'] == 'tick':
        fields['release'] = c.REV
    if action in ('restore', 'gate'):
        fields.update(stamp=c.STAMP, sha256=c.SHA)
    require(set(config) == {'enabled', 'allow', *fields}, 'configuration')
    for field, pattern in fields.items():
        value = config[field]
        require(type(value) is str and re.fullmatch(pattern, value) and value.strip('0'), 'configuration')
    return config


def approval(action):
    try:
        root_tree(APPROVAL.parent)
        return parse_approval(read_fixed(APPROVAL, 0, 4096), action)
    except OSError:
        raise ValueError('configuration') from None


def service_secret(path, limit):
    # PID 1 opens a root-only file. No UID-readable copy in /run/credentials.
    # PrivatePIDs=yes: systemd 257 exports the host PID, but the service itself is PID 1.
    # Authenticate the descriptor against the fixed, root-owned inode below, not the PID text.
    require(os.getpid() == 1 and os.getppid() == 0 and
            re.fullmatch(r'[1-9][0-9]*', os.environ.get('LISTEN_PID', '')) and
            os.environ.get('LISTEN_FDS') == '1' and os.environ.get('LISTEN_FDNAMES') == path.name, 'binding')
    fd = 3
    os.set_inheritable(fd, False)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o400 and
                info.st_uid == 0 and info.st_nlink == 1 and 0 < info.st_size <= limit and
                os.path.samestat(info, path.lstat()) and not os.access(path, os.R_OK) and
                fcntl.fcntl(fd, fcntl.F_GETFL) & os.O_ACCMODE == os.O_RDONLY, 'binding')
        data = os.pread(fd, limit+1, 0)
        require(len(data) == info.st_size, 'binding')
        return data
    finally:
        os.close(fd)


def credential(action):
    return service_secret(APPROVAL.parent/'archive.key', 32)


def check_origins(lines, action, *, mount_base=None):
    # mountinfo root is relative to the filesystem root, not the namespace path.
    # Only support a single local filesystem rooted at /, with no nested/stacked binds.
    base = BASE if mount_base is None else mount_base
    names = ['archive']
    if action == 'r2':
        names.append('queue')
    if action in ('preflight', 'full', 'tick', 'gate'):
        names.append('source')
    if action in ('restore', 'gate'):
        names.append('restore')
    mounts = {}
    for line in lines:
        fields = line.split()
        path = fields[4]
        if path == '/' or path.startswith(str(base)+'/'):
            require(path not in mounts, 'binding')
            mounts[path] = fields[2], fields[3], fields[5].split(','), fields[fields.index('-')+1]
    require(set(mounts) == {'/', *(str(base/name) for name in names)}, 'binding')
    device, root, root_flags, fs = mounts['/']
    require(root == '/' and 'ro' in root_flags and fs in ('ext4', 'xfs'), 'binding')
    for name in names:
        path = str(base/name)
        dev, origin, flags, kind = mounts[path]
        require((dev, origin, kind) == (device, ORIGINS[name], fs), 'binding')
        readonly = name == 'source' or name == 'archive' and action not in ('tick', 'full')
        require(('ro' if readonly else 'rw') in flags, 'binding')
    return set(mounts)


def preflight(source, archive, key):
    ready, pending = c.history(archive)
    policy.schedule(ready, pending, time.time_ns())
    if ready:
        c.load_index(archive/'points'/('ready-'+ready[-1]), ready[-1], key)
    c.space(archive, c.MAX_INDEX)
    with online_source.snapshot(source, bound=True) as (files, schema, raw, open_media):
        size = len(raw)
        for name, identity in files.items():
            if name != r.DB:
                with open_media(name):
                    size += identity[1]
        # Conservative full + independent drill estimate, not a disk reservation.
        restore = size+len(files)*8192+c.MAX_INDEX
        needed = 2*restore + c.MAX_INDEX + c.vault.TAG*(size//r.CHUNK+len(files)) + 8192
        c.space(archive, needed)
        free = shutil.disk_usage(archive).free
    return dict(state='preflight', schema=schema, free_bytes=free, required_bytes=needed+r.RESERVE,
                gate_required_bytes=needed+restore+r.RESERVE, gate_low=free <= needed+restore+r.RESERVE,
                low_space=free <= policy.WARNING, pending=len(pending))


def run(action):
    check_identity()
    config = approval(action)
    check_host_access(action)
    with open('/proc/self/mountinfo', encoding='utf8', errors='surrogateescape') as info:
        mounts = check_origins(info, action)
    source, archive, target = online.check_volumes(BASE, action, mounts)
    with online.locked(archive):
        if action in ('restore', 'gate'):
            require(not any(target.iterdir()), 'binding')
        key = credential(action)
        require(len(key) == 32 and hmac.compare_digest(hashlib.sha256(key).hexdigest(), config['key_sha256']), 'key')
        if action == 'preflight':
            return preflight(source, archive, key)
        return online.execute(action, key, source, archive, target, config.get('release'), config.get('stamp'),
                              config.get('sha256'), bound=True)


def main(action):
    os.umask(0o077)
    try:
        result = run(action)
    except Exception as exc:
        print(json.dumps(dict(state='error', reason=online.reason(exc))))
        return 1
    print(json.dumps(result))
    return online.exit_code(result)


if __name__ == '__main__':
    sys.exit(main(sys.argv[2]))
