import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { commentBudget, commentError } from '../src/commentRules.ts'

test('visitor identity and plain text validation',()=>{
  assert.equal(commentError('初夏','很喜欢这张照片。\n期待下次。',true),'')
  assert.equal(commentError('作者','谢谢！',false),'')
  for(const name of ['','作者','管 理 员','ＡＤＭＩＮ','🪪','<foo>','a'.repeat(25)])assert(commentError(name,'内容',true))
  for(const body of [' ','\u202e访客','a'.repeat(1001),'a\n'.repeat(30)+'a','<img src=x>','https://test.invalid']){
    assert(commentError('昵称',body,true))
  }
})

test('comment quotas expire, bound memory and reject repeated messages',()=>{
  const take=commentBudget()
  for(let id=1;id<=4;id++){
    for(let i=0;i<10;i++)assert.equal(take(id,id+'-'+i,100),'ok')
    assert.equal(take(id,id+'-1',101),'duplicate')
    assert.equal(take(id,'extra',101),'busy')
  }
  assert.equal(take(5,'extra',101),'busy')
  assert.equal(take(1,'1-1',60100),'ok')
})

test('V5.2 upgrade is opt-in for old articles and preserves draft privacy',()=>{
  const db=new DatabaseSync(':memory:')
  try {
    db.exec(`CREATE TABLE posts(id INTEGER PRIMARY KEY,visibility TEXT);
      CREATE TABLE _posts_v(parent_id INTEGER,version_visibility TEXT);
      INSERT INTO posts VALUES(1,'password');INSERT INTO _posts_v VALUES (1,'private');`)
    db.exec(readFileSync(new URL('../migrations/v5.2.sql',import.meta.url),'utf8'))
    assert.equal(db.prepare("SELECT comments_enabled n FROM posts WHERE visibility='password'").get()?.n,0)
    assert.equal(db.prepare("SELECT version_comments_enabled n FROM _posts_v WHERE version_visibility='private'").get()?.n,0)
    db.exec("INSERT INTO comments(post_id,owner,scope,kind,nickname,message) VALUES(1,5,'password:v','visitor','竹青','问候')")
    assert.equal(db.prepare("SELECT status FROM comments").get()?.status,'pending')
    const plan=db.prepare("EXPLAIN QUERY PLAN SELECT id FROM comments WHERE post_id=1 AND owner=5 AND scope='password:v' AND status='approved' AND parent IS NULL ORDER BY id DESC LIMIT 9").all()
    assert.match(JSON.stringify(plan),/post_owner_scope_status_parent_idx/)
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0)
  } finally {db.close()}
})
