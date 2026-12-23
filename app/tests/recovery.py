"""Run from app/ with Node 24 on PATH. Never use a configured data directory."""
import argparse
import contextlib
import hashlib
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import secrets
import socket
import time
import sqlite3
import subprocess
import sys
import tempfile
from unittest.mock import patch
import zipfile

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP/'scripts'))
import recovery as tool
from site_schema import identify, MIGRATIONS

os.umask(0o077)
ENV = {k: os.environ[k] for k in ('PATH', 'HOME')}
ENV.update(PAYLOAD_SECRET=secrets.token_hex(36), NEXT_TELEMETRY_DISABLED='1', PAYLOAD_TELEMETRY_DISABLED='true',
           NODE_OPTIONS='--max-old-space-size=415', UV_THREADPOOL_SIZE='2', RAYON_NUM_THREADS='1')
PASSWORD = secrets.token_hex(12)
AUDIO, VIDEO = 'a'*32, 'b'*64
ROUTES = {'posts': 'p', 'albums': 'albums', 'music': 'music', 'videos': 'videos',
          'places': 'map/places', 'trips': 'map/trips', 'moments': 'timeline'}


def workspace():
    tool.RUNS.mkdir(exist_ok=True)
    tool.directory(tool.RUNS)
    lab = Path(tempfile.mkdtemp(prefix='recovery-', dir=tool.RUNS))
    (lab/'source').mkdir()
    return lab


def denied(fn):
    try:
        fn()
    except (ValueError, OSError, sqlite3.Error):
        return
    raise AssertionError('unsafe operation succeeded')


def seed(root, db):
    from PIL import Image
    (root/'media').mkdir()
    image = root/'media/demo.webp'
    Image.new('RGB', (12, 8), '#446655').save(image)
    db.execute("INSERT INTO media(id,owner_id,filename,filesize,mime_type) VALUES(1,1,'demo.webp',?,'image/webp')", (image.stat().st_size,))
    for kind, key in [('audio', AUDIO), ('video', VIDEO)]:
        folder = root/kind/'1'
        folder.mkdir(parents=True)
        record = dict(key=key, size=8, seconds=2)
        if kind == 'audio':
            record.update(format='mp3', label='test')
            (folder/(key+'.audio')).write_bytes(b'audio123')
            with zipfile.ZipFile(folder/(key+'.zip'), 'x') as archive:
                archive.writestr('tags.json', '{}')
        else:
            record.update(bytes=8, width=12, height=8, codec='h264', audio=False)
            (folder/'originals').mkdir()
            (folder/'originals'/(key+'.original')).write_bytes(b'original')
            (folder/(key+'.mp4')).write_bytes(b'video123')
            (folder/(key+'.plan')).write_text(hashlib.sha256(b'original').hexdigest())
            for suffix in ('.poster', '.thumb'):
                (folder/(key+suffix)).write_bytes(image.read_bytes())
            (folder/('c'*64+'.plan')).write_bytes(b'unfinished')
            (folder/'originals'/('c'*64+'.original')).write_bytes(b'part')
        (folder/(key+'.json')).write_text(json.dumps(record))
    salt = secrets.token_hex(16)
    verifier = hashlib.scrypt(PASSWORD.encode(), salt=salt.encode(), n=32768, r=8, p=3, dklen=32, maxmem=48*1024**2)
    for table in ROUTES:
        db.execute(f'''INSERT INTO {table}(id,owner_id,title,_status,visibility,reading_digest,updated_at)
            VALUES(1,1,'TEST-RESTRICTED','published','password',?,'2020-01-01T00:00:00.000Z')''', (salt+':'+verifier.hex(),))
    body = {'root': {'type': 'root', 'version': 1, 'children': [
        {'type': 'upload', 'relationTo': 'media', 'value': 1, 'version': 1}]}}
    db.execute("UPDATE posts SET cover_id=1,category='life',body=?", (json.dumps(body),))
    db.execute('UPDATE music SET source_key=?', (AUDIO,))
    db.execute('UPDATE videos SET source_key=?', (VIDEO,))
    db.execute('UPDATE trips SET stops=?', ('[{"place":1}]',))
    db.execute("UPDATE moments SET date_key='2020'")
    for table in ('albums', 'moments'):
        db.execute(f'UPDATE {table} SET photos=?', ('[{"id":1}]',))
    db.execute("INSERT INTO _posts_v(parent_id,version_owner_id,version_title,version_cover_id) VALUES(1,1,'HISTORY',1)")
    db.execute("INSERT INTO post_likes VALUES(1,1,'private','test',2000000000)")
    db.commit()


def initialized():
    lab = workspace()
    root = lab/'source'
    env = dict(ENV, SITE_DATA_DIR=str(root), NODE_ENV='development', ADMIN_PASSWORD=secrets.token_hex(24),
               ADMIN_EMAIL='owner@example.test', ADMIN_NAME='Fixture')
    subprocess.run(['node','--import','tsx','scripts/init.ts'], cwd=APP, env=env, check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=45)
    return lab


def fresh(multiframe=False):
    lab = initialized()
    root = lab/'source'
    with contextlib.closing(sqlite3.connect(root/tool.DB)) as db:
        assert db.execute('PRAGMA journal_mode=WAL').fetchone()[0] == 'wal'
        db.execute('PRAGMA wal_autocheckpoint=0')
        seed(root, db)
        if multiframe:
            partial = root/'video/1/originals'/('c'*64+'.original')
            partial.write_bytes(b'x' * (2*tool.CHUNK) + b'partial')
        assert (root/(tool.DB+'-wal')).stat().st_size > 0
        with tool.connect(root, frozen=True) as main_only:
            assert main_only.execute('SELECT count(*) FROM posts').fetchone() == (0,)
        assert tool.run('inspect', lab.name)['schema'] == 'v6.5'
        db.execute("INSERT INTO posts(title) VALUES('NOT COMMITTED')")
        answer = tool.run('backup', lab.name)
        db.rollback()
    assert (root/'.auth-epoch').is_file() and not (lab/'backup/data/.auth-epoch').exists()
    sha = answer['manifest_sha256']
    assert tool.run('verify', lab.name, sha)['schema'] == 'v6.5'
    denied(lambda: tool.run('backup', lab.name))
    denied(lambda: tool.run('restore', lab.name, '0'*64))
    tool.run('restore', lab.name, sha)
    denied(lambda: tool.run('restore', lab.name, sha))
    restored = lab/'restored/data'
    with tool.connect(restored, frozen=True) as db:
        assert db.execute('SELECT count(*) FROM posts').fetchone() == (1,)
        assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        assert db.execute('SELECT version_title FROM _posts_v').fetchone() == ('HISTORY',)
        assert db.execute('SELECT source_key FROM music').fetchone() == (AUDIO,)
        assert db.execute('SELECT source_key FROM videos').fetchone() == (VIDEO,)
    for item in tool.inventory(root, source=True):
        if item != tool.DB:
            assert (restored/item).read_bytes() == (root/item).read_bytes()
    denied(lambda: tool.run('upgrade', lab.name, sha))
    assert not (lab/'upgraded/data').exists()
    tool.run('verify', lab.name, sha)
    print('PASS committed WAL, 7 resources, likes, history, originals, metadata, fragments, no overwrite', flush=True)
    return lab, sha


def restored_http(lab, revoked=None, post_title=b'TEST-RESTRICTED'):
    # Real production build, synthetic bytes. Do not use a shared origin or a configured secret.
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    origin = f'http://127.0.0.1:{port}'
    data = lab/'restored/data'
    env = dict(ENV, NODE_ENV='production', SITE_DATA_DIR=str(data))
    server = subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',str(port)],
                              cwd=APP, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def request(path, status, cookie=None, password=None):
        headers = {'Origin': origin, 'Content-Type': 'application/json'}
        if cookie:
            headers['Cookie'] = cookie
        body = json.dumps(dict(action='password', password=password)) if password else None
        with contextlib.closing(HTTPConnection('127.0.0.1', port, timeout=15)) as http:
            http.request('POST' if body else 'GET', path, body, headers)
            response = http.getresponse()
            result = response.read()
            assert response.status == status, (path, response.status)
            return response, result

    try:
        for _ in range(100):
            assert server.poll() is None, 'test server exited'
            try:
                request('/timeline/data', 200)
                break
            except ConnectionRefusedError:
                time.sleep(.15)
        else:
            raise AssertionError('server readiness timeout')
        cookies = {}
        for route in ROUTES.values():
            path = f'/{route}/1'
            title = post_title if route == 'p' else b'TEST-RESTRICTED'
            assert title not in request(path, 200)[1], route
            if revoked:
                assert title not in request(path, 200, revoked[route])[1], route
            request(path+'/unlock', 403, password=PASSWORD+'x')
            response, _ = request(path+'/unlock', 200, password=PASSWORD)
            cookies[route] = response.getheader('set-cookie').split(';')[0]
            assert title in request(path, 200, cookies[route])[1], route
        assert len(set(cookies.values())) == 7
        version = '?v=2020-01-01T00%3A00%3A00.000Z'
        image = (data/'media/demo.webp').read_bytes()
        for route, suffix, expected in [('p','cover',image), ('albums','photos/cover',image),
                                        ('timeline','photos/cover',image), ('music','stream'+version,b'audio123'),
                                        ('videos','stream'+version,b'video123')]:
            path = f'/{route}/1/{suffix}'
            request(path, 404)
            request(path, 404, cookies['map/places'])
            if revoked:
                request(path, 404, revoked[route])
            response, result = request(path, 200, cookies[route])
            assert result == expected and 'no-store' in response.getheader('cache-control')
        print('PASS restored HTTP: seven password gates, five protected media responses')
        return cookies
    finally:
        if server.poll() is None:
            server.terminate()
            server.wait(timeout=15)


def negative(lab, sha):
    denied(lambda: tool.run('inspect', '../data'))
    src = lab/'source'
    copy = lab/'backup/data'
    original = copy/'video/1/originals'/(VIDEO+'.original')
    original.write_bytes(b'tampered')  # same length, disposable fixture only
    denied(lambda: tool.run('verify', lab.name, sha))
    assert (src/'video/1/originals'/(VIDEO+'.original')).read_bytes() == b'original'
    with contextlib.closing(sqlite3.connect(src/tool.DB)) as db:
        db.execute('CREATE INDEX unexpected ON posts(title)')
        denied(lambda: tool.run('inspect', lab.name))
    media = copy/'media/demo.webp'
    media.rename(media.with_name('missing.webp'))
    items = tool.inventory(copy)
    denied(lambda: tool.validate(copy, items))
    (src/'media/link.webp').symlink_to('demo.webp')
    denied(lambda: tool.inventory(src, source=True))
    print('PASS bad digest, damaged original, schema drift, missing image, symlink and path escape')


def legacy(fixture_name):
    # Optional local, isolated schema fixture. Never select any historical content.
    assert fixture_name.startswith('session-') and fixture_name[8:].isalnum()
    old = tool.RUNS/fixture_name
    tool.directory(old)
    tool.regular(old/tool.DB)
    lab = workspace()
    with tool.connect(old) as fixture, contextlib.closing(sqlite3.connect(lab/'source'/tool.DB)) as db:
        assert identify(fixture) == 'v5.3'
        for ddl, in fixture.execute("SELECT sql FROM sqlite_schema WHERE type IN ('table','index') AND name NOT GLOB 'sqlite_*' AND sql IS NOT NULL ORDER BY type DESC"):
            db.execute(ddl)
        db.execute("INSERT INTO users(id,name,email) VALUES(1,'A','a@example.test')")
        db.execute("INSERT INTO posts(id,title,owner_id,visibility) VALUES(1,'fixture',1,'private')")
        db.execute("INSERT INTO post_likes VALUES(1,1,'private','test',2000000000)")
        db.commit()
    original = tool.digest(lab/'source'/tool.DB)
    sha = tool.run('backup', lab.name)['manifest_sha256']
    assert tool.run('upgrade', lab.name, sha)['schema'] == 'v6.5'
    with tool.connect(lab/'upgraded/data', frozen=True) as db:
        assert db.execute('SELECT visibility FROM posts').fetchone() == ('private',)
        assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
        assert db.execute('SELECT count(*) FROM moments').fetchone() == (0,)
    assert tool.run('restore', lab.name, sha)['schema'] == 'v5.3'
    with tool.connect(lab/'restored/data', frozen=True) as db:
        assert db.execute('SELECT title,visibility FROM posts').fetchall() == [('fixture','private')]
        assert db.execute('SELECT post_id,owner,scope FROM post_likes').fetchall() == [(1,1,'private')]
    assert tool.digest(lab/'source'/tool.DB) == original
    print('PASS v5.3 → v5.4 → v6.1–v6.5 and independent v5.3 rollback')

    # Commit from a separate connection after the snapshot but before media finish.
    other = workspace()
    target = other/'source'/tool.DB
    with tool.connect(lab/'source') as source, contextlib.closing(sqlite3.connect(target)) as out:
        source.backup(out)
    copy_files = tool.copy_files
    def concurrent_write(*args):
        with contextlib.closing(sqlite3.connect(target)) as writer:
            writer.execute("UPDATE posts SET title='changed'")
            writer.commit()
        return copy_files(*args)
    with patch.object(tool, 'copy_files', concurrent_write):
        denied(lambda: tool.run('backup', other.name))
    assert (other/'backup/.incomplete'/tool.DB).exists()
    assert not (other/'backup/data').exists()
    print('PASS concurrent commit prevented snapshot publication')

    failed = workspace()
    with tool.connect(lab/'source') as source, contextlib.closing(sqlite3.connect(failed/'source'/tool.DB)) as out:
        source.backup(out)
    checksum = tool.run('backup', failed.name)['manifest_sha256']
    # Let v5.4 commit, then deliberately break v6.1 in the private rehearsal only.
    (failed/'v5.4.sql').write_bytes((MIGRATIONS/'v5.4.sql').read_bytes())
    (failed/'v6.1.sql').write_text('BEGIN IMMEDIATE; INSERT INTO missing_table VALUES (1);')
    with patch('site_schema.MIGRATIONS', failed):
        denied(lambda: tool.run('upgrade', failed.name, checksum))
    assert not (failed/'upgraded/data').exists()
    with tool.connect(failed/'upgraded/.incomplete', frozen=True) as partial:
        assert identify(partial) == 'v5.4'
    assert tool.run('restore', failed.name, checksum)['schema'] == 'v5.3'
    print('PASS midway migration failure quarantined, original backup restorable')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Tests require assertions')
    parser = argparse.ArgumentParser()
    parser.add_argument('--legacy', metavar='V53_SESSION')
    parser.add_argument('--http', action='store_true')
    parser.add_argument('--vault', action='store_true', help='also restore from an encrypted archive')
    parser.add_argument('--continuity', action='store_true', help='run the repeating backup lab instead')
    parser.add_argument('--online', action='store_true', help='exercise the live WAL backup adapter in a private lab')
    parser.add_argument('--production', action='store_true', help='simulate the authorized entry with fake mounts only')
    parser.add_argument('--kit', action='store_true', help='cold-start the standalone offline recovery tool')
    parser.add_argument('--r2', action='store_true', help='exercise signed R2 transfers against an in-memory endpoint')
    args = parser.parse_args()
    if args.r2:
        if any(value for name, value in vars(args).items() if name != 'r2'):
            parser.error('--r2 is an isolated transfer test')
        from r2_checks import exercise_r2
        exercise_r2(initialized(), seed)
        sys.exit(0)
    if args.kit:
        if args.production or args.vault or args.legacy or args.http or args.continuity or args.online:
            parser.error('--kit is an isolated recovery test')
        from restore_kit_checks import exercise_kit
        exercise_kit(initialized(), seed)
        sys.exit(0)
    if args.production:
        if args.vault or args.legacy or args.http or args.continuity or args.online:
            parser.error('--production is an isolated boundary test')
        from production_checks import exercise_production
        exercise_production(initialized(), seed)
        sys.exit(0)
    if args.online:
        if args.vault or args.legacy or args.http or args.continuity:
            parser.error('--online is an isolated adapter test')
        from online_checks import exercise_online
        exercise_online(initialized(), seed)
        sys.exit(0)
    if args.continuity:
        if args.vault or args.legacy:
            parser.error('--continuity runs separately from --vault and --legacy')
        from continuity_checks import exercise_points
        recovered = exercise_points(initialized(), seed)
        if args.http:
            restored_http(recovered, post_title=b'UPDATED-RESTRICTED')
        sys.exit(0)
    lab, sha = fresh(multiframe=args.vault)
    restored_lab = lab
    if args.vault:
        from vault_checks import exercise
        restored_lab = exercise(lab, sha)
    if args.http:
        previous = restored_http(lab) if args.vault else None
        restored_http(restored_lab, previous)
        if previous:
            print('PASS same backup and same master secret: previous recovery grants rejected')
    negative(lab, sha)
    if args.legacy:
        legacy(args.legacy)
