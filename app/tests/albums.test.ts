import test from 'node:test'
import assert from 'node:assert/strict'
import {albumPhotos,coverOf} from '../src/albumRules.ts'
import {acceptsInvite,invitation,issue,granted} from '../src/readingAccess.ts'
import {readFile} from 'node:fs/promises'
import {thumbnail} from '../src/thumbnail.ts'

test('photo order, unique ids, bounds, cover and manual metadata only',()=>{
  const rows=[{id:4,exif:{gps:1},url:'cms'},{id:7,taken:'2024-02-29T05:00',cover:true}]
  const list=albumPhotos(rows)!
  assert.deepEqual(list,[{id:4},rows[1]])
  assert.equal(coverOf(list).id,7)
  assert.equal(coverOf([{id:1}]).id,1)
  for(const invalid of [null,[{}],[null],rows.concat(rows),[{id:1,cover:true},...rows],
    [{id:5,taken:'2025-02-29T12:30'}],[{id:1,caption:'长'.repeat(161)}],Array.from({length:81},(_,i)=>({id:i+1}))])
    assert.equal(albumPhotos(invalid),null)
})
test('even identical IDs and edition timestamps cannot share grants in either direction',()=>{
  const post={id:1,updatedAt:'1',createdAt:'1',visibility:'link' as const}
  const album={...post,resource:'album' as const}
  for(const [from,to] of [[post,album],[album,post]]){
    assert(!acceptsInvite(to,invitation(from,'fixture'),'fixture'))
    assert(!granted(to,issue(from,'fixture'),'fixture'))
  }
})
test('thumbnail work coalesces and limits queue before decoding',async()=>{
  const file='../samples/lake.jpg'
  const load=()=>readFile(file)
  const same=thumbnail(file,'0',load)
  assert.strictEqual(thumbnail(file,'0',load),same)
  const jobs=Array.from({length:23},(_,i)=>thumbnail('missing-fixture',String(i),()=>readFile('missing-fixture')))
  assert.equal(thumbnail(file,'overflow',load),null)
  const result=await Promise.allSettled([same,...jobs])
  assert.equal(result[0].status,'fulfilled')
})
