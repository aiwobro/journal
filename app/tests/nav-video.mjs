import { readdirSync, lstatSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
assert.match(process.env.SITE_DATA_DIR,/^\.runs\/nav-v65-[A-Za-z0-9]+$/)
assert(lstatSync(process.env.SITE_DATA_DIR).isDirectory())
assert.deepEqual(readdirSync(process.env.SITE_DATA_DIR),[])
const init = spawnSync(process.execPath,['--import','tsx','scripts/init.ts'],{env:{...process.env,NODE_ENV:'development',ADMIN_PASSWORD:randomBytes(32).toString('hex'),ADMIN_EMAIL:'demo@example.test',ADMIN_NAME:'隔离测试'},stdio:'ignore',timeout:30000})
assert.equal(init.status,0)
// SITE_PERF=1 adds nine public sample covers and local first-view/navigation metrics.
const perf = process.env.SITE_PERF === '1' ? await import('./reader-perf.mjs') : null
// Synthetic load only, on a newly bootstrapped isolated fixture before serving.
const database=new DatabaseSync(process.env.SITE_DATA_DIR+'/site.sqlite')
try{
  database.exec(`WITH RECURSIVE series(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM series WHERE n<20000)
    INSERT INTO moments(title,owner_id,_status,visibility,listed,date_key,summary)
    SELECT '合成记忆'||n,1,'published',CASE WHEN n>10000 THEN 'private' ELSE 'public' END,1,
      CASE WHEN n>10000 THEN '1800' ELSE CAST(1990+n%25 AS TEXT) END,'仅测试查询'
    FROM series`)
  if (perf) await perf.seedCovers(database, process.env.SITE_DATA_DIR)
}finally{database.close()}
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
  for(const path of ['/videos','/albums','/map','/timeline']){
    const response=await fetch(base+path,{redirect:'manual'})
    assert.equal(response.status,200)
    assert.equal(response.headers.get('location'),null)
    assert.equal(response.headers.get('critical-ch'),null)
    assert.equal(response.headers.get('x-content-type-options'),'nosniff')
    console.log('direct HTTP',path,response.status,'no Critical-CH')
    await response.arrayBuffer()
  }
  for(const page of [1,417,834]){
    const begin=performance.now()
    const data=await (await fetch(base+'/timeline/data?page='+page)).json()
    assert.equal(data.years.length,25);assert(!data.years.includes('1800'))
    assert.deepEqual(data.years,Array.from({length:25},(_,i)=>String(2014-i)))
    assert.equal(data.count,10000)
    assert.equal(data.cards.length,page===834?4:12)
    assert(data.cards.every((c,i)=>c.id<=10000&&(!i||c.date<data.cards[i-1].date||
      c.date===data.cards[i-1].date&&c.id<data.cards[i-1].id)))
    console.log('PASS synthetic 20000 HTTP page',page,Math.round(performance.now()-begin),'ms')
  }
  const filtered=await (await fetch(base+'/timeline/data?year=1990&topic=life&order=asc&page=34')).json()
  assert.equal(filtered.count,400)
  assert.deepEqual(filtered.years,Array.from({length:25},(_,i)=>String(1990+i)))
  const emptyYear=await (await fetch(base+'/timeline/data?year=1800')).json()
  assert.deepEqual(emptyYear.years,filtered.years.slice().reverse())
  assert.equal(emptyYear.count,0)
  assert.deepEqual(emptyYear.cards,[])
  assert.deepEqual(filtered.cards.map(c=>c.id),[9925,9950,9975,10000])
  const login=await fetch(base+'/admin/login')
  assert.equal(login.headers.get('critical-ch'),'Sec-CH-Prefers-Color-Scheme')
  await login.arrayBuffer()
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  for(const width of [390,1366]) {
    const options={viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,locale:'zh-CN'}
    if (perf) await perf.measureHome(browser, base, options)
    const page=await browser.newPage(options)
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
    for(const [label,title] of [['生活手记','生活手记'],['旅行手记','旅行手记'],['首页','山川湖海'],['视频','山外影记'],['相册','摄影相册'],['足迹','山外足迹'],['时光','山外时光'],['首页','山川湖海']]){
      if(width===390)await page.getByLabel('打开导航').tap()
      const target=page.locator('#navigation').getByText(label,{exact:true})
      await target.waitFor()
      const old=await page.evaluate(()=>performance.timeOrigin)
      const prior=await page.locator('main h1').innerText()
      if (perf) await target.evaluate(link => link.addEventListener('click', () => {
        performance.mark('nav-click')
      }, {once:true, capture:true}))
      await target.click()
      await page.waitForTimeout(110)
      assert(await page.locator('main h1').isVisible())
      assert.equal(await page.locator('main h1').innerText(),prior)
      await page.locator('main h1').filter({hasText:title}).waitFor()
      const result=await page.evaluate(async()=>{
        await new Promise(f=>requestAnimationFrame(()=>requestAnimationFrame(f)))
        const main=document.querySelector('main')
        const click=performance.getEntriesByName('nav-click').at(-1)
        return {elapsed:click && Math.round(performance.now()-click.startTime),origin:performance.timeOrigin,footAfter:document.querySelector('footer').getBoundingClientRect().top>=main.getBoundingClientRect().bottom,credit:!!document.querySelector('.previewCredit')}
      })
      assert(!result.credit&&result.footAfter)
      assert.equal(old,result.origin)
      if (perf) {
        assert(Number.isFinite(result.elapsed))
        console.log('PERF navigation', JSON.stringify({width,label,delayMs:350,headingCheckedMs:result.elapsed}))
      }
      console.log(width,label,'document changed:',result.origin!==old,'footer below main:',result.footAfter)
    }
    assert.equal(docs,start)
    console.log(width,'additional documents:',docs-start,'old heading visible during delayed response')
    if(width===1366)for(const w of [320,390,800,801,820,850,900,1024,1051,1199,1200,1366]){
      await page.setViewportSize({width:w,height:844})
      if(await page.getByLabel('打开导航').isVisible())await page.getByLabel('打开导航').click()
      const ok=await page.evaluate(async()=>{
        await document.fonts.ready
        const links=[...document.querySelectorAll('.bar a')].filter(a=>a.offsetWidth>0)
        return document.documentElement.scrollWidth<=innerWidth&&links.every(a=>{
          const r=a.getBoundingClientRect()
          return r.left>=0&&r.right<=innerWidth&&r.height<=54&&a.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
        })
      })
      assert(ok,'header width '+w)
      if(await page.getByLabel('收起导航').isVisible())await page.getByLabel('收起导航').click()
      console.log('PASS header width',w)
    }
    await page.close()
  }
}finally{
  await browser?.close()
  if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit')}
}
