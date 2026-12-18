"""Small synthetic WAL and media fixtures only. No live data or giant files."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import storage_report as report


class Inventory(unittest.TestCase):
    def setUp(self):
        Path('.runs').mkdir(exist_ok=True)
        self.root = Path(tempfile.mkdtemp(dir='.runs')).resolve()
        self.db = sqlite3.connect(self.root / report.DB)
        self.addCleanup(self.db.close)
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.executescript('CREATE TABLE users(id); INSERT INTO users VALUES (1),(2); CREATE TABLE media(id,owner_id,filename,filesize);')
        for kind, fields in report.FIELDS.items():
            cols = ['owner_id', '_status', 'visibility', *fields.split()]
            self.db.execute(f'CREATE TABLE {kind}(id,' + ','.join(cols) + ')')
            self.db.execute(f'CREATE TABLE _{kind}_v(parent_id,latest,' + ','.join('version_'+c for c in cols) + ')')
        self.audio = 'a'*32
        self.video = 'b'*64

    def put(self, name, value=b'test'):
        path = self.root/name
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open('xb') as f:
            f.write(value if isinstance(value, bytes) else json.dumps(value).encode())
        return path

    def photo(self, i, exists=True):
        name = f'photo-{i}.webp'
        self.db.execute('INSERT INTO media VALUES (?,1,?,4)', (i, name))
        if exists:
            self.put('media/'+name)

    def work(self, kind, i=1, version=None, owner=1, status='published', visibility='public', **values):
        row = [i, owner, status, visibility]
        for k in report.FIELDS[kind].split():
            v = values.get(k)
            row.append(json.dumps(v) if isinstance(v, (list, dict)) else v)
        if version is not None:
            kind = '_'+kind+'_v'
            row.insert(1, version)
        self.db.execute(f'INSERT INTO {kind} VALUES ('+','.join('?' for _ in row)+')', row)

    def clips(self):
        for ext in ('audio', 'zip'):
            self.put(f'audio/1/{self.audio}.{ext}')
        self.put(f'audio/1/{self.audio}.json', dict(key=self.audio, size=4, format='mp3', seconds=3, label='private label'))
        for ext in ('mp4', 'poster', 'thumb', 'plan'):
            self.put(f'video/1/{self.video}.{ext}')
        self.put(f'video/1/originals/{self.video}.original', b'12345678')
        self.put(f'video/1/{self.video}.json', dict(key=self.video, bytes=4, size=8, width=64, height=64, seconds=5))

    def scan(self):
        self.db.commit()
        result = report.scan(str(self.root))
        for secret in [str(self.root), self.audio, self.video, 'private label', 'webp', '.json']:
            self.assertNotIn(secret, json.dumps(result))
        return result

    def test_graph_versions_and_counts(self):
        for i in range(1, 9):
            self.photo(i)
        self.clips()
        self.work('music', source_key=self.audio, cover_id=1)
        self.work('videos', source_key=self.video, cover_id=2)
        self.work('posts', cover_id=3, soundtrack=1, body={'root': {'type':'root', 'children':[
            {'type':'upload','relationTo':'media','value':{'id':'3'}}, {'type':'block','fields':{'blockType':'film','video':1}}]}})
        self.work('posts', version=1, status='draft', cover_id=4)
        self.work('posts', version=0, visibility='password', cover_id=5)
        self.work('albums', photos=[{'id':3,'cover':True}], soundtrack=1, visibility='link')
        self.work('places', works=[{'kind':'posts','id':1}])
        self.work('trips', stops=[{'place':1}], works=[{'kind':'videos','id':1}])
        self.work('moments', photos=[{'id':6}], links=[{'kind':'trips','id':1}], visibility='private')
        self.work('music', i=2, status='draft', cover_id=7)
        self.work('music', i=2, version=1, status='draft', cover_id=4)
        result = self.scan()
        self.assertEqual(result['problems'], {})
        rows = result['rows']
        photos = {int(r['label']):r for r in rows if r['kind']=='photo'}
        self.assertEqual([photos[i]['state'] for i in range(1,9)], ['live','live','live','draft','history','live','history','unused'])
        self.assertEqual(photos[3]['works'], 5)
        self.assertEqual(photos[4]['works'], 2)
        self.assertEqual(next(r for r in rows if r['kind']=='audio')['works'], 6)
        self.assertEqual(next(r for r in rows if r['kind']=='video')['works'], 5)
        categories = result['categories']
        self.assertEqual(categories['original']['bytes'], 8)
        self.assertEqual(categories['photo'], {'count':8, 'bytes':32})
        for key in ['poster','thumb','plan','playback','audio','metadata']:
            self.assertEqual(categories[key]['bytes'],4)
        self.assertNotIn('temporary', categories)
        self.assertEqual(sum(r['bytes'] for r in rows), sum(p.stat().st_size for p in self.root.glob('*/**/*') if p.is_file()))

    def test_partial_uploads_and_broken_associations(self):
        self.photo(1, False)
        self.photo(2)
        self.work('albums', owner=2, photos=[{'id':2},{'id':3}])
        self.work('music', source_key=self.audio)
        self.work('videos', source_key=self.video)
        self.put(f'video/1/{self.video}.json', b'{')
        self.put('media/unregistered.webp')
        self.put('media/intermediate.tmp')
        for part in [f'video/2/{self.video}.plan', f'video/2/originals/{self.video}.original']:
            os.utime(self.put(part), (1,1))
        self.put(f'audio/2/{self.audio}.audio')
        self.put(f'audio/2/{self.audio}.json',dict(key=self.audio,size=4,format='mp3',seconds=4))
        result = self.scan()
        self.assertCountEqual([r['reason'] for r in result['rows']], ['missing','mismatch','unregistered','missing','manifest','orphan','pending','stale','missing'])
        self.assertEqual(result['categories']['temporary']['bytes'],12)
        self.assertEqual(next(r for r in result['rows'] if r['reason']=='stale')['bytes'],8)

    def test_symlinks_hardlinks_and_malformed_references_fail_closed(self):
        self.photo(1)
        self.work('posts', body='{')
        private = self.put('outside/hidden.webp', b'x'*100)
        os.link(private, self.root/'media/hard.webp')
        os.symlink(private, self.root/'media/link.webp')
        os.symlink(private.parent, self.root/'audio')
        os.utime(self.put(f'video/2/{self.video}.plan'), (1,1))
        result = self.scan()
        self.assertEqual(result['problems'], {'unsafe':3,'references':1})
        self.assertEqual(result['categories']['photo']['bytes'],4)
        self.assertEqual([r['reason'] for r in result['rows']], ['partial','partial'])
        self.assertNotIn('unused',str(result))

    def test_reject_redirected_database_or_root(self):
        redirect = self.root/'redirect'
        redirect.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(ValueError):
            report.scan(str(redirect))
        os.link(self.root/report.DB, self.root/'other-name')
        with self.assertRaises(ValueError):
            self.scan()

    def test_legacy_clip_shared_by_history_and_draft(self):
        self.clips()
        self.work('videos', status='draft')
        self.work('videos', version=0, source_key=self.video)
        self.work('music', status='draft', source_key=self.audio)
        self.work('music', version=0, source_key=self.audio)
        self.work('music', version=1, status='draft', source_key=self.audio)
        result = self.scan()
        self.assertEqual({r['kind']: r['state'] for r in result['rows']}, {'audio':'draft', 'video':'history'})
        self.assertEqual(next(r for r in result['rows'] if r['kind']=='audio')['flags'], 6)

    def test_writes_can_proceed_but_changed_snapshot_is_rejected(self):
        self.photo(1)
        original = report.summarize
        def concurrent(*args):
            self.work('posts', status='draft', cover_id=1)
            self.db.commit()
            return original(*args)
        with patch.object(report, 'summarize', concurrent), self.assertRaises(ValueError):
            self.scan()
        self.assertEqual(self.scan()['rows'][0]['state'],'draft')
        def upload(*args):
            self.put('media/new.webp')
            return original(*args)
        with patch.object(report, 'summarize', upload), self.assertRaises(ValueError):
            self.scan()
        self.assertEqual(self.scan()['categories']['photo']['count'],2)


if __name__ == '__main__':
    unittest.main()
