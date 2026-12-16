import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

export async function privacyTest({base,folder,request,phone,bob,admin,pw,image,boat,storyBody,secret}) {
  const title='半山夜宿 · 雾起之前', text='木窗外只听见山溪的声音。'
  const password=secret(), changed=secret()
  const data={title,category:'travel',cover:image.id,body:storyBody(text),visibility:'password',_status:'published'}
  const create=fields=>request('/api/posts',phone.token,'POST',{...data,...fields},201)
  await request('/api/posts',phone.token,'POST',{...data,readingDigest:'a'.repeat(32)+':'+'b'.repeat(64)},400)
  await request('/api/posts',phone.token,'POST',{...data,newReadingPassword:'short'},400)
  const {doc}=await create({newReadingPassword:password})
  const raw='/api/posts/'+doc.id, url='/p/'+doc.id
  const latest=()=>request(raw+'?draft=true&depth=0',phone.token)
  const update=async(fields,draft=false,status=200)=>request(raw+(draft?'?draft=true':''),phone.token,'PATCH',{
    updatedAt:(await latest()).updatedAt,_status:draft?'draft':'published',...fields},status)
  async function hidden(){
    for (const route of ['/','/?category=travel','/?page=2']) {
      const html=await request(route,null,'GET',undefined,[200,404])
      assert(!html.includes(title) && !html.includes(url+'/cover'))
    }
  }
  const photos=[url+'/cover',url+'/cover?thumb=1',url+'/photos/'+boat.id]
  const noPhotos=async(token)=>{for(const route of photos)await request(route,token,'GET',undefined,404)}
  async function exchange(body,status,token,route=url){
    const res=await fetch(base+route+'/unlock',{method:'POST',headers:{'content-type':'application/json',
      origin:base,...token?{authorization:'JWT '+token}:{}},body:JSON.stringify(body)})
    assert.equal(res.status,status,body.action)
    assert.match(res.headers.get('cache-control'),/no-store/)
    const cookie=res.headers.get('set-cookie')
    if(status!==200||body.action==='share'){
      assert(!cookie)
      return (await res.json()).key
    }
    assert(cookie.includes('Path='+route+';') && /HttpOnly/i.test(cookie) && /SameSite=strict/i.test(cookie))
    assert.match(cookie,/Max-Age=43200/)
    return cookie.split(';')[0]
  }
  const unlock=(password,status=200)=>exchange({action:'password',password},status)
  async function visit(cookie,ok,privateMode=false){
    for(const route of [url,...photos]){
      const res=await fetch(base+route,{headers:{cookie}})
      assert.equal(res.status,ok||route===url&&!privateMode?200:404,route)
      assert.match(res.headers.get('cache-control'),/no-store/)
      if(route===url) assert.equal((await res.text()).includes(text),ok)
      else await res.arrayBuffer()
    }
  }
  await hidden()
  for(const headers of [{},{RSC:'1'}]){
    const res=await fetch(base+url,{headers})
    const html=await res.text()
    assert(![title,text,'林舟',boat.alt,password,'readingDigest','newReadingPassword',...photos].some(s=>html.includes(s)))
    assert.match(res.headers.get('cache-control'),/no-store/)
  }
  await noPhotos()
  await request(raw,null,'GET',undefined,[401,403,404])
  await request(raw,bob.token,'GET',undefined,[401,403,404])
  const versions=await request('/api/posts/versions?where[parent][equals]='+doc.id,phone.token)
  const payload=JSON.stringify([versions,doc,await latest(),await request(raw+'?showHiddenFields=true',admin.token)])
  assert(!payload.includes('readingDigest')&&!payload.includes(password)&&!payload.includes('newReadingPassword'))
  const version=versions.docs[0].id
  for(const token of [null,bob.token]){
    await request('/api/posts/versions/'+version,token,'GET',undefined,[401,403,404])
    await request('/api/posts/versions/'+version+'?draft=true',token,'POST',{},[401,403,404])
  }
  await request('/api/posts/versions/'+version,phone.token,'POST',{},400)
  const cross=await fetch(base+url+'/unlock',{method:'POST',headers:{'content-type':'application/json',
    origin:'https://other.example.test'},body:JSON.stringify({action:'password',password})})
  assert.equal(cross.status,403)
  await unlock(secret(),403)
  const cookie=await unlock(password)
  await visit(cookie,true)
  await visit(cookie+'x',false)
  const another=(await create({newReadingPassword:password})).doc
  const otherURL='/p/'+another.id
  const forged=cookie.replace('sw-read-'+doc.id,'sw-read-'+another.id)
  assert.equal((await fetch(base+otherURL+'/cover',{headers:{cookie:forged}})).status,404)
  for(let i=0;i<8;i++)await exchange({action:'password',password:'short'},403,null,otherURL)
  await exchange({action:'password',password},429,null,otherURL)
  await update({newReadingPassword:changed,title:'未发布门牌'},true)
  await visit(cookie,true)
  await unlock(changed,403)
  await update({title})
  await visit(cookie,false)
  await unlock(password,403)
  const fresh=await unlock(changed)
  await visit(fresh,true)
  await update({visibility:'public'},true)
  await hidden()
  await visit(fresh,true)
  await update({visibility:'private'})
  await visit(fresh,false,true)
  await noPhotos(bob.token)
  await request(url,bob.token,'GET',undefined,404)
  for(const user of [admin,phone]){
    assert((await request(url,user.token)).includes(text))
    for(const route of photos)await request(route,user.token)
  }
  const restorePath='/api/posts/versions/'+version+'?draft=true'
  const beforeRestore=await latest()
  await request(restorePath,phone.token,'POST',{},428)
  await request(restorePath,phone.token,'POST',{},409,{'X-Restore-Base':doc.updatedAt})
  assert.equal((await latest()).updatedAt,beforeRestore.updatedAt)
  await request(restorePath,phone.token,'POST',{},200,{'X-Restore-Base':beforeRestore.updatedAt})
  await request(restorePath,phone.token,'POST',{},409,{'X-Restore-Base':beforeRestore.updatedAt})
  assert.equal((await latest()).visibility,'private')
  await request(url,null,'GET',undefined,404)
  await update({visibility:'password'},false,400)
  console.log('PASS password, revision, role, draft, restore, serialization, media and throttling')
  await update({visibility:'link'})
  const share=(token,status)=>exchange({action:'share'},status,token)
  await share(null,404)
  await share(bob.token,404)
  const key=await share(phone.token,200)
  assert(key && key===await share(admin.token,200))
  await hidden()
  await noPhotos()
  await request(url,null,'GET',undefined,404)
  await exchange({action:'invite',key:secret()},404)
  const visitLink=await exchange({action:'invite',key},200)
  await visit(visitLink,true)
  await update({title})
  await visit(visitLink,false,true)
  await exchange({action:'invite',key},404)
  const next=await share(phone.token,200)
  const valid=await exchange({action:'invite',key:next},200)
  if(['1','privacy'].includes(process.env.SITE_BROWSER)){
    const { privacyBrowser } = await import('./privacy-browser.mjs')
    await privacyBrowser({base,folder,pw,url,key:next,raw,latest,update,text,title,secret,version})
  }
  await update({_status:'draft'})
  await visit(valid,false,true)
  await exchange({action:'invite',key:next},404)
  // Restore an earlier edition with a different password. The restored text must
  // retain today's access policy; publishing it must not resurrect old visitors.
  const restored=(await create({newReadingPassword:password})).doc
  const older=(await request('/api/posts/versions?where[parent][equals]='+restored.id,phone.token)).docs[0]
  const target='/p/'+restored.id, endpoint='/api/posts/'+restored.id
  const enter=(password,status)=>exchange({action:'password',password},status,null,target)
  const oldVisit=await enter(password,200)
  await request(endpoint,phone.token,'PATCH',{updatedAt:restored.updatedAt,newReadingPassword:changed,_status:'published'})
  const current=await request(endpoint+'?draft=true&depth=0',phone.token)
  await request('/api/posts/versions/'+older.id+'?draft=true',phone.token,'POST',{},200,{'X-Restore-Base':current.updatedAt})
  const restoredDraft=await request(endpoint+'?draft=true&depth=0',phone.token)
  await request(endpoint,phone.token,'PATCH',{updatedAt:restoredDraft.updatedAt,_status:'published'})
  await enter(password,403)
  await enter(changed,200)
  assert.equal((await fetch(base+target+'/cover',{headers:{cookie:oldVisit}})).status,404)
  assert.equal((await fetch(base+target+'/cover?thumb=1',{headers:{cookie:oldVisit}})).status,404)
  console.log('PASS historical restoration cannot recover a former password or session')
  for(const suffix of ['','-wal']){
    const bytes=readFileSync(path.join(folder,'site.sqlite'+suffix))
    assert(!bytes.includes(password)&&!bytes.includes(changed))
  }
  console.log('PASS share, rotation, withdrawal, no plaintext reading passwords in SQLite/WAL')
}
