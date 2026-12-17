// Run with node --import tsx. Only a new synthetic database; never accept a caller's data directory.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import { getPayload } from 'payload'
import { serializePostWrite } from '../src/writeQueue.ts'

process.umask(0o077)
Object.assign(process.env, {
  NODE_ENV:'development', SITE_INIT_SCHEMA:'1', SITE_DATA_DIR:mkdtempSync(resolve('.runs/local-write-')),
  PAYLOAD_SECRET:randomBytes(36).toString('hex'), PAYLOAD_TELEMETRY_DISABLED:'true',
})
const {limits}=await import('../src/routeLimits.ts')
const {limits:other}=await import('../src/routeLimits.ts?another-route')
assert.equal(limits,other)
for(let i=0;i<8;i++)assert(limits.passwords('post:1',1000))
assert(!other.passwords('post:1',1000))
assert(other.passwords('album:1',1000))
assert(other.passwords('post:1',61000))
assert.equal(limits.comments.take(1,'synthetic',500),'ok')
assert.equal(other.comments.take(1,'synthetic',500),'duplicate')
assert.equal(other.letters.visitors(1,'synthetic',500),'ok')
assert.equal(other.letters.writers(1,'synthetic',500),'ok')
for(let i=0;i<12;i++)assert(limits.likes.take(1,'synthetic',500))
assert(!other.likes.take(1,'synthetic',500))
console.log('PASS shared route windows, expiry, separated resource keys and interaction budgets')

const {default:config}=await import('../src/payload.config.ts')
const cms=await getPayload({config})
try {
  const user=await cms.create({collection:'users',context:{provision:true},data:{
    email:'test@example.test',name:'测试',password:randomBytes(30).toString('hex'),role:'admin',
  }})
  const opts={collection:'posts',user,overrideAccess:false,draft:true,depth:0}
  const data={title:'原始草稿',category:'life',visibility:'private',_status:'draft'}
  const create=()=>cms.create({...opts,data:{...data}})
  await assert.rejects(create(),{status:409})
  const original=await serializePostWrite(create)
  const edit=title=>cms.update({...opts,id:original.id,data:{title,updatedAt:original.updatedAt,_status:'draft'}})
  await assert.rejects(edit('绕过队列'),{status:409})
  await assert.rejects(serializePostWrite(()=>cms.update({collection:'posts',id:original.id,
    draft:true,data:{title:'默认越权',updatedAt:original.updatedAt}})),{status:403})
  await assert.rejects(serializePostWrite(()=>cms.create({collection:'comments',data:{}})),{status:403})
  await assert.rejects(serializePostWrite(()=>cms.delete({collection:'posts',id:original.id})),{status:403})
  const race=await Promise.allSettled(['设备甲','设备乙'].map(title=>serializePostWrite(()=>edit(title))))
  assert.equal(race[0].status,'fulfilled')
  assert.equal(race[1].reason.status,409)
  const saved=await cms.findByID({...opts,id:original.id})
  assert.equal(saved.title,'设备甲')
  assert.notEqual(saved.updatedAt,original.updatedAt)
  await serializePostWrite(async()=>{
    const attempt=()=>cms.update({...opts,id:original.id,data:{title:'同一槽位',updatedAt:saved.updatedAt,_status:'draft'}})
    const pair=await Promise.allSettled([attempt(),attempt()])
    assert.equal(pair.filter(r=>r.status==='fulfilled').length,1)
    assert.equal(pair.find(r=>r.status==='rejected').reason.status,409)
  })
  await assert.rejects(cms.create({collection:'comments',overrideAccess:true,data:{}}),{status:409})
  console.log('PASS Local API entry guards, same-revision conflict, overrideAccess cannot bypass the queue')
} finally {
  await cms.destroy()
}
