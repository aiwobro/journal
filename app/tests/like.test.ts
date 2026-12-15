import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { issueLike, likeBudget, likeIdentity, likeLifetime, type LikeScope } from '../src/likeRules.ts'

test('anonymous credential is signed, purpose-, article-, owner-, edition- and time-bound',()=>{
  const scope:LikeScope = [3,4,'link:a']
  const now=1800000000
  const cookie=issueLike('test',scope,now)
  const who=likeIdentity('test',scope,cookie,now)!
  assert.ok(who)
  assert.ok(!cookie.includes(who.digest))
  assert.notEqual(issueLike('test',scope,now),cookie)
  assert.equal(likeIdentity('test',scope,cookie,now+likeLifetime),null)
  assert.deepEqual(likeIdentity('test',scope,cookie,now+likeLifetime-1),who)
  for(const other of [[4,4,'link:a'],[3,5,'link:a'],[3,4,'link:b'],[3,4,'public']] as LikeScope[])
    assert.equal(likeIdentity('test',other,cookie,now),null)
  assert.equal(likeIdentity('wrong',scope,cookie,now),null)
  assert.equal(likeIdentity('test',scope,cookie+'x',now),null)
})

test('like rate limits: browser, article, global, sliding expiry',()=>{
  const take=likeBudget()
  for(let id=1;id<=3;id++){
    for(let i=0;i<60;i++)assert(take(id,id+':'+i%5,0))
    assert(!take(id,undefined,0))
  }
  assert(!take(4,'new',59999))
  for(let i=0;i<12;i++)assert(take(4,'new',60000))
  assert(!take(4,'new',60000))
})

test('V5.3 migration preserves article status, enforces uniqueness and indexes expiry',()=>{
  const db=new DatabaseSync(':memory:')
  const sql=readFileSync(new URL('../migrations/v5.3.sql',import.meta.url),'utf8')
  try{
    db.exec(`CREATE TABLE posts(id INTEGER PRIMARY KEY,_status TEXT,comments_enabled INTEGER);
      CREATE TABLE _posts_v(parent_id INTEGER,version_comments_enabled INTEGER);
      INSERT INTO posts VALUES(1,'published',1);
      INSERT INTO _posts_v VALUES(1,0);`)
    db.exec(sql)
    assert.equal(db.prepare("SELECT count(*) n FROM posts WHERE likes_enabled=0 AND comments_enabled=1 AND _status='published'").get()?.n,1)
    assert.equal(db.prepare('SELECT version_likes_enabled v FROM _posts_v').get()?.v,0)
    const insert="INSERT INTO post_likes VALUES(1,2,'public','x',123)"
    db.exec(insert)
    assert.throws(()=>db.exec(insert),/UNIQUE/)
    assert.match(String(db.prepare('EXPLAIN QUERY PLAN SELECT rowid FROM post_likes WHERE expires<=1 ORDER BY expires LIMIT 32').get()?.detail),/post_likes_expiry/)
    assert.throws(()=>db.exec(sql),/duplicate column/)
  }finally{db.close()}
})
