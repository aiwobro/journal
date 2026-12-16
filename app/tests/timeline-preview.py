"""Verify the V6.5 staging allowlist; optionally check the anonymous Pages site."""
from hashlib import sha256
from pathlib import Path
import json
import re
import sys
from urllib.request import Request, urlopen

root = Path(__file__).resolve().parents[2]
old = root / 'preview-dist-v64'
new = root / 'preview-dist-v65'
versions = 'v1 v2 v4 v4-1 v5-1 v5-2 v5-3 v5-4 v6-1 v6-1-1 v6-2 v6-3 v6-4 v6-5'.split()
allowed = {'index.html', '404.html', '_headers', 'cover.webp'} | {v + '/index.html' for v in versions}
assert new.is_dir() and not new.is_symlink()
files = {}
for file in new.rglob('*'):
    assert not file.is_symlink()
    if file.is_file():
        name = file.relative_to(new).as_posix()
        assert name in allowed, name
        digest = sha256(file.read_bytes()).hexdigest()
        if name not in ('index.html', '_headers', 'v6-5/index.html'):
            assert sha256((old / name).read_bytes()).hexdigest() == digest, name
        files[name] = digest
assert allowed == set(files)
assert files['v6-5/index.html'] == sha256((root / 'v6.5.html').read_bytes()).hexdigest()
assert files['v6-4/index.html'] == '024dd393338a4729467f6a05003a323c89747a5e0e522645f6e21559acd92eaa'
assert files['v6-3/index.html'] == '7b9b4c86b1fca3b4104893a7b80ba7a610bac7e56556c89647c0e0c40a832185'
page = (new / 'v6-5/index.html').read_text()
assert '山外时光' in page and '时光为虚构示例' in page and len(page.encode()) < 3_000_000
assert '虚构群岛' in page and '山外足迹' in page
assert json.loads((root / 'app/src/land.json').read_text()) not in page
assert not re.search(r'@example\.test|/api/|/admin\b|/root/|localhost|127\.0\.0\.1|PAYLOAD_SECRET|\.runs/|site\.sqlite|cities\.dat|studio-cities|private-recording|sourceMappingURL', page, re.I)
assert '/v6-5/?timeline=1' in (new / 'index.html').read_text()
headers = (new / '_headers').read_text()
policy = headers.split('/v6-5/*\n  Content-Security-Policy: ')[1].splitlines()[0]
assert policy == (old / '_headers').read_text().split('/v6-4/*\n  Content-Security-Policy: ')[1].splitlines()[0]
print('PASS staging:', len(files), 'files; historical bytes, CSP and fictitious atlas checked')
if sys.argv[1:] == ['--https']:
    paths = {'/': 'index.html', '/cover.webp': 'cover.webp'}
    paths.update({'/' + v + '/': v + '/index.html' for v in versions})
    for query in ['timeline=1','moment=1','timeline=1&year=2025','timeline=1&featured=1','timeline=1&page=2','map=1', 'trips=1', 'trips=2', 'places=1', 'places=4', 'videos=1', 'film=1', 'film=2', 'music=1', 'album=1', 'post=1', 'guestbook=1']:
        paths['/v6-5/?' + query] = 'v6-5/index.html'
    paths['/v6-4/?map=1']='v6-4/index.html'
    for path, name in paths.items():
        url = 'https://preview.keqiao.wang' + path
        with urlopen(Request(url, headers={'User-Agent': 'Shanwai-preview-check/6.5'}), timeout=30) as response:
            assert response.status == 200 and response.url == url, path
            assert sha256(response.read(10_000_000)).hexdigest() == files[name], path
            assert 'no-transform' in response.headers['Cache-Control'], path
            if name == 'index.html':
                assert "default-src 'none'" in response.headers['Content-Security-Policy']
            if name == 'v6-5/index.html':
                assert response.headers.get('Content-Security-Policy') == policy, path
                assert 'no-store' in response.headers['Cache-Control'], path
            print('PASS anonymous HTTPS', path, flush=True)
