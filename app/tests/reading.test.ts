import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { siteSecret } from '../src/siteSecret.ts'
import { newDigest, matches, validPassword, granted, issue, invitation, acceptsInvite, lifetime, attemptBudget } from '../src/readingAccess.ts'

const secret = randomBytes(36).toString('hex')
const post = { id: 5, visibility: 'link', createdAt:'2026-01-01', updatedAt:'2026-02-01' } as const

test('reading credentials: per-password salt, memory throttle and Unicode', async () => {
  const password = '山间的云海与日出' + randomBytes(12).toString('hex')
  assert(!validPassword(' '.repeat(10)) && !validPassword('a'.repeat(129)))
  const first = newDigest(password)
  assert.equal(await newDigest(password),null)
  const digest = await first
  assert(digest && !digest.includes(password))
  assert.notEqual(digest,await newDigest(password))
  assert(await matches(password,digest))
  assert.equal(await matches(password+'x',digest),false)
  assert.equal(await matches(password,'invalid'),false)
})

test('visit expiry, purpose, edition and key separation', () => {
  const now = Date.now()
  const cookie = issue(post,secret,now)
  const link = invitation(post,secret)
  assert(granted(post,cookie,secret,now))
  assert(acceptsInvite(post,link,secret))
  assert(!granted(post,cookie,secret,now+lifetime*1000))
  assert(!granted(post,cookie,secret+'x'))
  assert(!acceptsInvite(post,cookie,secret))
  assert(!granted(post,link,secret))
  for(const change of [{id:6},{updatedAt:'new'},{visibility:'password' as const},{visibility:'private' as const}]){
    assert(!granted({...post,...change},cookie,secret))
    assert(!acceptsInvite({...post,...change},link,secret))
  }
})

const resources = (['post','album','music','video','places','trips','moment'] as const).map(resource=>({...post,resource}))

test('all seven resource grants are distinct even with identical IDs and timestamps',()=>{
  for(const from of resources) for(const to of resources) {
    assert.equal(acceptsInvite(to,invitation(from,secret),secret),from===to)
    assert.equal(granted(to,issue(from,secret),secret),from===to)
  }
})

test('same master and edition: restart preserves grants; independent restore rejects links and cookies',()=>{
  mkdirSync('.runs',{recursive:true})
  const first=mkdtempSync('.runs/epoch-first-'), second=mkdtempSync('.runs/epoch-next-')
  const key=siteSecret(secret,first), next=siteSecret(secret,second)
  assert(siteSecret(secret,first)===key && key!==next)
  for(const resource of resources) {
    const cookie=issue(resource,key), share=invitation(resource,key)
    assert(granted(resource,cookie,key) && acceptsInvite(resource,share,key))
    assert(!granted(resource,cookie,next) && !acceptsInvite(resource,share,next))
    assert(!granted({...resource,updatedAt:'later'},cookie,key))
    assert(!acceptsInvite({...resource,updatedAt:'later'},share,key))
  }
  writeFileSync(second+'/.auth-epoch','invalid')
  assert.throws(()=>siteSecret(secret,second))
})

test('password attempt windows have per-article and process ceilings', () => {
  const take = attemptBudget()
  for(let i=0;i<8;i++) assert(take(1,0))
  assert(!take(1,59999))
  for(let i=2;i<24;i++) assert(take(i,59999))
  assert(!take(24,59999))
  assert(take(1,60000))
})
