import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { commentError } from '../src/commentRules.ts'

test('guestbook applies plain-text rules to nicknames, messages and replies',()=>{
  assert.equal(commentError('听风','你好，山外。',true,'留言'),'')
  assert(commentError('管 理 员','问候',true,'留言'))
  assert.match(commentError('旅客',' ',true,'留言'),/^留言/)
  assert.match(commentError('','晚安\n'.repeat(31),false,'回复'),/^回复/)
  assert(commentError('','<a href="https://example.test">',false,'回复'))
})

test('V5.4 adds only a standalone inbox, defaults to pending and indexes both cursors',()=>{
  const db=new DatabaseSync(':memory:')
  const sql=readFileSync(new URL('../migrations/v5.4.sql',import.meta.url),'utf8')
  try{
    db.exec("CREATE TABLE comments(message text); INSERT INTO comments VALUES ('isolated')")
    db.exec(sql)
    assert.equal(db.prepare('SELECT count(*) n FROM letters').get()?.n,0)
    db.exec("INSERT INTO letters(nickname,kind,message) VALUES('路人','visitor','问候')")
    assert.equal(db.prepare('SELECT status FROM letters').get()?.status,'pending')
    assert.equal(db.prepare('SELECT message FROM comments').get()?.message,'isolated')
    for(const filter of ['parent IS NULL','parent=1']){
      const plan=db.prepare(`EXPLAIN QUERY PLAN SELECT id FROM letters WHERE status='approved' AND ${filter} AND id<100 ORDER BY id DESC LIMIT 9`).all()
      assert.match(JSON.stringify(plan),/status_parent_idx/)
      assert.doesNotMatch(JSON.stringify(plan),/TEMP B-TREE|SCAN letters/)
    }
    assert.deepEqual(db.prepare('PRAGMA table_info(letters)').all().map(c=>c.name),
      ['id','status','nickname','kind','message','parent','updated_at','created_at'])
    assert.throws(()=>db.exec(sql),/already exists/)
  }finally{db.close()}
})
