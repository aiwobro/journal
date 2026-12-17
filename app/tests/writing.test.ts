import assert from 'node:assert/strict'
import { test } from 'node:test'
import { batchError, checkRevision } from '../src/writing.ts'
import { inContentWrite, serializePostWrite } from '../src/writeQueue.ts'

test('require exact revision and reject invalid or non-advancing timestamps', () => {
  const base='2024-01-01T00:00:00.000Z'
  assert.equal(checkRevision(undefined,base),428)
  assert.equal(checkRevision(base,base),200)
  assert.equal(checkRevision(base,base+'1'),409)
  assert.equal(checkRevision('invalid','invalid'),409)
  const future=new Date(Date.now()+60000).toISOString()
  assert.equal(checkRevision(future,future),409)
})

test('the entire write is serialized, including failure recovery', async () => {
  const events: number[]=[]
  const first=serializePostWrite(async()=>{
    events.push(1)
    await new Promise(r=>setTimeout(r,10))
    events.push(2)
    throw new Error('conflict')
  })
  const second=serializePostWrite(async()=>events.push(3))
  await assert.rejects(first,/conflict/)
  await second
  assert.deepEqual(events,[1,2,3])
})

test('server bundles share one queue; nested and detached work cannot inherit a permanent lease', async () => {
  const other = await import(new URL('../src/writeQueue.ts?another-bundle',import.meta.url).href)
  const events: string[]=[]
  let release!: () => void
  const wait=new Promise<void>(resolve=>{release=resolve})
  let delayed!: Promise<boolean>
  assert.equal(inContentWrite(),false)
  const first=serializePostWrite(async()=>{
    assert.equal(other.inContentWrite(),true)
    delayed=wait.then(()=>inContentWrite())
    await assert.rejects(other.serializePostWrite(async()=>{}),/嵌套/)
    events.push('first')
  })
  const second=other.serializePostWrite(async()=>{
    assert.equal(inContentWrite(),true)
    release()
    events.push('second')
  })
  await Promise.all([first,second])
  assert.equal(await delayed,false)
  assert.equal(inContentWrite(),false)
  assert.deepEqual(events,['first','second'])
})

test('preflight the full photo selection before uploading any file', () => {
  const file={type:'image/jpeg',size:12*1024*1024}
  assert.equal(batchError(Array(8).fill(file)),'')
  assert(batchError(Array(9).fill(file)))
  assert(batchError([file,{...file,size:file.size+1}]))
  assert(batchError([file,{...file,type:'image/heic'}]))
})
