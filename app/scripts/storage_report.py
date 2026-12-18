"""Read-only, bounded inventory for the admin dashboard. Linux local volume, V6.5."""
import hashlib
import json
import os
import re
import resource
import sqlite3
import stat
import sys
import time
from collections import Counter, defaultdict
from contextlib import closing, contextmanager

DB = 'site.sqlite'
DATABASE = {DB: 'database', DB+'-wal': 'wal', DB+'-shm': 'shm', DB+'-journal': 'journal'}
DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FOLDERS = re.compile(r'media|(?:audio|video)(?:/[1-9][0-9]{0,14})?|video/[1-9][0-9]{0,14}/originals')
SOUND = re.compile(r'audio/([1-9][0-9]{0,14})/([a-f0-9]{32})\.(audio|zip|json)')
VIDEO = re.compile(r'video/([1-9][0-9]{0,14})/([a-f0-9]{64})\.(mp4|poster|thumb|plan|pending|json)')
ORIGINAL = re.compile(r'video/([1-9][0-9]{0,14})/originals/([a-f0-9]{64})\.(original)')
PARTS = {'audio': 'audio', 'zip': 'metadata', 'json': 'manifest', 'mp4': 'playback',
         'original': 'original', 'poster': 'poster', 'thumb': 'thumb', 'plan': 'plan'}
FIELDS = {'posts': 'cover_id body soundtrack', 'albums': 'photos soundtrack',
          'music': 'cover_id source_key', 'videos': 'cover_id source_key',
          'places': 'works', 'trips': 'works stops', 'moments': 'photos links'}
LIVE, DRAFT, HISTORY = 1, 2, 4


def require(ok):
    if not ok:
        raise ValueError('unverified inventory')


@contextmanager
def directory(parent, name):
    fd = os.open(name, DIR, dir_fd=parent)
    try:
        yield fd
    finally:
        os.close(fd)


def identity(s):
    return s.st_dev, s.st_ino, s.st_size, s.st_ctime_ns, s.st_mtime_ns


def inventory(root):
    # Never descend into unexpected folders, follow links, or open an original.
    device = os.fstat(root).st_dev
    files, dirs, manifests, database = {}, {}, {}, {}
    problems = Counter()
    seen = set()
    count = 0

    def walk(fd, prefix):
        nonlocal count
        before = identity(os.fstat(fd))
        with os.scandir(fd) as entries:
            for entry in entries:
                count += 1
                require(count <= 24000)
                name = prefix + entry.name
                if not prefix and name not in DATABASE and name not in ('media', 'audio', 'video'):
                    continue  # In particular, never inspect .auth-epoch.
                info = entry.stat(follow_symlinks=False)
                regular = stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_dev == device
                if name in DATABASE:
                    require(regular)
                    database[name] = identity(info)
                elif FOLDERS.fullmatch(name) and stat.S_ISDIR(info.st_mode) and info.st_dev == device:
                    with directory(fd, entry.name) as child:
                        require(identity(os.fstat(child)) == identity(info))
                        walk(child, name+'/')
                elif not regular or not prefix or info.st_ino in seen:
                    problems['unsafe'] += 1
                else:
                    seen.add(info.st_ino)
                    files[name] = identity(info)
                    if (SOUND.fullmatch(name) or VIDEO.fullmatch(name)) and name.endswith('.json') and 0 < info.st_size <= 8192:
                        leaf = os.open(entry.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
                        with os.fdopen(leaf, 'rb') as source:
                            require(identity(os.fstat(leaf)) == files[name])
                            raw = source.read(8193)
                            require(len(raw) == info.st_size and identity(os.fstat(leaf)) == files[name])
                            manifests[name] = raw
        require(before == identity(os.fstat(fd)))
        dirs[prefix] = before

    walk(root, '')
    require(DB in database and DB+'-journal' not in database)
    return database, files, dirs, manifests, problems


def number(value):
    if isinstance(value, str) and value.isdecimal():
        value = int(value)
    require(type(value) is int and 0 < value < 2**53)
    return value


def decode(kind, row):
    media, links = set(), set()
    if row.get('cover_id') is not None:
        media.add(('photo', number(row['cover_id'])))
    if row.get('soundtrack') is not None:
        links.add(('music', number(row['soundtrack'])))
    if row.get('source_key') not in (None, ''):
        audio = kind == 'music'
        key = row['source_key']
        require(re.fullmatch('[0-9a-f]{32}' if audio else '[0-9a-f]{64}', key))
        media.add(('audio' if audio else 'video', row['owner_id'], key))
    if row.get('body') is not None:
        stack = [json.loads(row['body'])['root']]
        while stack:
            node = stack.pop()
            if node['type'] == 'upload':
                require(node['relationTo'] == 'media')
                value = node['value']
                media.add(('photo', number(value['id'] if isinstance(value, dict) else value)))
            elif node['type'] == 'block' and node['fields']['blockType'] == 'film':
                film = node['fields'].get('video')
                if film not in (None, ''):
                    links.add(('videos', number(film)))
            children = node.get('children', [])
            require(isinstance(children, list))
            stack.extend(children)
    for field in ('photos', 'works', 'links', 'stops'):
        if row.get(field) is None:
            continue
        items = json.loads(row[field])
        require(isinstance(items, list))
        for item in items:
            if field == 'photos':
                media.add(('photo', number(item['id'])))
            elif field == 'stops':
                links.add(('places', number(item['place'])))
            else:
                target = item['kind']
                require(target in (('posts', 'albums', 'videos') if field == 'works' else FIELDS.keys() - {'moments'}))
                links.add((target, number(item['id'])))
    return media, links


class References:
    def __init__(self, db, problems):
        self.problems = problems
        self.users = {number(i) for i, in db.execute('SELECT id FROM users LIMIT 501')}
        require(len(self.users) <= 500)
        self.photos = {}
        for i, owner, name, size in db.execute('SELECT id,owner_id,filename,filesize FROM media LIMIT 12001'):
            self.photos['photo', number(i)] = (owner, name, size)
        require(len(self.photos) <= 12000)
        self.flags = Counter()
        self.works = defaultdict(set)
        self.bad = set()
        self.remaining = 250000
        self.documents = {}
        # Pull just the reference fields. No long snapshot or write queue slot:
        # the caller rejects a changed data_version even between SELECTs.
        rows = 0
        heads = {}
        for kind, fields in FIELDS.items():
            columns = ['owner_id', '_status', 'visibility', *fields.split()]
            for version in (False, True):
                table = f'_{kind}_v' if version else kind
                select = 'parent_id,latest,' if version else 'id,0,'
                select += ','.join(('version_' if version else '') + c for c in columns)
                for i, latest, *values in db.execute(f'SELECT {select} FROM {table}'):
                    rows += 1
                    require(rows <= 60000)
                    work = (kind, i)
                    row = dict(zip(columns, values))
                    owner = row['owner_id']
                    state = LIVE if row['_status'] == 'published' else DRAFT
                    if version and not latest:
                        state = HISTORY
                    if (not i or owner not in self.users or (version and self.documents.get(work, (None,))[0] != owner)
                            or row['_status'] not in ('published', 'draft')):
                        problems['references'] += 1
                        continue
                    try:
                        assets, links = decode(kind, row)
                    except (ValueError, TypeError, KeyError, RecursionError):
                        problems['references'] += 1
                        continue
                    self.spend(len(assets) + len(links))
                    if not version:
                        self.documents[work] = (owner, state, row['visibility'], assets, links)
                    elif state == HISTORY:
                        for key in assets:
                            self.mark(key, owner, work, HISTORY)
                    else:
                        require(work not in heads)
                        heads[work] = (owner, state, assets, links)
        # A draft-only base may retain the first save while latest moves on.
        # Follow current links only after all seven base tables have been seen.
        for work, (owner, state, _, assets, links) in self.documents.items():
            if state == DRAFT and work in heads:
                for key in assets:
                    self.mark(key, owner, work, HISTORY)
            else:
                self.follow(work, owner, state, assets, links)
        for work, (owner, state, assets, links) in heads.items():
            if state == LIVE:
                if self.documents[work][1] != LIVE:
                    problems['references'] += 1
                for key in assets:
                    self.mark(key, owner, work, state)
            else:
                self.follow(work, owner, state, assets, links)

    def spend(self, amount):
        self.remaining -= amount
        require(self.remaining >= 0)

    def mark(self, key, owner, work, state):
        if key[0] == 'photo' and self.photos.get(key, (None,))[0] != owner:
            self.bad.add(key)
        self.flags[key] |= state
        if state != HISTORY:
            self.works[key].add(work)

    def follow(self, work, owner, state, assets, links):
        for key in assets:
            self.mark(key, owner, work, state)
        seen = set()
        stack = list(links)
        while stack:
            target = stack.pop()
            if target in seen:
                continue
            seen.add(target)
            doc = self.documents.get(target)
            if not doc or doc[0] != owner or (target[0] != 'places' and doc[1:3] != (LIVE, 'public')):
                self.problems['links'] += 1
                continue
            self.spend(len(doc[3]) + len(doc[4]))
            for key in doc[3]:
                self.mark(key, owner, work, state)
            stack.extend(doc[4])


def check_manifest(key, raw, sizes):
    try:
        item = json.loads(raw)
        require(item['key'] == key[2] and item['seconds'] > 0)
        if key[0] == 'audio':
            require(item['format'] in ('mp3', 'm4a') and item['seconds'] <= 1800)
            expected = {'audio': number(item['size']), 'zip': None}
        else:
            require(item['width'] > 0 and item['height'] > 0 and item['seconds'] <= 300)
            expected = {'mp4': number(item['bytes']), 'original': number(item['size']),
                        'poster': None, 'thumb': None, 'plan': None}
    except (ValueError, KeyError, TypeError, RecursionError):
        return 'manifest'
    if expected.keys() - sizes.keys():
        return 'missing'
    if any(not sizes[k] or (n and sizes[k] != n) for k, n in expected.items()):
        return 'size'
    return ''


def summarize(refs, database, files, manifests, problems):
    rows, categories = [], {}
    counted = set()

    def add(category, name, info):
        require(name not in counted)
        counted.add(name)
        bucket = categories.setdefault(category, {'bytes': 0, 'count': 0})
        bucket['count'] += 1
        bucket['bytes'] += info[2]

    for name, info in database.items():
        add(DATABASE[name], name, info)

    def record(key, owner, parts, reason='', pending=False):
        require(len(rows) < 12000)
        flags = refs.flags[key]
        stamp = max((files[n][4] for n in parts.values()), default=0) // 1000000
        size = sum(files[n][2] for n in parts.values())
        if key in refs.bad:
            reason = reason or 'mismatch'
        if owner not in refs.users:
            owner = 0
            reason = reason or 'owner'
        if reason == 'pending' and (problems['references'] or problems['unsafe']):
            state, reason = 'unknown', 'partial'
        elif pending and reason == 'pending':
            state = 'pending'
            if stamp < (time.time() - 7*86400)*1000:
                reason = 'stale'
        elif reason:
            state = 'unknown'
        elif flags & LIVE:
            state = 'live'
        elif flags & DRAFT:
            state = 'draft'
        elif problems['references'] or problems['unsafe']:
            state, reason = 'unknown', 'partial'
        elif flags & HISTORY:
            state = 'history'
        else:
            state = 'unused'
        # Only image record numbers and opaque fingerprints leave this process.
        label = str(key[1]) if key[0] == 'photo' else hashlib.sha256(repr(key).encode()).hexdigest()[:12]
        rows.append(dict(kind=key[0], owner=owner, label=label, bytes=size, updated=stamp,
                         original=files[parts['original']][2] if 'original' in parts and not pending else 0,
                         state=state, reason=reason, flags=flags, works=len(refs.works[key])))

    names = Counter(name for _, name, _ in refs.photos.values())
    for key in refs.flags.keys() - refs.photos.keys():
        if key[0] == 'photo':
            record(key, 0, {}, 'unregistered')
    for key, (owner, name, expected) in refs.photos.items():
        path = 'media/' + str(name)
        if not isinstance(name, str) or not name or '/' in name or '\\' in name or names[name] != 1:
            record(key, owner, {}, 'mismatch')
        elif path not in files:
            record(key, owner, {}, 'missing')
        else:
            add('photo', path, files[path])
            ok = files[path][2] > 0 and files[path][2] == expected and name.endswith('.webp')
            record(key, owner, {'photo': path}, '' if ok else 'size')

    groups = defaultdict(dict)
    for name, info in files.items():
        if name in counted:
            continue
        match = SOUND.fullmatch(name) or VIDEO.fullmatch(name) or ORIGINAL.fullmatch(name)
        if match:
            owner, key, suffix = match.groups()
            groups[name.split('/')[0], int(owner), key][suffix] = name
        elif name.startswith('media/') and name.endswith('.webp'):
            add('photo', name, info)
            record(('other', name), 0, {'file': name}, 'orphan')
        else:
            temp = name.endswith(('.tmp', '.part', '.pending'))
            add('temporary' if temp else 'other', name, info)
            record(('other', name), 0, {'file': name}, 'pending' if temp else 'unknown', temp)
    for key in refs.flags:
        if key[0] != 'photo' and key not in groups:
            record(key, key[1], {}, 'missing')
    for key, parts in groups.items():
        owner = key[1]
        if 'json' in parts:
            # A finished video retains its plan. Only a separate pending commit
            # is temporary; never count the whole video as an upload fragment.
            if 'pending' in parts:
                name = parts.pop('pending')
                add('temporary', name, files[name])
                record(('other', name), owner, {'file': name}, 'pending', True)
            sizes = {k: files[n][2] for k, n in parts.items()}
            reason = check_manifest(key, manifests.get(parts['json'], b''), sizes)
            for suffix, name in parts.items():
                add(PARTS[suffix], name, files[name])
            record(key, owner, parts, reason)
        else:
            for name in parts.values():
                add('temporary', name, files[name])
            reason = 'missing' if refs.flags[key] else 'pending'
            record(key, owner, parts, reason, True)
    require(len(counted) == len(database) + len(files))
    return dict(rows=rows, categories=categories, problems=dict(problems))


def verify_database(root, database):
    # SQLite's VFS canonicalizes names. Check both the anchored directory entries
    # and the actual open inodes (including WAL), not just the original pathname.
    opened = set()
    for fd in os.listdir('/proc/self/fd'):
        try:
            info = os.fstat(int(fd))
        except OSError:
            continue  # os.listdir's own directory descriptor
        if stat.S_ISREG(info.st_mode):
            opened.add(identity(info)[:2])
    for name, expected in database.items():
        info = os.stat(name, dir_fd=root, follow_symlinks=False)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and identity(info)[:2] == expected[:2])
        require(expected[:2] in opened)


def scan(path):
    require(path == os.path.realpath(path, strict=True))
    with directory(None, path) as root:
        database, files, dirs, manifests, problems = inventory(root)
        # A live WAL reader needs both sidecars. Do not let SQLite initialize
        # missing ones. No immutable=1: that would silently ignore recent saves.
        require(DB+'-wal' in database and DB+'-shm' in database)
        uri = f'file:/proc/self/fd/{root}/{DB}?mode=ro'
        with closing(sqlite3.connect(uri, uri=True, timeout=0.15)) as db:
            db.execute('PRAGMA trusted_schema=OFF')
            db.execute('PRAGMA query_only=ON')
            db.execute('PRAGMA cache_size=-1024')
            db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 4*1024*1024)
            version = db.execute('PRAGMA data_version').fetchone()
            verify_database(root, database)
            refs = References(db, problems)
            result = summarize(refs, database, files, manifests, problems)
            check = inventory(root)
            require(check[1:4] == (files, dirs, manifests))
            require(database.keys() == check[0].keys())
            for name in database:
                # WAL and main files can change at checkpoints, SHM on reads.
                require(database[name][:3] == check[0][name][:3])
            verify_database(root, database)
            require(os.path.realpath(path, strict=True) == path and identity(os.stat(path)) == dirs[''])
            require(version == db.execute('PRAGMA data_version').fetchone())
            return result


if __name__ == '__main__':
    resource.setrlimit(resource.RLIMIT_AS, (128*1024**2,)*2)
    resource.setrlimit(resource.RLIMIT_CPU, (12,)*2)
    try:
        print(json.dumps(scan(sys.argv[1]), separators=(',', ':')))
    except Exception:
        sys.exit(2)  # No exception text, filenames, keys or document data in logs.
