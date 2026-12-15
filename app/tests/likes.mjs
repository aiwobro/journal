import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { issue, lifetime } from '../src/readingAccess.ts'

export async function likeTest({base,folder,request,phone,bob,admin,content,secret,testSecret}){
  const create=async(fields={})=>(await request('/api/posts',phone.token,'POST',{
    title:'在林间听雨',category:'life',body:content('雨声渐小，松林的颜色愈发清晰。'),
    _status:'published',...fields},201)).doc
  let article=await create()
  const raw='/api/posts/'+article.id
  const current=()=>request(raw+'?draft=true&depth=0',phone.token)
  const history=async()=>[ (await current()).updatedAt,
    ...(await request('/api/posts/versions?where[parent][equals]='+article.id,phone.token)).docs.map(v=>v.id)]
  async function patch(fields,draft=false){
    const {doc}=await request(raw+(draft?'?draft=true':''),phone.token,'PATCH',{
      updatedAt:(await current()).updatedAt,_status:draft?'draft':'published',...fields})
    if(!draft) article=doc
  }
  const headers=who=>typeof who==='string'?{cookie:who}:who?{authorization:'JWT '+who.token}:{}
  async function call(action,who,status=200,doc=article,extras={},overrides={}){
    const path='/p/'+doc.id+'/likes'
    const res=await fetch(base+path+(action?'':'?'+new URLSearchParams({version:doc.updatedAt})),{
      method:action?'POST':'GET',headers:{...headers(who),...action?{origin:base,'content-type':'application/json'}:{},...overrides},
      body:action?JSON.stringify({version:doc.updatedAt,action,...extras}):undefined})
    assert.equal(res.status,status,path+' '+(action||'read')+' got '+res.status+' expected '+status)
    assert.match(res.headers.get('cache-control'),/private, no-store/)
    const cookie=res.headers.get('set-cookie')
    const body=await res.json()
    if(status!==200){assert(!cookie); assert.deepEqual(body,{}); return}
    if(action==='prepare'){
      assert(cookie?.includes('Path='+path+';') && /HttpOnly/i.test(cookie) && /SameSite=strict/i.test(cookie))
      assert(/Max-Age=2592000/.test(cookie))
      assert.deepEqual(body,{})
      return cookie.split(';')[0]
    }
    if(cookie)assert(action==='unlike' && /Max-Age=0/.test(cookie))
    assert.deepEqual(Object.keys(body).sort(),['count','liked'])
    return body
  }
  async function denied(who,doc=article){
    for(const a of [null,'prepare','like','unlike'])await call(a,who,404,doc)
  }
  const state=(count,liked=false)=>({count,liked})
  assert(!article.likesEnabled)
  await denied()
  await denied(phone,await create({_status:'draft',likesEnabled:true}))
  await patch({likesEnabled:true},true)
  await denied()
  await patch({likesEnabled:true})
  await request('/api/post_likes',admin.token,'POST',{},[403,404])
  await request('/api/likes',null,'GET',undefined,[403,404])
  await request('/p/0'+article.id+'/likes?version=bad',null,'GET',undefined,404)
  await call('like',null,403,article,{},{origin:'https://example.test'})
  await call('prepare',null,403,article,{}, {'sec-fetch-site':'cross-site'})
  await call('like',null,415,article,{}, {'content-type':'text/plain'})
  await call('prepare',null,413,article,{value:'x'.repeat(300)})
  await call('toggle',null,400)
  await call('like',null,400,article,{count:3})
  await call('like',null,428)
  assert.deepEqual(await call(),state(0))
  const before=await history()
  const one=await call('prepare'), two=await call('prepare')
  await call('like',one+'x',428)
  const race=async action=>Promise.all(Array.from({length:4},()=>call(action,one)))
  for(const row of await race('like'))assert.deepEqual(row,state(1,true))
  assert.deepEqual(await call('like',two),state(2,true))
  assert.deepEqual(await call(null,one),state(2,true))
  for(const row of await race('unlike'))assert.deepEqual(row,state(1))
  assert.deepEqual(await call('unlike'),state(1))
  assert.deepEqual(await history(),before)
  const other=await create({likesEnabled:true,commentsEnabled:true})
  await call('like',two,428,other)
  assert.deepEqual(await call(null,two,200,other),state(0))
  const db=new DatabaseSync(folder+'/site.sqlite')
  try{
    const row=db.prepare('SELECT * FROM post_likes').get()
    assert(!two.includes(row.digest) && !JSON.stringify(row).includes(two.split('=')[1]))
    db.prepare("INSERT INTO post_likes VALUES(?,?,'public','expired',1)").run(article.id,phone.user.id)
    assert.deepEqual(await call(null,two),state(1,true))
    await call('like',two)
    assert.equal(db.prepare('SELECT count(*) n FROM post_likes').get().n,1)
  }finally{db.close()}
  console.log('PASS opt-in, validation, concurrency, cookie binding, expiry cleanup, no article or version writes')
  const old=article
  await patch({likesEnabled:false,commentsEnabled:true},true)
  assert.deepEqual(await call(null,two),state(1,true))
  await patch({likesEnabled:false,commentsEnabled:true})
  await denied(two)
  await request('/p/'+article.id+'/comments?version='+encodeURIComponent(article.updatedAt))
  await patch({likesEnabled:true,commentsEnabled:false})
  await call('like',two,409,old)
  assert.deepEqual(await call(null,two),state(1,true))
  await patch({visibility:'private'})
  await denied(two)
  await denied(bob)
  assert.deepEqual(await call(null,admin),state(0))
  const mine=await call('prepare',phone)
  const auth=async(user,cookie)=>{
    const res=await fetch(base+'/p/'+article.id+'/likes',{method:'POST',
      headers:{origin:base,'content-type':'application/json',cookie,...headers(user)},
      body:JSON.stringify({version:article.updatedAt,action:'like'})})
    assert.equal(res.status,200)
    return res.json()
  }
  assert.deepEqual(await auth(phone,mine),state(1,true))
  assert.deepEqual(await call(null,admin),state(1))
  const unlock=async (data,who)=>{
    const res=await fetch(base+'/p/'+article.id+'/unlock',{method:'POST',
      headers:{origin:base,'content-type':'application/json',...headers(who)},body:JSON.stringify(data)})
    assert.equal(res.status,200)
    return data.action==='share'?(await res.json()).key:res.headers.get('set-cookie').split(';')[0]
  }
  const share=()=>unlock({action:'share'},phone)
  for(const visibility of ['password','link']){
    const rotate=async()=>{
      const password=secret()
      await patch({visibility,...visibility==='password'?{newReadingPassword:password}:{title:'山雨 '+Date.now()}})
      return visibility==='password'?unlock({action:'password',password}):unlock({action:'invite',key:await share()})
    }
    const access=await rotate()
    await denied()
    const identity=await call('prepare',access)
    await denied(identity)
    const both=access+'; '+identity
    const expired=issue(article,createHash('sha256').update(testSecret).digest('hex').slice(0,32),Date.now()-lifetime*1000-1)
    await denied('sw-read-'+article.id+'='+expired+'; '+identity)
    const key=visibility==='link' && await share()
    assert.deepEqual(await call('like',both),state(1,true))
    assert.deepEqual(await call(null,both),state(1,true))
    if(key)assert(key===await share())
    const fresh=await rotate()
    await denied(both)
    assert.deepEqual(await call(null,fresh+'; '+identity),state(0))
    await call('like',fresh+'; '+identity,428)
  }
  await patch({visibility:'public'})
  assert.deepEqual(await call(null,two),state(1,true))
  await patch({_status:'draft'})
  await denied(two)
  await denied(admin)
  const hot=await create({likesEnabled:true})
  const cookie=await call('prepare',null,200,hot)
  for(let i=0;i<13;i++)await call(i%2?'unlike':'like',cookie,i===12?429:200,hot)
  console.log('PASS independent switches, staff, restricted rotations, expired grants, public continuity, withdrawal, rate limits')
  if(['1','likes'].includes(process.env.SITE_BROWSER)){
    const {likeBrowser}=await import('./likes-browser.mjs')
    await likeBrowser({base,article:other})
  }
}
