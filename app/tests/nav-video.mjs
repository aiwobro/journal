import { once } from 'node:events'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
assert.match(process.env.SITE_DATA_DIR,/^\.runs\/nav-v6[34]-[A-Za-z0-9]+$/)
const init = spawnSync(process.execPath,['--import','tsx','scripts/init.ts'],{env:{...process.env,NODE_ENV:'development',ADMIN_PASSWORD:randomBytes(32).toString('hex'),ADMIN_EMAIL:'demo@example.test',ADMIN_NAME:'隔离测试'},stdio:'ignore',timeout:30000})
assert.equal(init.status,0)
const picker=createServer()
picker.listen(0,'127.0.0.1')
await once(picker,'listening')
const port=picker.address().port
await new Promise(resolve=>picker.close(resolve))
const base='http://127.0.0.1:'+port
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{env:{...process.env,NODE_ENV:'production'},stdio:'ignore'})
let browser
try {
  for(let i=0;i<60;i++) {
    try { if ((await fetch(base,{signal:AbortSignal.timeout(8000)})).ok) break } catch {}
    await sleep(200)
  }
  for(const path of ['/videos','/albums','/map']){
    const response=await fetch(base+path,{redirect:'manual'})
    assert.equal(response.status,200)
    assert.equal(response.headers.get('location'),null)
    assert.equal(response.headers.get('critical-ch'),null)
    assert.equal(response.headers.get('x-content-type-options'),'nosniff')
    console.log('direct HTTP',path,response.status,'no Critical-CH')
    await response.arrayBuffer()
  }
  const login=await fetch(base+'/admin/login')
  assert.equal(login.headers.get('critical-ch'),'Sec-CH-Prefers-Color-Scheme')
  await login.arrayBuffer()
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  for(const width of [390,1366]) {
    const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,locale:'zh-CN'})
    page.setDefaultTimeout(10000)
    let docs=0
    page.on('response',response=>{
      if(!response.request().isNavigationRequest())return
      const h=response.headers()
      console.log('document',response.status(),new URL(response.url()).pathname,response.statusText(),
        'same URL:',h.location===response.url(),'non-authoritative:',h['non-authoritative-reason']||'-')
    })
    await page.route('**/*',async route=>{
      const req=route.request()
      if(new URL(req.url()).origin!==base)return route.abort()
      if(req.isNavigationRequest())docs++
      if(req.headers().rsc==='1')await sleep(350)
      return route.continue()
    })
    // Change the cold entry route to distinguish browser restarts from route-specific redirects.
    await page.goto(base+(width===390?'/videos':'/albums'))
    await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
    assert.equal(docs,1,'cold reader must not restart for client hints')
    const warm=docs
    await page.goto(base+'/videos')
    await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
    assert.equal(docs-warm,1)
    await page.goto(base+'/albums')
    await page.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
    await page.getByText('还没有公开的相册。').waitFor()
    const start=docs
    for(const [label,title] of [['生活手记','生活手记'],['旅行手记','旅行手记'],['首页','山川湖海'],['视频','山外影记'],['相册','摄影相册'],['足迹','山外足迹'],['首页','山川湖海']]){
      if(width===390)await page.getByLabel('打开导航').tap()
      const target=page.locator('#navigation').getByText(label,{exact:true})
      await target.waitFor()
      const old=await page.evaluate(()=>performance.timeOrigin)
      const prior=await page.locator('main h1').innerText()
      await target.click()
      await page.waitForTimeout(110)
      assert(await page.locator('main h1').isVisible())
      assert.equal(await page.locator('main h1').innerText(),prior)
      await page.locator('main h1').filter({hasText:title}).waitFor()
      const result=await page.evaluate(async()=>{
        await new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))
        const main=document.querySelector('main')
        return {origin:performance.timeOrigin,footAfter:document.querySelector('footer').getBoundingClientRect().top>=main.getBoundingClientRect().bottom,credit:!!document.querySelector('.previewCredit')}
      })
      assert(!result.credit&&result.footAfter)
      assert.equal(old,result.origin)
      console.log(width,label,'document changed:',result.origin!==old,'footer below main:',result.footAfter)
    }
    assert.equal(docs,start)
    console.log(width,'additional documents:',docs-start,'old heading visible during delayed response')
    await page.close()
  }
}finally{
  await browser?.close()
  if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit')}
}
