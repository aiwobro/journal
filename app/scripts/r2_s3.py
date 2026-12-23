"""Small, fixed-endpoint R2 S3 transport. No redirects, proxy discovery, delete or admin API."""
from datetime import datetime, timezone
import hashlib
import hmac
import http.client
import re
import ssl
import time
from urllib.parse import quote, urlencode
import xml.etree.ElementTree as ET

BUCKET = 'shanwai-private-backups'
PART = 16 * 1024**2
CHUNK = 1024**2


class Failure(Exception):
    """Only static error categories, never server responses or request parameters."""


def check(ok, category='protocol'):
    if not ok:
        raise Failure(category)


def sign(host, path, query, method, headers, access, secret, now):
    # AWS Signature v4: path components are exclusively unreserved ASCII and '/'.
    date = now[:8]
    scope = date+'/auto/s3/aws4_request'
    headers.update({'host': host, 'x-amz-date': now})
    names = ';'.join(sorted(headers))
    canonical = ''.join(k+':'+headers[k]+'\n' for k in sorted(headers))
    request = '\n'.join([method, path, query, canonical, names, headers['x-amz-content-sha256']])
    message = '\n'.join(['AWS4-HMAC-SHA256', now, scope, hashlib.sha256(request.encode()).hexdigest()])
    key = ('AWS4'+secret).encode()
    for component in (date, 'auto', 's3', 'aws4_request'):
        key = hmac.digest(key, component.encode(), 'sha256')
    signature = hmac.new(key, message.encode(), 'sha256').hexdigest()
    headers['authorization'] = (f'AWS4-HMAC-SHA256 Credential={access}/{scope}, '
                                f'SignedHeaders={names}, Signature={signature}')


def xml(raw):
    check(b'<!' not in raw)
    root = ET.fromstring(raw)
    for node in root.iter():
        node.tag = node.tag.split('}')[-1]
    check(root.tag != 'Error', 'remote')
    return root


class R2:
    def __init__(self, account, access, secret, *, writable=False):
        check(all(type(value) is str and re.fullmatch(pattern, value) for value, pattern in (
            (account, '[a-f0-9]{32}'), (access, '[a-f0-9]{32}'), (secret, '[a-f0-9]{64}'))), 'configuration')
        self.host = account+'.r2.cloudflarestorage.com'
        self.access, self.secret, self.writable = access, secret, writable
        self.context = ssl.create_default_context()
        self.connection = None
        self.retries = 0

    def close(self):
        if self.connection:
            self.connection.close()
            self.connection = None

    def request(self, method, name, *, params=None, body=b'', create=False, expected=None, output=None):
        check(method in ('GET', 'HEAD') or self.writable and method in ('PUT', 'POST'), 'permission')
        if method in ('POST', 'PUT'):
            # A part write is scoped to an uncommitted upload. All object commits are create-only.
            fields = set(params or {})
            check((method == 'PUT' and ((not fields and create) or fields == {'partNumber', 'uploadId'})) or
                  (method == 'POST' and (fields == {'uploads'} or fields == {'uploadId'} and create)), 'permission')
        check(not name or re.fullmatch(r'v1/[0-9]{19}/full-[0-9]{19}/points/ready-[0-9]{19}/(?:index|[0-9]{1,5})', name))
        check(name or method == 'GET' and params and params.get('list-type') == '2')
        path = '/'+BUCKET+('/'+name if name else '')
        query = urlencode(sorted((params or {}).items()), quote_via=quote, safe='~')
        target = path+('?'+query if query else '')
        payload = hashlib.sha256(body).hexdigest()
        for attempt in range(3):
            try:
                headers = {'x-amz-content-sha256': payload}
                if create:
                    headers['if-none-match'] = '*'
                now = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
                sign(self.host, path, query, method, headers, self.access, self.secret, now)
                if self.connection is None:
                    self.connection = http.client.HTTPSConnection(self.host, timeout=45, context=self.context)
                self.connection.request(method, target, body if method in ('POST', 'PUT') else None, headers)
                reply = self.connection.getresponse()
                status = reply.status
                if status != 200:
                    self.close()
                    if status in (408, 429, 500, 502, 503, 504):
                        raise TimeoutError()
                    if status == 404 or create and status in (409, 412):
                        return status, None
                    raise Failure('permission' if status in (401, 403) else 'remote')
                if method == 'HEAD':
                    reply.read()
                    return status, int(reply.getheader('content-length'))
                if expected is None:
                    raw = reply.read(2*CHUNK+1)
                    check(len(raw) <= 2*CHUNK)
                    return status, (reply.getheader('etag') if method == 'PUT' else raw)
                check(int(reply.getheader('content-length')) == expected, 'remote mismatch')
                digest = hashlib.sha256()
                remaining = expected
                while remaining:
                    chunk = reply.read(min(remaining, CHUNK))
                    if not chunk:
                        raise http.client.IncompleteRead(b'')
                    digest.update(chunk)
                    if output is not None:
                        output(chunk)
                    remaining -= len(chunk)
                check(not reply.read(1), 'remote mismatch')
                return status, digest.hexdigest()
            except ssl.SSLCertVerificationError:
                raise Failure('tls') from None
            except (OSError, http.client.HTTPException):
                self.close()
                # Do not append a replay to a partial download or blindly initiate another multipart upload.
                if attempt == 2 or output is not None or method == 'POST' and not create:
                    raise Failure('network') from None
                self.retries += 1
                time.sleep(2**attempt)

    def verify(self, name, size, digest):
        status, actual = self.request('GET', name, expected=size)
        check(status == 200 and actual == digest, 'remote mismatch')

    def pages(self, params):
        params = dict(params, **{'list-type': '2', 'max-keys': '1000'})
        for _ in range(10000):
            status, data = self.request('GET', '', params=params)
            check(status == 200)
            page = xml(data)
            check(page.tag == 'ListBucketResult')
            yield page
            if page.findtext('IsTruncated') == 'false':
                return
            token = page.findtext('NextContinuationToken')
            check(token and len(token) <= 8192 and token != params.get('continuation-token'))
            params['continuation-token'] = token
        raise Failure('list limit')
