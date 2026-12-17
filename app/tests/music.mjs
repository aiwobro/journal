import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import {createRequire} from 'node:module'

export function audio(folder,kind) {
  const target=folder+'/sound.'+kind
  const result=spawnSync('ffmpeg',['-v','error','-nostdin','-threads','1','-filter_threads','1','-f','lavfi',
    '-i','sine=frequency=330:duration=75','-map_metadata','-1','-metadata','title=SecretSoundTag','-metadata','artist=PrivateArtist',
    '-threads','1','-b:a','96k','-fs','1800000','-n',target],{timeout:12000,killSignal:'SIGKILL'})
  assert.equal(result.status,0)
  return fs.readFileSync(target)
}

export async function musicTest({base,folder,request,phone,bob,admin,pw,image,content,secret}) {
  const token=phone.token,owner=phone.user.id, auth={authorization:'JWT '+token}
  const files={}
  const upload=async (body,kind,status)=>{
    const response=await fetch(base+'/studio-audio',{method:'POST',headers:{...auth,origin:base,
      'content-type':'application/octet-stream','x-audio-format':kind,'x-writer':String(owner)},body})
    assert.equal(response.status,status,'upload '+kind)
    return response.json()
  }
  for(const kind of ['mp3','m4a','aac']){
    const data=audio(folder,kind)
    const clip=await upload(data,kind,201)
    assert(clip.seconds>74 && clip.seconds<76)
    files[kind]=clip
    const url=base+'/studio-audio?owner='+owner+'&key='+clip.key
    for(const headers of [{},{authorization:'JWT '+bob.token}]) {
      for(const suffix of ['','&listen=1','&tags=1'])for(const method of ['GET','HEAD']){
        const denied=await fetch(url+suffix,{headers:{...headers,range:'bytes=0-1'},method})
        assert.equal(denied.status,404)
        assert.match(denied.headers.get('cache-control'),/private, no-store/)
        for(const key of ['content-range','content-disposition','accept-ranges','x-audio-bytes'])assert(!denied.headers.has(key))
      }
    }
    const tags=Buffer.from(await (await fetch(url+'&tags=1',{headers:auth})).arrayBuffer())
    const publicBytes=Buffer.from(await (await fetch(url+'&listen=1',{headers:auth})).arrayBuffer())
    if(kind!=='aac'){
      assert(data.includes('SecretSoundTag'))
      assert(tags.includes('SecretSoundTag')&&tags.includes('PrivateArtist'))
      assert(!publicBytes.includes('SecretSoundTag') && !publicBytes.includes('PrivateArtist'))
    }
  }
  await upload(Buffer.from('ID3-not-a-song'),'mp3',422)
  await upload(Buffer.alloc(8192),'mp3',422)
  await upload(fs.readFileSync(folder+'/sound.m4a'),'mp3',422)
  await upload(Buffer.from('FLAC'),'flac',415)
  await upload(Buffer.alloc(30*1024**2+1),'mp3',413)
  console.log('PASS MP3, M4A, AAC, private tags vs stream, unsupported, invalid, disguised, oversize')
  const title='山湖远音',fields={title,sourceKey:files.mp3.key,cover:image.id,artist:'试音',summary:'雾里听风'}
  const create=async(data,writer=token,status=201)=>(await request('/api/music?depth=0&draft=true',writer,'POST',{...data,_status:'draft'},status)).doc
  await create({title,sourceKey:files.mp3.key},bob.token,403)
  await request('/api/music',token,'POST',{title,_status:'published'},400)
  const doc=await create({...fields,owner:bob.user.id,seconds:1})
  assert.equal(doc.owner,owner);assert.equal(doc.visibility,'private');assert(doc.seconds>74)
  const raw='/api/music/'+doc.id,url='/music/'+doc.id
  const latest=()=>request(raw+'?draft=true&depth=0',token)
  const update=async (patch,draft=false,status=200)=>request(raw+(draft?'?draft=true':''),token,'PATCH',
    {updatedAt:(await latest()).updatedAt,_status:draft?'draft':'published',...patch},status)
  const stream=(headers={},method='GET',suffix='')=>fetch(base+url+'/stream'+suffix,{headers,method})
  const hidden=async(cookie='')=>{
    for(const method of ['GET','HEAD'])for(const range of ['bytes=0-1','bytes=800-2']){
      const res=await stream({cookie,range},method)
      assert.equal(res.status,404);assert(!res.headers.has('content-range'));assert(!res.headers.has('accept-ranges'));assert(!res.headers.has('x-audio-bytes'))
      assert.match(res.headers.get('cache-control'),/no-store/)
    }
    assert.equal((await fetch(base+url+'/cover',{headers:{cookie}})).status,404)
    assert(!(await request('/music')).includes(title))
  }
  await hidden()
  await request(url,token,'GET',undefined,404)
  await request(raw+'?draft=true',bob.token,'GET',undefined,[403,404])
  await request(raw,token,'PATCH',{title},428)
  await update({});await hidden()
  for(const writer of [admin.token,token]){
    assert((await request(url,writer)).includes(title))
    assert.equal((await stream({authorization:'JWT '+writer},'HEAD')).status,200)
  }
  await update({updatedAt:doc.updatedAt},false,409)
  await update({visibility:'public'})
  const listed=await request('/music')
  assert(listed.includes(title)&&!listed.includes(files.mp3.key)&&!listed.includes('SecretSoundTag'))
  assert((await request(url+'/cover')).length>100)
  const first=await stream()
  const bytes=Buffer.from(await first.arrayBuffer())
  assert.equal(first.headers.get('content-type'),'audio/mpeg')
  assert(!bytes.includes('SecretSoundTag'))
  for(const [range,start,end] of [['0-1',0,2],['104-899',104,900],['-25',bytes.length-25,bytes.length],['1000-',1000,bytes.length]]){
    const res=await stream({range:'bytes='+range})
    assert.equal(res.status,206)
    assert.equal(res.headers.get('content-range'),'bytes '+start+'-'+(end-1)+'/'+bytes.length)
    assert(bytes.subarray(start,end).equals(Buffer.from(await res.arrayBuffer())))
  }
  assert.equal((await stream({range:'bytes=4-2'})).status,416)
  const head=await stream({},'HEAD')
  assert.equal(head.status,200)
  assert.equal(head.body,null)
  assert.equal(head.headers.get('accept-ranges'),'bytes')
  // The App Router intentionally filters Content-Length. Check the exact
  // object length over HTTP as well as the unfiltered Response in the unit suite.
  assert.equal(head.headers.get('content-length')??head.headers.get('x-audio-bytes'),String(bytes.length))
  const original=(await request(raw,token)).updatedAt
  await update({title:'保密草稿',sourceKey:files.m4a.key},true)
  assert((await request(url)).includes(title));assert.equal((await stream({},'HEAD')).headers.get('content-type'),'audio/mpeg')
  await update({title,sourceKey:files.m4a.key})
  assert.equal((await stream({},'HEAD','?v='+encodeURIComponent(original))).status,404)
  assert.equal((await stream({},'HEAD')).headers.get('content-type'),'audio/mp4')
  await update({sourceKey:files.mp3.key})
  const article={title:'音符随手记',soundtrack:doc.id,body:content('一路向北。'),_status:'published'}
  await request('/api/posts',bob.token,'POST',article,403)
  const post=(await request('/api/posts',token,'POST',article,201)).doc
  const album=(await request('/api/albums',token,'POST',{...article,visibility:'public',photos:[{id:image.id}]},201)).doc
  const p='/p/'+post.id,a='/albums/'+album.id
  for(const u of [p,a])assert((await request(u)).includes(title))
  await request('/api/posts/'+post.id,token,'PATCH',{updatedAt:post.updatedAt,soundtrack:null,_status:'published'})
  assert(!(await request(p)).includes(title))
  assert((await request(a)).includes(title))
  console.log('PASS music ownership, versions, cover, Range, soundtrack reuse, removal and isolation')
  const password=secret()
  await update({visibility:'password',newReadingPassword:password})
  await hidden()
  assert(!(await request(a)).includes(title))
  await request('/api/posts',token,'POST',article,403)
  for(const headers of [{},{RSC:'1'}]){
    const locked=await (await fetch(base+url,{headers})).text()
    for(const text of [title,fields.artist,fields.summary,fields.sourceKey,'readingDigest',url+'/stream']) assert(!locked.includes(text))
  }
  const exchange=async (action,status,writer)=>{
    const r=await fetch(base+url+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json',...writer?{authorization:'JWT '+writer}:{}},body:JSON.stringify(action)})
    assert.equal(r.status,status)
    if(status!==200)return
    if(action.action==='share')return (await r.json()).key
    const c=r.headers.get('set-cookie')
    assert(c.includes('Path='+url+';') && c.startsWith('sw-music-') && c.includes('HttpOnly'))
    return c.split(';')[0]
  }
  const pass=await exchange({action:'password',password},200)
  assert.equal((await stream({cookie:pass,range:'bytes=0-1'})).status,206)
  assert.equal((await fetch(base+url+'/cover',{headers:{cookie:pass}})).status,200)
  await update({visibility:'link'});await hidden(pass)
  await exchange({action:'share'},404,bob.token)
  const key=await exchange({action:'share'},200,token)
  const cookie=await exchange({action:'invite',key},200)
  assert.equal((await stream({cookie},'HEAD')).status,200)
  await update({title});await hidden(cookie)
  await exchange({action:'invite',key},404)
  await update({_status:'draft'});await hidden()
  assert.equal((await stream(auth,'HEAD')).status,404)
  console.log('PASS password, invitation, grant rotation, protected listing, soundtrack withdrawal, unpublish')
  if (!['1','music'].includes(process.env.SITE_BROWSER)) return
  await update({visibility:'public'})
  const draft=await create({title:'手机上传的音乐'})
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage','--disable-audio-output']})
  const errors=[]
  async function open(width,writer=false){
    const page=await browser.newPage({viewport:{width,height:840},isMobile:width<=390,hasTouch:width<=390,
      reducedMotion:'reduce',colorScheme:width===390?'dark':'light',locale:'zh-CN'})
    page.setDefaultTimeout(16000)
    page.on('pageerror',e=>errors.push(e.name))
    if(writer){
      await page.goto(base+'/admin/login')
      await page.fill('input[type=email]','alice@example.test')
      await page.fill('input[type=password]',pw)
      await page.press('input[type=password]','Enter')
      await page.waitForURL(base+'/admin')
      await page.goto(base+'/admin/collections/music/'+draft.id)
      await page.getByLabel('上传音乐').waitFor()
    }
    return page
  }
  try{
    const mobile=await open(390,true)
    await mobile.getByLabel('上传音乐').setInputFiles(folder+'/sound.mp3')
    await mobile.getByText('下载私有元数据').waitFor()
    const current=()=>request('/api/music/'+draft.id+'?draft=true&depth=0',token)
    for(let i=0;i<60 && !(await current()).sourceKey;i++) await mobile.waitForTimeout(300)
    assert((await current()).sourceKey)
    await mobile.close()
    const desk=await open(1366,true)
    await desk.getByText('下载私有元数据').waitFor()
    await desk.getByText('从音频库选择').click()
    await desk.getByText(/选用 ·/).first().waitFor()
    await desk.close()
    console.log('PASS phone upload, autosave, desktop audio library and private metadata')
    for(const width of [320,390,1366]){
      const page=await open(width)
      let count=0,media=0
      page.on('request',r=>{if(r.isNavigationRequest())count++;if(r.url().includes('/stream'))media++})
      await page.goto(base+'/music')
      await page.locator('.trackStart').waitFor()
      assert.equal(media,0)
      await page.locator('.trackStart').click()
      await page.waitForFunction(()=>document.querySelector('.musicDock audio')?.currentTime>0.1)
      const audio=await page.locator('.musicDock audio').elementHandle()
      await page.getByRole('button',{name:'展开',exact:true}).click()
      await page.getByLabel('播放进度').press('ArrowRight')
      await page.getByRole('button',{name:'收起',exact:true}).click()
      const before=count
      const follow=async(label,heading)=>{
        if(width<=390)await page.getByLabel('打开导航').click()
        await page.locator('#navigation').getByText(label,{exact:true}).click()
        await page.locator('main h1').filter({hasText:heading}).waitFor()
        assert(await page.evaluate(a=>a===document.querySelector('.musicDock audio') && !a.paused,audio))
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      }
      await follow('足迹','山外足迹')
      await follow('时光','山外时光')
      await follow('相册','摄影相册')
      await follow('生活手记','生活手记')
      await follow('旅行手记','旅行手记')
      await follow('首页','山川湖海')
      await page.goBack()
      await page.locator('h1').filter({hasText:'旅行手记'}).waitFor()
      await page.goForward()
      await page.locator('h1').filter({hasText:'山川湖海'}).waitFor()
      assert.equal(count,before)
      assert(await page.evaluate(a=>!a.paused && a.currentTime>0.5,audio))
      await page.getByLabel('关闭播放器').click()
      await page.waitForFunction(a=>a.paused && !a.getAttribute('src'),audio)
      await page.close()
      console.log('PASS music no preload, persistent playback, navigation and history, close',width)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
