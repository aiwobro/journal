import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'

function footage(folder,kind){
  const file=folder+'/'+kind+'.mov'
  const avc=kind==='avc'
  const args=['-v','error','-filter_threads','1','-threads','1']
  if(kind==='rotate')args.push('-display_rotation:v:0','90','-i',folder+'/avc.mov','-c','copy')
  else{
    args.push('-f','lavfi','-i','testsrc2=size=640x360:rate=24:duration='+(avc?10:3))
    if(avc)args.push('-f','lavfi','-i','sine=sample_rate=48000:duration=10','-c:a','aac')
    if(kind==='hevc')args.push('-c:v','libx265','-tune','zerolatency','-x265-params','pools=none:frame-threads=1:log-level=error','-tag:v','hvc1')
    else args.push('-c:v',avc?'libx264':'mpeg4','-b:v','3M')
    args.push('-threads:v','1','-preset','ultrafast','-pix_fmt','yuv420p')
  }
  execFileSync('/usr/bin/ffmpeg',[...args,'-metadata','title=V63PrivateTitle','-metadata','location=+12.1234+012.3456/',file],{timeout:25000})
  return readFileSync(file)
}
const digest=data=>createHash('sha256').update(data).digest('hex')
const chunk=2*1024**2
export async function videoTest({base,folder,request,phone,bob,admin,pw,content,secret,image}){
  console.log('Video schema fixture:',folder.split('/').at(-1))
  const token=phone.token,owner=phone.user.id
  const auth={authorization:'JWT '+token}
  const studio=base+'/studio-video'
  const data=footage(folder,'avc')
  assert(data.length>chunk&&data.includes('V63PrivateTitle'))
  function plan(input){
    const parts=[]
    for(let n=0;n<input.length;n+=chunk)parts.push(input.subarray(n,n+chunk))
    const hashes=parts.map(digest).join('')
    const key=digest(input.length+':'+hashes)
    async function send(action,body,status=200,headers={}){
      const r=await fetch(studio+'?action='+action,{method:'POST',body,headers:{origin:base,...auth,'x-writer':String(owner),
        'content-type':'application/octet-stream','x-video-size':String(input.length),'x-video-key':key,...headers}})
      assert.equal(r.status,status,'video '+action+' got '+r.status+' expected '+status)
      return r.json()
    }
    const start=()=>send('start',hashes)
    async function upload(status=201){
      const state=await start()
      for(let n=state.next;n<parts.length;n++)await send('chunk&index='+n,parts[n])
      return send('finish','',status)
    }
    return {parts,hashes,key,send,start,upload}
  }
  const task=plan(data)
  await task.send('start',task.hashes,413,{'x-video-size':String(300*1024**2+1)})
  await task.send('start',task.hashes,403,{origin:'https://other.example'})
  await task.send('start',task.hashes,403,{'x-writer':String(bob.user.id)})
  assert.equal((await task.start()).next,0)
  await task.send('chunk&index=1',task.parts[1],409)
  await task.send('chunk&index=0',Buffer.alloc(chunk),422)
  assert.equal((await task.send('chunk&index=0',task.parts[0])).next,1)
  assert.equal((await task.start()).next,1)
  const privateURL=studio+'?owner='+owner+'&key='+task.key
  for(const method of ['GET','HEAD'])for(const part of ['original','play','poster']){
    const unfinished=await fetch(privateURL+'&'+part+'=1',{method,headers:{...auth,range:'bytes=0-1'}})
    assert.equal(unfinished.status,404)
    assert(!unfinished.headers.has('content-range')&&!unfinished.headers.has('x-video-bytes'))
  }
  const avc=await task.upload()
  assert.equal(avc.key,task.key);assert(avc.audio&&!avc.converted&&avc.width===640)
  assert.equal((await task.send('start',task.hashes,201)).key,avc.key)
  const original=await fetch(privateURL+'&original=1',{headers:auth})
  assert.match(original.headers.get('content-disposition'),/attachment/)
  const partial=await fetch(privateURL+'&original=1',{headers:{...auth,range:'bytes=10-99'}})
  assert.equal(partial.status,206)
  assert(data.subarray(10,100).equals(Buffer.from(await partial.arrayBuffer())))
  assert(data.equals(Buffer.from(await original.arrayBuffer())))
  for(const suffix of ['','&original=1','&poster=1','&play=1']){
    for(const method of ['HEAD','GET'])for(const headers of [{},{authorization:'JWT '+bob.token}]){
      const r=await fetch(privateURL+suffix,{method,headers})
      assert.equal(r.status,404);assert(!r.headers.has('x-video-bytes'))
    }
  }
  assert.equal((await fetch(privateURL+'&original=1',{method:'HEAD',headers:{authorization:'JWT '+admin.token}})).status,200)
  const tooLong=folder+'/over-five.mov'
  execFileSync('ffmpeg',['-v','error','-filter_threads','1','-f','lavfi','-i','color=s=64x64:r=1:d=301',
    '-c:v','libx264','-preset','ultrafast','-threads','1',tooLong],{timeout:12000})
  await plan(readFileSync(tooLong)).upload(422)
  const lockedImport=spawn('/usr/bin/python3',['-IB','-c',[
    'import os,fcntl,sys,signal','signal.alarm(25)','fd=os.open(sys.argv[1],os.O_DIRECTORY)',
    'fcntl.flock(fd,fcntl.LOCK_EX)','print(1,flush=True)','sys.stdin.read()'].join(';'),folder])
  const closed=once(lockedImport,'close')
  try{
    await once(lockedImport.stdout,'data')
    await task.send('finish','',503)
    const audio=await fetch(base+'/studio-audio',{method:'POST',headers:{...auth,origin:base,
      'content-type':'application/octet-stream','x-audio-format':'mp3','x-writer':String(owner)},body:Buffer.from('ID3')})
    assert.equal(audio.status,503)
  }finally{lockedImport.stdin.end();await closed}
  console.log('PASS over five minutes rejected; audio and video import respect the same active processing lock')
  await plan(Buffer.from('fake.mp4')).upload(422)
  await plan(data.subarray(0,30000)).upload(422)
  await plan(footage(folder,'unsupported')).upload(422)
  const hevc=await plan(footage(folder,'hevc')).upload()
  assert(hevc.converted&&!hevc.audio&&hevc.sourceCodec==='hevc'&&hevc.codec==='h264')
  const rotated=await plan(footage(folder,'rotate')).upload()
  assert.equal(rotated.width,360);assert.equal(rotated.height,640)
  console.log('PASS video chunk digest, order, resume, idempotence, private original, invalid input, AVC, HEVC, silent and rotated')
  const title='湖岸影记专属标题',fields={title,sourceKey:avc.key,place:'北岸秘密地点',artist:'测试摄影者',summary:'清晨与鸟鸣'}
  const create=async(patch,writer=token,status=201)=>(await request('/api/videos?depth=0&draft=true',writer,'POST',{...patch,_status:'draft'},status)).doc
  await create(fields,bob.token,403)
  await request('/api/videos',token,'POST',{title,_status:'published'},400)
  const doc=await create({...fields,owner:bob.user.id,seconds:55})
  assert.equal(doc.owner,owner);assert.equal(doc.visibility,'private');assert(doc.seconds<11)
  const url='/videos/'+doc.id,raw='/api/videos/'+doc.id
  const latest=()=>request(raw+'?draft=true&depth=0',token)
  const update=async(patch,draft=false)=> (await request(raw+(draft?'?draft=true':''),token,'PATCH',{
    updatedAt:(await latest()).updatedAt,_status:draft?'draft':'published',...patch})).doc
  const asset=(part,version,headers={},method='GET')=>fetch(base+url+'/'+part+'?v='+encodeURIComponent(version),{headers,method})
  async function hidden(version,cookie=''){
    for(const method of ['GET','HEAD'])for(const part of ['stream','cover'])for(const range of ['bytes=0-1','bytes=100-1']){
      const r=await asset(part,version,{cookie,range},method)
      assert.equal(r.status,404)
      for(const name of ['x-video-bytes','content-range','content-type','accept-ranges'])assert(!r.headers.has(name))
    }
    assert(!(await request('/videos')).includes(title))
  }
  await hidden(doc.updatedAt)
  await request(url,null,'GET',undefined,404)
  const privateWork=await update({})
  await hidden(privateWork.updatedAt)
  assert.equal((await asset('stream',privateWork.updatedAt,auth,'HEAD')).status,200)
  await request(raw,token,'PATCH',{title},428)
  await request(raw,token,'PATCH',{updatedAt:doc.updatedAt,title},409)
  const first=await update({visibility:'public'})
  assert((await request('/videos')).includes(title))
  const html=await request(url)
  assert(html.includes(title)&&!html.includes(avc.key)&&!html.includes('V63PrivateTitle'))
  const head=await asset('stream',first.updatedAt,{},'HEAD')
  assert.equal(head.headers.get('x-video-bytes'),String(avc.bytes))
  const stream=await asset('stream',first.updatedAt)
  const bytes=Buffer.from(await stream.arrayBuffer())
  assert.equal(bytes.length,avc.bytes);assert(!bytes.includes('V63PrivateTitle')&&!bytes.includes('+12.1234'))
  for(const [range,start,end] of [['0-1',0,2],['-39',bytes.length-39,bytes.length],['145-',145,bytes.length]]){
    const r=await asset('stream',first.updatedAt,{range:'bytes='+range})
    assert.equal(r.status,206);assert.match(r.headers.get('cache-control'),/no-store/)
    assert(bytes.subarray(start,end).equals(Buffer.from(await r.arrayBuffer())))
  }
  assert.equal((await asset('stream',first.updatedAt,{range:'bytes=8-2'})).status,416)
  assert.equal((await asset('cover',first.updatedAt)).headers.get('content-type'),'image/jpeg')
  assert.equal((await fetch(base+url+'/cover?thumb=1&v='+encodeURIComponent(first.updatedAt))).status,200)
  await update({sourceKey:hevc.key,title:'未发布的短片变化'},true)
  assert((await request(url)).includes(title));assert.equal((await asset('stream',first.updatedAt,{},'HEAD')).status,200)
  const publicWork=await update({...fields,cover:image.id})
  assert.equal((await asset('stream',first.updatedAt,{},'HEAD')).status,404)
  assert.equal((await asset('cover',publicWork.updatedAt)).headers.get('content-type'),'image/webp')
  const body=content('傍晚，最后一班渡船。')
  body.root.children.push({type:'block',version:2,format:'',fields:{id:randomBytes(12).toString('hex'),blockType:'film',video:doc.id}})
  const article={title:'旅途中的微电影',body,category:'travel',_status:'published'}
  await request('/api/posts',bob.token,'POST',article,403)
  const post=(await request('/api/posts',token,'POST',article,201)).doc
  assert((await request('/p/'+post.id)).includes(title))
  console.log('PASS video default private, roles, versions, Range, covers and authorized embed')
  async function exchange(input,writer,status=200){
    const r=await fetch(base+url+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json',
      ...(writer?{authorization:'JWT '+writer}:{})},body:JSON.stringify(input)})
    assert.equal(r.status,status)
    if(!r.ok)return
    if(input.action==='share')return (await r.json()).key
    const c=r.headers.get('set-cookie')
    assert(c.startsWith('sw-video-')&&c.includes('Path='+url+';')&&c.includes('HttpOnly'))
    return c.split(';')[0]
  }
  const password=secret(),locked=await update({visibility:'password',newReadingPassword:password})
  await hidden(locked.updatedAt)
  assert(!(await request('/p/'+post.id)).includes(title))
  await request('/api/posts',token,'POST',article,403)
  for(const headers of [{},{RSC:'1'}]){
    const text=await (await fetch(base+url,{headers})).text()
    for(const part of Object.values(fields))assert(!text.includes(part))
  }
  const cookie=await exchange({action:'password',password})
  assert.equal((await asset('stream',locked.updatedAt,{cookie,range:'bytes=0-1'})).status,206)
  assert.equal((await asset('cover',locked.updatedAt,{cookie})).status,200)
  const link=await update({visibility:'link'})
  await hidden(link.updatedAt,cookie)
  await exchange({action:'share'},bob.token,404)
  const key=await exchange({action:'share'},token)
  const grant=await exchange({action:'invite',key})
  assert.equal((await asset('stream',link.updatedAt,{cookie:grant},'HEAD')).status,200)
  await hidden((await update({title})).updatedAt,grant)
  await exchange({action:'invite',key},null,404)
  await update({_status:'draft'})
  assert.equal((await asset('stream',link.updatedAt,auth,'HEAD')).status,404)
  await update({visibility:'public',cover:null})
  await request('/api/posts/'+post.id,token,'PATCH',{updatedAt:post.updatedAt,body:content('已移除引用'),_status:'published'})
  assert(!(await request('/p/'+post.id)).includes(title))
  assert((await request(url)).includes(title))
  console.log('PASS independent video password, link, republication, withdrawal, removal and reuse')
  if(!['1','video'].includes(process.env.SITE_BROWSER))return
  const sounds=await request('/studio-audio?owner='+owner,token)
  const song=sounds.docs.find(s=>s.format==='mp3')
  const track=(await request('/api/music',token,'POST',{title:'影片间奏',visibility:'public',sourceKey:song.key,_status:'published'},201)).doc
  const embedded=(await request('/api/posts',token,'POST',{...article,soundtrack:track.id},201)).doc
  const draft=await create({title:'手机的竖片'})
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage','--disable-audio-output']})
  const errors=[]
  async function open(width,writer=false){
    const page=await browser.newPage({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500,
      colorScheme:width===320?'dark':'light',locale:'zh-CN',reducedMotion:'reduce'})
    page.setDefaultTimeout(22000)
    page.on('pageerror',e=>errors.push(e.name))
    if(writer){
      await page.goto(base+'/admin/login')
      await page.fill('input[type=email]','alice@example.test')
      await page.fill('input[type=password]',pw)
      await page.press('input[type=password]','Enter')
      await page.waitForURL(base+'/admin')
      await page.goto(base+'/admin/collections/videos/'+draft.id)
      await page.getByLabel('上传视频').waitFor()
    }
    return page
  }
  try{
    const mobile=await open(390,true)
    const fresh=folder+'/mobile.mov'
    execFileSync('ffmpeg',['-v','error','-threads','1','-i',folder+'/rotate.mov','-c','copy','-metadata','title=Mobile',fresh])
    let failed=false,firstParts=0,paused=false
    const held=Promise.withResolvers()
    await mobile.route('**/studio-video?action=chunk*',route=>{
      if(route.request().url().endsWith('index=0'))firstParts++
      if(route.request().url().endsWith('index=1')){
        if(!paused){paused=true;held.resolve(route);return}
        if(!failed){failed=true;return route.abort()}
      }
      return route.continue()
    })
    const uploading=mobile.waitForRequest(r=>r.url().includes('action=chunk&index=1'))
    await mobile.getByLabel('上传视频').setInputFiles(fresh)
    await uploading
    await mobile.getByText('暂停 / 取消上传').click()
    await mobile.getByText(/已停止。/).waitFor()
    await (await held.promise).abort()
    await mobile.getByLabel('上传视频').setInputFiles(fresh)
    await mobile.getByText(/网络中断/).waitFor()
    await mobile.getByText('重试 / 继续上传').click()
    await mobile.getByText('下载私有原片（含原始元数据）').waitFor()
    assert(failed&&firstParts===1)
    const saved=()=>request('/api/videos/'+draft.id+'?draft=true&depth=0',token)
    for(let i=0;i<60&&!(await saved()).sourceKey;i++)await mobile.waitForTimeout(300)
    assert((await saved()).sourceKey)
    await mobile.close()
    const desktop=await open(1366,true)
    await desktop.getByText('下载私有原片（含原始元数据）').waitFor()
    await desktop.getByText('从视频库选择').click()
    await desktop.getByText(/选用 ·/).first().waitFor()
    console.log('PASS phone pause, reselect, network failure, resume without resending first chunk; desktop draft and library')
    await desktop.goto(base+'/admin/collections/posts/'+embedded.id)
    await desktop.getByRole('button',{name:'选择公开视频'}).click()
    await desktop.getByText('选用 · '+title,{exact:true}).click()
    await desktop.getByText(title,{exact:true}).first().waitFor()
    await desktop.close()
    console.log('PASS desktop editor film block lists and selects an authorized public work')
    for(const width of [320,390,1366]){
      const page=await open(width)
      let docs=0,streams=0
      page.on('request',r=>{
        if(r.isNavigationRequest())docs++
        if(r.url().includes('/videos/')&&r.url().includes('/stream'))streams++
      })
      await page.goto(base+'/videos')
      await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
      const start=docs,origin=await page.evaluate(()=>performance.timeOrigin)
      assert.equal(start,1,'first video collection load should not redirect')
      await page.locator('.portfolio').first().click()
      await page.locator('.filmScreen button').waitFor()
      assert.equal(streams,0);assert.equal(docs-start,0)
      assert.equal(await page.evaluate(()=>performance.timeOrigin),origin)
      await page.locator('.filmScreen button').click()
      await page.waitForFunction(()=>document.querySelector('video').currentTime>.15)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      const video=await page.locator('video').elementHandle()
      await video.evaluate(el=>{el.pause();el.currentTime=el.duration-.5})
      await video.evaluate(el=>el.play())
      await page.getByRole('button',{name:/重新播放/}).waitFor()
      await page.locator('.filmScreen button').click()
      await page.waitForFunction(()=>!document.querySelector('video').paused)
      await page.goBack()
      await page.locator('.portfolio').first().waitFor()
      assert(await video.evaluate(el=>el.paused&&!el.hasAttribute('src')))
      await page.goForward();await page.locator('.filmScreen button').waitFor()
      await page.locator('.filmScreen button').click()
      await page.waitForFunction(()=>!document.querySelector('video').paused)
      const secondVideo=await page.locator('video').elementHandle()
      if(width<=390)await page.getByLabel('打开导航').click()
      await page.locator('#navigation').getByText('足迹',{exact:true}).click()
      await page.locator('h1').filter({hasText:'山外足迹'}).waitFor()
      assert(await secondVideo.evaluate(el=>el.paused&&!el.hasAttribute('src')))
      assert.equal(docs-start,0)
      assert.equal(await page.evaluate(()=>performance.timeOrigin),origin)
      await page.close()
      console.log('PASS no preload, play, pause, seek, end, release, SPA history',width)
    }
    const context=await browser.newContext({viewport:{width:1366,height:844},locale:'zh-CN'})
    const page=await context.newPage()
    page.setDefaultTimeout(22000)
    page.on('pageerror',e=>errors.push(e.name))
    let firstRequest=true
    await page.route('**/videos/*/stream*',route=>{
      if(firstRequest){firstRequest=false;return route.abort()}
      return route.continue()
    })
    await page.goto(base+'/p/'+embedded.id)
    await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
    await page.locator('.trackStart').click()
    await page.waitForFunction(()=>document.querySelector('audio')?.currentTime>.15)
    await page.locator('.filmScreen button').press('Enter')
    await page.getByRole('button',{name:/播放失败，重试/}).waitFor()
    await page.locator('.filmScreen button').press('Enter')
    await page.waitForFunction(()=>document.querySelector('audio').paused&&document.querySelector('video').currentTime>.1)
    await page.locator('video').evaluate(v=>v.requestFullscreen())
    await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('video'))
    await page.evaluate(()=>document.exitFullscreen())
    await page.locator('video').evaluate(v=>v.pause())
    assert(await page.locator('audio').evaluate(el=>el.paused))
    await page.locator('.trackStart').click()
    await page.waitForFunction(()=>!document.querySelector('audio').paused&&document.querySelector('video').paused)
    const other=await page.context().newPage()
    await other.goto(base+url)
    await other.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
    await other.locator('.filmScreen button').click()
    await other.waitForFunction(()=>document.querySelector('video').currentTime>.1)
    await page.waitForFunction(()=>document.querySelector('audio').paused)
    await context.close()
    console.log('PASS embedded video, retry, fullscreen, music exclusion and cross-tab pause')
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
