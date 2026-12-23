"""No sockets: exercise the real HTTPS request builder against an in-memory S3 peer."""
import contextlib
import hashlib
import hmac
import io
import json
import os
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch
from urllib.parse import parse_qs
import xml.etree.ElementTree as ET

import build_restore_kit
import continuity as c
import online_backup as online
from production_checks import mount_table, templates, UNITS
import production_backup as prod
import r2_download
import r2_s3 as s3
import r2_sync
import r2_transfer as transfer
import recovery as r


def fails(reason, fn):
    try:
        fn()
    except s3.Failure as exc:
        assert str(exc) == reason
    else:
        raise AssertionError('unsafe operation succeeded')


class Reply(io.BytesIO):
    def __init__(self, status, data=b'', tag=None):
        super().__init__(data)
        self.status = status
        self.headers = {'etag': tag, 'content-length': str(len(data))}

    def getheader(self, name):
        return self.headers.get(name.lower())


class Peer:
    def __init__(self):
        self.account, self.access, self.secret = (secrets.token_hex(n) for n in (16, 16, 32))
        self.bucket, self.parts, self.calls = {}, {}, []
        self.fail_part = True
        self.error = None
        self.race = False

    def connect(self, host, **kwargs):
        assert host == self.account+'.r2.cloudflarestorage.com' and kwargs['context'].check_hostname
        self.host = host
        return self

    def close(self):
        pass

    def getresponse(self):
        return self.reply

    def request(self, method, target, body, headers):
        path, _, query = target.partition('?')
        name = path.removeprefix('/'+s3.BUCKET).lstrip('/')
        assert path.startswith('/'+s3.BUCKET) and headers['host'] == self.host
        assert method in ('HEAD', 'GET', 'PUT', 'POST')
        assert headers['x-amz-content-sha256'] == hashlib.sha256(body or b'').hexdigest()
        auth = headers['authorization']
        signed = auth.split('SignedHeaders=')[1].split(',')[0]
        date = headers['x-amz-date']
        scope = date[:8]+'/auto/s3/aws4_request'
        key = b'AWS4'+self.secret.encode()
        for component in scope.split('/'):
            key = hmac.new(key, component.encode(), hashlib.sha256).digest()
        lines = [method, path, query, *(f'{k}:{headers[k]}' for k in signed.split(';')),
                 '', signed, headers['x-amz-content-sha256']]
        sha = hashlib.sha256('\n'.join(lines).encode()).hexdigest()
        signature = hmac.digest(key, f'AWS4-HMAC-SHA256\n{date}\n{scope}\n{sha}'.encode(), 'sha256').hex()
        assert auth == f'AWS4-HMAC-SHA256 Credential={self.access}/{scope}, SignedHeaders={signed}, Signature={signature}'
        params = {k: v[0] for k, v in parse_qs(query, keep_blank_values=True).items()}
        self.calls.append((method, name, params.get('partNumber')))
        if self.error:
            self.reply = Reply(self.error, b'PRIVATE ERROR BODY')
        elif not name:
            assert params['list-type'] == '2' and method == 'GET'
            matches = sorted(k for k in self.bucket if k.startswith(params['prefix']))
            start = int(params.get('continuation-token', '0').split('+')[0])
            page = ET.Element('ListBucketResult', xmlns='http://s3.amazonaws.com/doc/2006-03-01/')
            more = start+5 < len(matches)
            ET.SubElement(page, 'IsTruncated').text = str(more).lower()
            if more:
                ET.SubElement(page, 'NextContinuationToken').text = str(start+5)+'+/='
            for k in matches[start:start+5]:
                row = ET.SubElement(page, 'Contents')
                ET.SubElement(row, 'Key').text = k
                ET.SubElement(row, 'Size').text = str(len(self.bucket[k]))
            self.reply = Reply(200, ET.tostring(page))
        elif method in ('HEAD', 'GET'):
            self.reply = Reply(200, self.bucket[name]) if name in self.bucket else Reply(404)
        elif 'uploads' in params:
            self.reply = Reply(200, b'<InitiateMultipartUploadResult><UploadId>A+/=</UploadId></InitiateMultipartUploadResult>')
        elif 'partNumber' in params:
            assert 'uploadId=A%2B%2F%3D' in query
            part = int(params['partNumber'])
            if self.fail_part and part == 2:
                self.reply = Reply(503)
            else:
                self.parts[part] = body
                self.reply = Reply(200, tag=f'"tag-{part}"')
        else:
            assert headers['if-none-match'] == '*' and 'if-none-match' in signed
            assert name not in self.bucket
            if method == 'POST':
                parts = ET.fromstring(body).findall('Part')
                assert [p.findtext('ETag') for p in parts] == [f'"tag-{n}"' for n in sorted(self.parts)]
                self.bucket[name] = b''.join(self.parts[n] for n in sorted(self.parts))
                self.reply = Reply(200, b'<CompleteMultipartUploadResult/>')
            else:
                self.bucket[name] = body
                self.reply = Reply(409 if self.race else 200)
                self.race = False


def exercise_r2(lab, seed):
    templates(lab)
    proc = subprocess.run([sys.executable, '-I', '-B', 'scripts/r2_sync.py', '--bound'], capture_output=True)
    assert proc.returncode == 1 and not proc.stderr and json.loads(proc.stdout)['reason'] == 'disabled'
    stream = io.StringIO()
    with patch.object(r2_sync, 'run', side_effect=OSError('SENSITIVE REQUEST DATA')), contextlib.redirect_stdout(stream):
        assert r2_sync.main() == 1
    assert json.loads(stream.getvalue()) == {'state': 'error', 'reason': 'io'}
    fails('disabled', lambda: r2_sync.config((UNITS/'r2-approval.json.example').read_bytes()))
    source, archive, state = lab/'source', lab/'archive', lab/'queue.sqlite'
    peer = Peer()
    key = secrets.token_bytes(32)
    now = time.time_ns()
    large = secrets.token_bytes(5*r.CHUNK+257)
    with contextlib.closing(sqlite3.connect(source/r.DB)) as writer:
        writer.execute('PRAGMA journal_mode=WAL')
        seed(source, writer)
        (source/'media/large.webp').write_bytes(large)
        with patch('time.time_ns', return_value=now-7*c.HOUR):
            first = online.run('tick', key, lab=lab.name, release='a'*40)
        writer.execute("UPDATE posts SET title='R2-PRIVATE' WHERE id=1")
        writer.commit()
        with patch('time.time_ns', return_value=now-c.HOUR):
            latest = online.run('tick', key, lab=lab.name, release='a'*40)
    (archive/'points'/('pending-'+str(now))).mkdir()
    cfg = dict(enabled=True, mode='sync', account_id=peer.account, first=first['stamp'],
               first_sha256=first['sha256'], max_bytes=100*r.CHUNK)
    for change in ({'mode': 'delete'}, {'endpoint': 'example.invalid'}, {'max_bytes': 0}, {'account_id': '../bad'}):
        fails('configuration', lambda: r2_sync.config(json.dumps(cfg | change)))

    # Check the real service dispatch with synthetic root/UID/mount facts. No credential on plan.
    isolated = lab/'queue'
    isolated.mkdir()
    (archive/'.online-v1').touch()
    with (patch.object(r2_sync, 'BASE', lab), patch.object(r2_sync, 'STATE', isolated),
          patch.object(prod, 'BASE', lab), patch.object(prod, 'root_tree'),
          patch.object(prod, 'read_fixed', return_value=json.dumps(cfg | {'mode': 'plan'})),
          patch.object(r2_sync, 'client_for', side_effect=AssertionError('no credentials for plan')),
          patch.object(prod, 'protect_process'), patch.object(prod, 'check_host_access'),
          patch.object(prod, 'os') as identity, patch.object(r2_sync, 'os') as mount_os,
          patch('pwd.getpwuid', return_value=type('User', (), {'pw_name': 'shanwai', 'pw_gid': 999}))):
        identity.getuid.return_value = identity.geteuid.return_value = identity.getegid.return_value = 999
        identity.getgroups.return_value = []
        mount_os.statvfs.return_value.f_flag = os.ST_RDONLY
        mount_os.ST_RDONLY = os.ST_RDONLY
        table = '\n'.join(mount_table('r2'))
        with patch.object(r2_sync, 'open', return_value=io.StringIO(table), create=True):
            assert r2_sync.run()['pending'] == 2 and not any(isolated.iterdir())
        identity.getuid.return_value = 0
        with contextlib.redirect_stdout(io.StringIO()) as out:
            assert r2_sync.main() == 1 and json.loads(out.getvalue())['reason'] == 'binding'

    def run(**changes):
        config = r2_sync.config(json.dumps(cfg | changes))
        with contextlib.closing(transfer.open_state(state, readonly=config['mode'] == 'plan')) as db:
            return transfer.sync(archive, db, config, client)

    client = s3.R2(peer.account, peer.access, peer.secret, writable=True)
    reader = s3.R2(peer.account, peer.access, peer.secret)
    with (patch('http.client.HTTPSConnection', side_effect=peer.connect), patch('time.sleep'),
          patch('socket.getaddrinfo', side_effect=AssertionError('network forbidden')),
          patch.object(transfer, 'PART', 5*r.CHUNK)):
        plan = run(mode='plan')
        assert plan['pending'] == 2 and plan['projected_bytes'] > len(large) and not state.exists()
        fails('budget', lambda: run(max_bytes=1024))
        fails('anchor', lambda: run(first_sha256='1'*64))
        fails('permission', lambda: reader.request('PUT', ''))
        fails('permission', lambda: client.request('PUT', ''))
        fails('permission', lambda: client.request('POST', '', params={'uploadId': 'fake'}))
        assert not peer.calls
        print('PASS disabled entry, pinned first full, read-only projection, budget and fixed endpoint')
        peer.error = 403
        with contextlib.closing(transfer.open_state(state)) as db:
            fails('permission', lambda: r2_sync.scheduled(archive, db, cfg, client))
        calls = len(peer.calls)
        with contextlib.closing(transfer.open_state(state)) as db:
            held = r2_sync.scheduled(archive, db, cfg, client)
            assert held['state'] == 'backoff' and held['last_failure'] == 'permission'
            assert 0 < held['retry_after_seconds'] <= 1800 and len(peer.calls) == calls
            with patch('time.time_ns', return_value=now+c.HOUR):
                fails('permission', lambda: r2_sync.scheduled(archive, db, cfg, client))
            with patch('time.time_ns', return_value=now+c.HOUR+1):
                assert r2_sync.scheduled(archive, db, cfg, client)['retry_after_seconds'] == 3600
        print('PASS redacted errors, durable failure state, timed backoff and restart')
        peer.error = 302
        fails('remote', run)
        peer.error = None
        peer.race = True
        fails('network', run)
        assert not any(k.endswith('/index') for k in peer.bucket) and client.retries == 2
        assert sum(row[2] == '2' for row in peer.calls) == 3
        peer.fail_part = False
        result = run()
        assert result['pending'] == 1 and result['verified_stamp'] == first['stamp']
        assert sum(row[2] == '1' for row in peer.calls) == 1
        assert len([k for k in peer.bucket if k.endswith('/index')]) == 1
        print('PASS signed requests, no redirect, bounded retry, conditional conflict, restart and multipart resume')
        obj = max(peer.bucket, key=lambda k: len(peer.bucket[k]))
        original = peer.bucket[obj]
        peer.bucket[obj] = original[:-1]+bytes([original[-1] ^ 1])
        fails('remote mismatch', run)
        assert not any(latest['stamp'] in k and k.endswith('index') for k in peer.bucket)
        assert peer.bucket[obj] != original  # no overwrite on mismatch
        peer.bucket[obj] = original
        result = run()
        assert result['pending'] == 0 and result['verified_stamp'] == latest['stamp']
        assert sum(latest['stamp'] in k for k in peer.bucket) == 2
        assert result['verified_bytes'] == plan['projected_bytes'] == sum(map(len, peer.bucket.values()))
        assert all(v.startswith(c.MAGIC) and key not in v and b'R2-PRIVATE' not in v for v in peer.bucket.values())
        assert all('pending' not in k and 'transport' not in k and '.key' not in k for k in peer.bucket)
        requests = len(peer.calls)
        with contextlib.closing(transfer.open_state(state)) as db, patch('time.time_ns', return_value=now+3*c.HOUR):
            assert not r2_sync.scheduled(archive, db, cfg, client)['pending']
            assert db.execute('SELECT failures FROM attempts').fetchone() == (0,)
        assert run()['uploaded'] == 0 and len(peer.calls) == requests
        assert run(mode='audit')['verified_objects'] == latest['reused']+2
        assert run(mode='plan')['projected_bytes'] == result['verified_bytes']
        print('PASS incremental reuse, ciphertext-only remote, dependency corruption blocks publication, audit and idle')
        work = lab/'download'
        work.mkdir()
        assert len(r2_download.catalog(reader)) == 2
        result = r2_download.download(reader, work, latest['stamp'], cfg['max_bytes'])
        assert result['bytes'] == plan['projected_bytes']
        fails('destination', lambda: r2_download.download(reader, work, latest['stamp'], cfg['max_bytes']))
        peer.bucket['v1/../../victim'] = b'X'*120
        fails('unexpected object', lambda: r2_download.catalog(reader))
        assert not (lab/'victim').exists()

    kit = build_restore_kit.build()
    shutil.copyfile(kit/'restore.py', work/'restore.py')
    with tempfile.NamedTemporaryFile(dir=work, suffix='.key') as secret:
        secret.write(key)
        secret.flush()
        proc = subprocess.run([sys.executable, '-I', '-B', 'restore.py', '--key', secret.name.split('/')[-1],
                               '--sha256', latest['sha256']], cwd=work, capture_output=True, timeout=30)
        assert proc.returncode == 0 and not proc.stderr, proc.stderr[:200]
    data = work/'restored/data'
    assert not (data/'.auth-epoch').exists() and (data/'media/large.webp').read_bytes() == large
    with r.connect(data, frozen=True) as db:
        assert db.execute('SELECT title FROM posts').fetchone() == ('R2-PRIVATE',)
        assert db.execute('SELECT count(*) FROM post_likes').fetchone() == (1,)
    print('PASS paginated download, object path denial, standalone offline recovery from simulated R2 only')
