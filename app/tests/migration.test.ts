import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

test('V4.1 public editions and draft versions keep status and have no password',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE posts(id INTEGER PRIMARY KEY, _status TEXT);
      CREATE TABLE _posts_v(parent_id INTEGER, version__status TEXT);
      INSERT INTO posts VALUES (1,'published'),(2,'draft');
      INSERT INTO _posts_v VALUES (1,'published'),(1,'draft'),(2,'draft');`)
    const sql=readFileSync(new URL('../migrations/v5.1.sql',import.meta.url),'utf8')
    db.exec(sql)
    assert.equal(db.prepare("SELECT count(*) n FROM posts WHERE visibility='public' AND _status='published' AND reading_digest IS NULL").get()?.n,1)
    assert.equal(db.prepare("SELECT count(*) n FROM _posts_v WHERE version_visibility='public' AND version__status='draft' AND version_reading_digest IS NULL").get()?.n,2)
    assert.throws(()=>db.exec(sql),/duplicate column/)
  } finally { db.close() }
})
