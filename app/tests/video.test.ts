import {test} from 'node:test'
import assert from 'node:assert/strict'
import {filmIDs,formatError} from '../src/structure.ts'
import {videoKey} from '../src/videoLibrary.ts'

const film=(video:unknown)=>({type:'block',fields:{blockType:'film',video}})
const body=(...values:unknown[])=>({root:{type:'root',children:values.map(film)}})
test('embedded works are referenced by canonical numeric IDs, never filenames or private keys',()=>{
  assert.deepEqual(filmIDs(body(1,3,1)),new Set([1,3]))
  assert.equal(formatError(body(2)),undefined)
  for(const invalid of [-1,0,1.3,{},'2','../originals',Number.MAX_SAFE_INTEGER+1])
    assert.equal(filmIDs(body(invalid)),null)
  const all=Array.from({length:12},(_,i)=>i+1)
  assert.equal(filmIDs(body(...all))?.size,12)
  assert.equal(filmIDs(body(...all,13)),null)
})
test('video library keys are lower-case SHA-256 digests only',()=>{
  const valid='ab01'.repeat(16)
  assert(videoKey(valid))
  for(const bad of [null,valid.toUpperCase(),valid+'/',valid+'.mp4',valid.slice(1),'../'+valid])
    assert(!videoKey(bad))
})
