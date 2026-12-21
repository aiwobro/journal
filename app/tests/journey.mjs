// One isolated disposable fixture directory per run. No external traffic or known passwords.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { siteSecret } from '../src/siteSecret.ts'

process.umask(0o077)
const secret = () => randomBytes(32).toString('hex')
fs.mkdirSync('.runs', { recursive: true })
const folder = fs.mkdtempSync(path.resolve('.runs/session-'))
console.log('Isolated database:',path.basename(folder))
const common = { ...process.env, NEXT_TELEMETRY_DISABLED:'1', PAYLOAD_TELEMETRY_DISABLED:'true',
  SITE_DATA_DIR: folder, PAYLOAD_SECRET: secret() }
const adminPassword = secret()
const init = spawnSync(process.execPath, ['--import','tsx','scripts/init.ts'], {
  env: { ...common, NODE_ENV:'development', ADMIN_EMAIL:'admin@example.test', ADMIN_NAME:'测试管理员', ADMIN_PASSWORD:adminPassword },
  stdio:'inherit', timeout:30000,
})
assert.equal(init.status,0,'bootstrap failed')

const portPicker=createServer()
portPicker.listen(0,'127.0.0.1')
await once(portPicker,'listening')
const port=portPicker.address().port
await new Promise(resolve=>portPicker.close(resolve))
const base='http://127.0.0.1:'+port
// Simulate a fixed HTTPS origin at the application boundary; transport stays loopback.
const adminOrigin=process.env.SITE_BROWSER==='auth'?'https://admin.example.test':base
const storageTest=process.env.SITE_BROWSER==='storage'
const preload=storageTest?['--import','./tests/low-space.mjs']:[]
const server=spawn(process.execPath,[...preload,'node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
  env:{...common,NODE_ENV:'production',SITE_ADMIN_ORIGIN:adminOrigin},stdio:['ignore','inherit','inherit'],
})
const mem=()=>Math.round(Number(fs.readFileSync('/proc/'+server.pid+'/status','utf8').match(/VmRSS:\s+(\d+)/)[1])/1024)
let peak=0
const monitor=setInterval(()=>{if(server.exitCode===null)try{peak=Math.max(peak,mem())}catch{}},120)
async function request(route, token, method='GET', data, expected=200, extraHeaders={}) {
  const headers={...token?{authorization:'JWT '+token}:{},...extraHeaders}
  let body=data
  if (data!==undefined && !(data instanceof FormData)) {
    headers['Content-Type']='application/json'
    body=JSON.stringify(data)
  }
  const res=await fetch(base+route,{method,headers,body,redirect:'manual',signal:AbortSignal.timeout(18000)})
  const type=res.headers.get('content-type')||''
  const out=type.includes('application/json')?await res.json():type.startsWith('image/')?Buffer.from(await res.arrayBuffer()):await res.text()
  if(![expected].flat().includes(res.status)){
    const info=out?.errors?.map(e=>e.message).join('; ')||type
    throw Error(method+' '+route+' expected '+expected+' got '+res.status+' '+info)
  }
  return out
}
const denied=[401,403,404]
// Only the test process reads HttpOnly cookies to exercise existing JWT API clients.
async function login(email,password) {
  const res=await fetch(base+'/api/users/login',{method:'POST',headers:{origin:adminOrigin,'content-type':'application/json'},
    body:JSON.stringify({email,password})})
  assert.equal(res.status,200,'member login')
  const result=await res.json()
  assert(!('token' in result))
  const token=res.headers.get('set-cookie')?.match(/^shanwai-token=([^;]+)/)?.[1]
  assert(token)
  return {...result,token}
}
const content=text=>({root:{type:'root',version:1,direction:null,format:'',indent:0,children:[
  {type:'paragraph',version:1,direction:null,format:'',indent:0,children:[{type:'text',text,version:1,detail:0,format:0,mode:'normal',style:''}]}
]}})
try{
  for(let i=0;i<90;i++){
    if(server.exitCode!==null)throw Error('server stopped')
    try{await fetch(base,{signal:AbortSignal.timeout(12000)});break}catch{await sleep(200)}
  }
  assert((await request('/')).includes('还没有公开的手记。'))
  console.log('RSS after first read (MiB):',mem())
  if(process.env.SITE_BROWSER==='auth'){
    const {authTest}=await import('./admin-auth.mjs')
    await authTest({base,adminOrigin,folder,request,login,adminPassword,secret})
  }else await journey()
  console.log('RSS at end (MiB):',mem())
}finally{
  clearInterval(monitor)
  console.log('Peak server RSS sampled (MiB):',server.exitCode===null ? Math.max(peak,mem()) : peak)
  if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit')}
}

async function journey() {
  const admin=await login('admin@example.test',adminPassword)
  const pw=secret()
  for(const name of ['alice','bob']){
    await request('/api/users',admin.token,'POST',{email:name+'@example.test',name:name==='alice'?'林舟':'阿宁',password:pw,role:'author'},201)
  }
  const phone=await login('alice@example.test',pw)
  const bob=await login('bob@example.test',pw)
  await request('/api/users/'+phone.user.id,phone.token,'PATCH',{role:'admin'},denied)
  await request('/api/users',null,'POST',{email:'extra@example.test',name:'extra',password:secret(),role:'admin'},denied)
  console.log('PASS private registration and roles')
  if(process.env.SITE_BROWSER==='history'){
    const {historyTest}=await import('./history.mjs')
    return historyTest({request,phone,bob})
  }
  if(storageTest){
    const form=new FormData()
    form.append('_payload','{}')
    form.append('file',new Blob([fs.readFileSync('../samples/lake.jpg')],{type:'image/jpeg'}),'example.jpg')
    await request('/api/media',phone.token,'POST',form,507)
    assert.equal((await request('/api/media',phone.token)).totalDocs,0)
    const headers={origin:base,'content-type':'application/octet-stream','x-audio-format':'mp3','x-writer':String(phone.user.id)}
    for(const [auth,status] of [[{},403],[{authorization:'JWT '+phone.token},507]]){
      const res=await fetch(base+'/studio-audio',{method:'POST',headers:{...headers,...auth},body:Buffer.alloc(512)})
      assert.equal(res.status,status)
    }
    assert(!fs.existsSync(path.join(folder,'audio',String(phone.user.id))))
    await request('/api/posts?draft=true',phone.token,'POST',{title:'低余量仍可保留文字',body:content('正文'),_status:'draft'},201)
    console.log('PASS low-space guards: media rejected before write, auth first, text draft still saved')
    return
  }
  async function addImage(key,alt) {
    const form=new FormData()
    form.append('_payload',JSON.stringify({alt,owner:bob.user.id}))
    form.append('file',new Blob([fs.readFileSync('../samples/'+key+'.jpg')],{type:'image/jpeg'}),key+'.jpg')
    return (await request('/api/media',phone.token,'POST',form,201)).doc
  }
  const image=await addImage('lake','湖畔的木屋')
  assert.equal(image.mimeType,'image/webp')
  assert.equal(image.owner?.id??image.owner,phone.user.id)
  const file='/api/media/file/'+encodeURIComponent(image.filename)
  await request(file,null,'GET',undefined,denied)
  await request(file,bob.token,'GET',undefined,denied)
  const bytes=await request(file,phone.token)
  assert.equal((await sharp(bytes).metadata()).format,'webp')
  console.log('PASS local WebP and restricted media. RSS after upload (MiB):',mem())
  const start='清晨的湖水很静。五点二十分，木屋还没开门，十几条船轻轻撞着码头边的木桩。'
  const boat=await addImage('italy','从木船上看远山')
  const forest=await addImage('forest','阳光穿过林间')
  const unpublished=await addImage('coast','仅在草稿中出现的海滩')
  const uploadNode=media=>({type:'upload',id:randomBytes(12).toString('hex'),version:3,format:'',relationTo:'media',value:media.id,fields:{}})
  const storyBody=text=>{
    const result=content(start)
    result.root.children.push(uploadNode(boat),content(text).root.children[0],uploadNode(forest),
      content('等太阳越过山脊，我们沿着湖边的小路走回去。').root.children[0])
    return result
  }
  if (process.env.SITE_BROWSER==='discovery') {
    const { discoveryTest } = await import('./discovery.mjs')
    return discoveryTest({base,folder,request,phone,bob,image,content,secret})
  }
  if (process.env.SITE_BROWSER==='studio-editor') {
    const { studioEditorTest } = await import('./studio-editor.mjs')
    return studioEditorTest({base,folder,request,phone,bob,image,boat,forest,content,storyBody})
  }
  if (process.env.SITE_BROWSER==='studio-content') {
    const { studioContentTest } = await import('./studio-content.mjs')
    return studioContentTest({base,folder,request,phone,bob,admin,image,boat,forest,unpublished,content})
  }
  if (process.env.SITE_BROWSER==='studio') {
    const { studioTest } = await import('./studio.mjs')
    return studioTest({base,folder,request,phone,bob,admin,pw,image,boat,forest,unpublished,content})
  }
  if (process.env.SITE_BROWSER==='inventory') {
    const { inventoryTest } = await import('./inventory.mjs')
    return inventoryTest({base,folder,request,phone,bob,admin,image,boat,forest,unpublished,storyBody})
  }
  if (process.env.SITE_BROWSER==='local') {
    const { localDraftTest }=await import('./local-drafts.mjs')
    return localDraftTest({base,request,phone,bob,admin,image,storyBody})
  }
  if (process.env.SITE_BROWSER==='media') {
    const fixture={base,folder,request,phone,bob,admin,pw,secret,image,boat,forest,content,storyBody,unpublished}
    await (await import('./media.mjs')).mediaTest(fixture)
    await (await import('./privacy.mjs')).privacyTest(fixture)
    await (await import('./albums.mjs')).albumTest(fixture)
    await (await import('./music.mjs')).musicTest(fixture)
    await (await import('./video.mjs')).videoTest(fixture)
    await (await import('./map.mjs')).mapTest(fixture)
    return (await import('./timeline.mjs')).timelineTest(fixture)
  }
  const draft={title:'手机草稿',category:'life',cover:image.id,body:storyBody('划到湖中央，云影落在船头。'),owner:bob.user.id,_status:'draft'}
  await request('/api/posts?draft=true&autosave=true',bob.token,'POST',{...draft,cover:null},[400,403])
  const bad=await request('/api/posts?draft=true&autosave=true',bob.token,'POST',draft,[400,403])
  assert.ok(bad.errors)
  const create=await request('/api/posts?draft=true',phone.token,'POST',draft,201)
  const id=create.doc.id, raw='/api/posts/'+id, read='/p/'+id, cover=read+'/cover'
  const photo=media=>read+'/photos/'+media.id
  await request(photo(boat),null,'GET',undefined,404)
  const checkBrowser=async published=>{
    if(process.env.SITE_BROWSER==='1'||process.env.SITE_BROWSER==='media-editor'){
      const {browserTest}=await import('./browser.mjs')
      await browserTest({base,folder,id,password:pw,published})
    }
  }
  await checkBrowser(false)
  const author=phone.user.id
  const laptop=await login('alice@example.test',pw)
  const doc=await request(raw+'?draft=true&depth=0',laptop.token)
  assert.equal(doc.owner,author)
  assert.equal(doc.cover,image.id)
  assert.equal(doc.body.root.children[0].children[0].text,start)
  assert.equal(doc.body.root.children[1].value,boat.id)
  let phonePhoto
  if (process.env.SITE_BROWSER==='1'||process.env.SITE_BROWSER==='media-editor') {
    const mobileUploads=await request('/api/media?depth=0&where[alt][equals]='+encodeURIComponent('山脊上的光'),laptop.token)
    assert.equal(mobileUploads.totalDocs,1)
    phonePhoto=mobileUploads.docs[0]
    assert.equal(phonePhoto.alt,'山脊上的光')
    assert(doc.body.root.children.some(node=>node.type==='upload' && node.value===phonePhoto.id))
    await request(photo(phonePhoto),null,'GET',undefined,404)
  }
  await request(raw+'?draft=true',bob.token,'GET',undefined,denied)
  await request(raw+'?draft=true',bob.token,'PATCH',{title:'不可见'},denied)
  await request(raw+'?draft=true',null,'GET',undefined,denied)
  await request(read,null,'GET',undefined,404)
  await request(cover,null,'GET',undefined,404)
  const homeBefore = await request('/')
  assert(!homeBefore.includes(doc.title) && !homeBefore.includes('/p/'+id+'"'))
  assert.equal((await request('/api/posts?draft=true',bob.token)).totalDocs,0)
  assert.equal((await request('/api/media',bob.token)).totalDocs,0)
  assert.equal((await request('/api/posts/versions',laptop.token)).totalDocs>0,true)
  const versions=await request('/api/posts/versions',bob.token)
  assert.equal(versions.totalDocs,0)
  const latest=()=>request(raw+'?draft=true&depth=0',laptop.token)
  await request(raw+'?draft=true',phone.token,'PATCH',{title:'缺少版本'},428)
  await request(raw+'?draft=true&autosave=true',laptop.token,'PATCH',{updatedAt:doc.updatedAt,title:'电脑续写',body:storyBody('旅途中的湖水'),_status:'draft'})
  assert.equal((await request(raw+'?draft=true',phone.token)).title,'电脑续写')
  console.log('PASS separate sessions, drafts, isolation, autosave and versions')
  const title='在多洛米蒂，等一场晨雾'
  await request(raw,phone.token,'PATCH',{updatedAt:doc.updatedAt,_status:'published',title:'旧版不应发布'},409)
  await request(read,null,'GET',undefined,404)
  await request(raw,laptop.token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'published',title,body:storyBody('旅途中的湖水有许多种颜色，我最喜欢这片灰蓝。'),cover:image.id,category:'life'})
  const publishedHome = await request('/')
  assert(publishedHome.includes(title) && publishedHome.includes(cover) && publishedHome.includes('class="strip"'))
  assert(!publishedHome.includes('/api/media/file/') && !publishedHome.includes('alice@example.test'))
  await request(file,null,'GET',undefined,denied)
  const article=await request(read)
  assert(article.includes('旅途中的湖水')&&article.includes('林舟')&&!article.includes('alice@example.test'))
  assert(article.includes(photo(boat)) && article.includes(photo(forest)) && !article.includes('/api/media/file/'))
  assert(article.includes(boat.alt) && article.includes(forest.alt))
  for (const pic of [boat,forest]) {
    const resp=await fetch(base+photo(pic))
    assert.equal(resp.status,200)
    assert.match(resp.headers.get('cache-control'),/no-store/)
    assert.equal((await sharp(Buffer.from(await resp.arrayBuffer())).metadata()).format,'webp')
  }
  await request(photo(image),null,'GET',undefined,404)
  await request(photo(unpublished),null,'GET',undefined,404)
  if (phonePhoto) await request(photo(phonePhoto),null,'GET',undefined,404)
  await checkBrowser(true)
  assert(bytes.equals(await request(cover)))
  const changed=content('不应公开的内容')
  changed.root.children.push(uploadNode(unpublished))
  await request(raw+'?draft=true',phone.token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'draft',title:'未发布修改',category:'travel',cover:null,body:changed})
  assert(bytes.equals(await request(cover)))
  const previewURL=cover+'?thumb=1'
  const preview=await fetch(base+previewURL)
  assert.equal(preview.status,200)
  assert.match(preview.headers.get('cache-control'),/private, no-store/)
  const small=Buffer.from(await preview.arrayBuffer())
  const meta=await sharp(small).metadata()
  assert.equal(meta.format,'webp')
  assert(Math.max(meta.width,meta.height)<=720)
  assert((await request('/')).includes(cover))
  await request(raw+'?draft=true',phone.token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'draft',cover:unpublished.id})
  for (const path of ['/', '/?category=life', '/?category=travel']) {
    const html = await request(path)
    assert.equal(html.includes(title), !path.endsWith('travel'))
    assert.equal(html.includes(cover), !path.endsWith('travel'))
    assert(!/未发布修改|不应公开的内容|仅在草稿中出现的海滩|\/api\/media\/file\//.test(html))
  }
  await request(photo(unpublished),null,'GET',undefined,404)
  for (const pic of [boat,forest]) await request(photo(pic))
  assert(!((await request(read)).includes(unpublished.alt)))
  console.log('PASS two inline photos and draft-only photos stay private')
  const old=await request(read)
  assert(!old.includes('未发布修改')&&old.includes(title))
  assert(bytes.equals(await request(cover)))
  const foreign=await request('/api/posts?draft=true',bob.token,'POST',
    {title:'另一位作者的草稿',category:'life',body:content('测试'),_status:'draft'},201)
  await request('/api/posts/'+foreign.doc.id+'?draft=true',admin.token,'PATCH',
    {updatedAt:foreign.doc.updatedAt,body:storyBody('不能把其他作者的图片放入这篇文章')},403)
  await request(raw,admin.token,'PATCH',{updatedAt:doc.updatedAt,_status:'draft'},409)
  await request(cover)
  const replacement=content('新版本只保留一张照片。')
  replacement.root.children.push(uploadNode(unpublished))
  await request(raw,laptop.token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'published',title,category:'travel',cover:unpublished.id,body:replacement})
  for (const pic of [boat,forest]) await request(photo(pic),null,'GET',undefined,404)
  assert((await request(photo(unpublished))).equals(await request(cover)))
  assert(!bytes.equals(await request(cover)))
  assert(!small.equals(await request(previewURL)))
  assert(!(await request('/?category=life')).includes(title))
  assert((await request('/?category=travel')).includes(title))
  console.log('PASS republish replaces public images and category')
  await request(raw,admin.token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'draft',owner:bob.user.id})
  await request(read,null,'GET',undefined,404)
  await request(cover,null,'GET',undefined,404)
  await request(previewURL,null,'GET',undefined,404)
  for (const pic of [boat,forest,unpublished]) await request(photo(pic),null,'GET',undefined,404)
  assert.equal((await request(raw+'?draft=true&depth=0',admin.token)).owner,author)
  for (const path of ['/', '/?category=life','/?category=travel']) {
    const html = await request(path)
    assert(!html.includes(title) && !html.includes(cover) && !html.includes('未发布修改'))
  }
  await request(file,null,'GET',undefined,denied)
  console.log('PASS publish, unpublished edits, unpublish, cover removal, admin edit')
  const revision=(await latest()).updatedAt
  const race=await Promise.all([phone,laptop].map((session,i)=>request(raw+'?draft=true&autosave=true',
    session.token,'PATCH',{updatedAt:revision,title:'设备'+i,_status:'draft'},[200,409])))
  assert.equal(race.filter(r=>r.doc).length,1)
  assert.equal((await latest()).title,race.find(r=>r.doc).doc.title)
  const sameBase=await latest()
  const mixed=await Promise.all([phone,admin].map((session,i)=>request(raw+(i?'?draft=true&autosave=true':''),
    session.token,'PATCH',{updatedAt:sameBase.updatedAt,title:'混合写入'+i,_status:i?'draft':'published'},[200,409])))
  assert.equal(mixed.filter(r=>r.doc).length,1)
  const winner=mixed.find(r=>r.doc).doc
  assert.equal((await latest()).title,winner.title)
  await request(raw+'?draft=true&autosave=true',laptop.token,'PATCH',
    {updatedAt:sameBase.updatedAt,title:'延迟到达的自动保存',_status:'draft'},409)
  assert.equal((await latest()).updatedAt,winner.updatedAt)
  console.log('PASS concurrent edits: one winner, stale publish, unpublish and delayed autosave rejected')
  if (['1','sync','consistency','media-editor'].includes(process.env.SITE_BROWSER)) {
    const { audio }=await import('./music.mjs')
    fs.mkdirSync(folder+'/sync')
    const clip=await fetch(base+'/studio-audio',{method:'POST',headers:{authorization:'JWT '+phone.token,origin:base,
      'content-type':'application/octet-stream','x-audio-format':'mp3','x-writer':String(author)},body:audio(folder+'/sync','mp3')})
    assert.equal(clip.status,201)
    const {doc:track}=await request('/api/music?depth=0',phone.token,'POST',
      {title:'同步试音',sourceKey:(await clip.json()).key,visibility:'public',_status:'published'},201)
    const fresh=await request('/api/posts?draft=true',phone.token,'POST',
      {title:'周末，在山里走走',body:content('沿着山路上行，风吹过树梢。'),category:'life',soundtrack:track.id,_status:'draft'},201)
    const { syncTest }=await import('./sync.mjs')
    const route='/api/posts/'+fresh.doc.id
    const current=()=>request(route+'?draft=true&depth=0',laptop.token)
    const laptopEdit=async()=>request(route+'?draft=true',laptop.token,'PATCH',
      {updatedAt:(await current()).updatedAt,title:'电脑保存的版本',_status:'draft'})
    const otherCopy=await fetch(base+'/api/posts?draft=true',{
      method:'POST',headers:{authorization:'JWT '+bob.token,'Content-Type':'application/json',
        'X-Writer':String(bob.user.id),'X-Copy-Post':String(fresh.doc.id)},
      body:JSON.stringify({title:'无权另存',_status:'draft',body:content('拒绝跨作者副本')}),
    })
    assert.equal(otherCopy.status,403)
    const withdrawTrack=()=>request('/api/music/'+track.id,phone.token,'PATCH',{updatedAt:track.updatedAt,_status:'draft'})
    const fullDraft=async()=>{
      const tiny=await sharp({create:{width:8,height:8,channels:3,background:'#889999'}}).png().toBuffer()
      const body=content('测试封面去重和上传限制')
      body.root.children.push(uploadNode(image))
      for(let i=0;i<76;i++){
        const form=new FormData()
        form.append('_payload','{}')
        form.append('file',new Blob([tiny],{type:'image/png'}),'frame-'+i+'.png')
        body.root.children.push(uploadNode((await request('/api/media',phone.token,'POST',form,201)).doc))
      }
      const {doc}=await request('/api/posts?draft=true&depth=0',phone.token,'POST',
        {title:'多图手记',body,cover:image.id,_status:'draft'},201)
      const readFull=()=>request('/api/posts/'+doc.id+'?draft=true&depth=0',phone.token)
      return {fullID:doc.id,readFull}
    }
    const copyID=await syncTest({base,folder,id:fresh.doc.id,password:pw,current,laptopEdit,track,withdrawTrack,fullDraft})
    const copy=await request('/api/posts/'+copyID+'?draft=true&depth=0',phone.token)
    assert.equal(copy.title,'副本 · 手机上还没写完')
    assert.equal(copy.owner,author)
    assert.equal(copy.soundtrack,track.id)
    assert.equal(copy.visibility,'private')
    assert.equal(copy._status,'draft')
    assert.equal(copy.commentsEnabled,false)
    assert.equal(copy.likesEnabled,false)
    assert.equal(copy.body.root.children.filter(n=>n.type==='upload').length,4)
    const original=await current()
    assert.equal(original.title,'电脑保存的版本')
    assert.deepEqual(copy.body.root.children.slice(0,original.body.root.children.length),original.body.root.children)
    await request('/p/'+copyID,null,'GET',undefined,404)
    await request('/api/posts/'+copyID+'?draft=true',bob.token,'GET',undefined,denied)
    console.log('PASS conflict copy remains private')
  }
  if (process.env.SITE_BROWSER==='media-editor') return
  if (['1','reader'].includes(process.env.SITE_BROWSER)) {
    const { frontTest } = await import('./front.mjs')
    const publish = async fields => (await request('/api/posts',phone.token,'POST',{...fields,_status:'published'},201)).doc.id
    await frontTest({ base, folder, addImage, content, uploadNode, publish, request })
  }
  if (['1','format'].includes(process.env.SITE_BROWSER)) {
    const { formatTest }=await import('./format.mjs')
    await formatTest({base,folder,token:phone.token,password:pw,request,content,uploadNode,images:[boat,forest,image]})
  }
  const { privacyTest } = await import('./privacy.mjs')
  await privacyTest({base,folder,request,phone,bob,admin,pw,image,boat,storyBody,secret})
  const { commentTest } = await import('./comments.mjs')
  await commentTest({base,folder,request,phone,bob,admin,pw,content,secret})
  const { likeTest } = await import('./likes.mjs')
  await likeTest({base,folder,request,phone,bob,admin,content,secret,testSecret:siteSecret(common.PAYLOAD_SECRET,folder)})
  const { guestbookTest } = await import('./guestbook.mjs')
  await guestbookTest({base,folder,request,phone,bob,admin,adminPassword,pw,login})
  if (process.env.SITE_BROWSER==='consistency') return
  const { albumTest } = await import('./albums.mjs')
  await albumTest({base,request,phone,bob,admin,pw,secret,image,boat,forest,content})
  const {musicTest}=await import('./music.mjs')
  await musicTest({base,folder,request,phone,bob,admin,pw,image,content,secret})
  if(['1','video','api'].includes(process.env.SITE_BROWSER)){
    const {videoTest}=await import('./video.mjs')
    await videoTest({base,folder,request,phone,bob,admin,pw,image,content,secret})
  }
  if(['1','map','api'].includes(process.env.SITE_BROWSER)){
    const {mapTest}=await import('./map.mjs')
    await mapTest({base,request,phone,bob,admin,pw,content,image,secret})
  }
  if(['1','timeline','api'].includes(process.env.SITE_BROWSER)){
    const {timelineTest}=await import('./timeline.mjs')
    await timelineTest({base,request,phone,bob,admin,pw,content,image,secret})
  }
}
