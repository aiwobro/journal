import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')
export async function albumBrowser({base,url,pw,id,latest,change}) {
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  async function open(width,writer=false){
    const small=width<600
    const page=await browser.newPage({viewport:{width,height:small?844:920},hasTouch:small,isMobile:small,
      locale:'zh-CN',colorScheme:small?'light':'dark',reducedMotion:'reduce'})
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort())
    if(writer){
      await page.goto(base+'/admin/login')
      await page.fill('input[type=email]','alice@example.test')
      await page.fill('input[type=password]',pw)
      await page.press('input[type=password]','Enter')
      await page.waitForURL(base+'/admin')
      await page.goto(base+'/admin/collections/albums/'+id)
      await page.locator('.albumEdit').waitFor()
    }
    return page
  }
  const fit=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  async function waitFor(test){
    for(let i=0;i<50;i++){
      if(test(await latest()))return
      await new Promise(r=>setTimeout(r,300))
    }
    assert.fail('album draft not saved')
  }
  try{
    const mobile=await open(390,true)
    await mobile.locator('.photo-batch input').setInputFiles(['../samples/night.jpg','../samples/road.jpg'])
    await mobile.getByText('已添加 2 张照片。').waitFor()
    const rows=mobile.locator('.albumEdit section')
    await rows.nth(1).getByLabel('图注').fill('回家的山路')
    await rows.nth(1).getByText('设为封面').tap()
    await rows.nth(1).getByText('上移').tap()
    await rows.first().locator('img').waitFor()
    await fit(mobile)
    await waitFor(d=>d.photos.length===2&&d.photos[0].caption==='回家的山路'&&d.photos[0].cover)
    await mobile.close()
    const desktop=await open(1366,true)
    assert.equal(await desktop.getByLabel('图注').first().inputValue(),'回家的山路')
    await desktop.getByText('从图片库选择').click()
    await desktop.locator('.albumLibrary button:enabled').filter({hasText:'添加'}).first().click()
    await waitFor(d=>d.photos.length===3)
    desktop.once('dialog',dialog=>dialog.accept())
    await desktop.locator('.albumActions').last().getByText('移除').click()
    await waitFor(d=>d.photos.length===2)
    const save=desktop.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/api/albums/'+id))
    await desktop.locator('#action-save').click()
    assert.equal((await save).status(),200)
    await waitFor(d=>d._status==='published')
    await desktop.close()
    console.log('PASS phone album upload, caption, cover, reorder, desktop library reuse, removal and publish')
    for(const width of [320,390,768,1366,1920]){
      const page=await open(width)
      await page.goto(base)
      if(width<=800)await page.getByLabel('打开导航').click()
      await page.locator('#navigation').getByText('相册',{exact:true}).click()
      await page.locator('.portfolio').first().waitFor()
      assert.equal(await page.locator('.portfolio').count(),1)
      await fit(page)
      await page.locator('.portfolio').click()
      await page.waitForURL(base+url)
      await page.locator('.morePrints').waitFor()
      assert.equal(await page.locator('.printRow figure').count(),12)
      await fit(page)
      await page.locator('[data-photo="0"]').click()
      await page.locator('dialog[open] img').waitFor()
      if(width<600){
        const session=await page.context().newCDPSession(page)
        for(const [type,x] of [['touchStart',266],['touchMove',177],['touchMove',62],['touchEnd',0]])
          await session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:290}]:[]})
      }else await page.keyboard.press('ArrowRight')
      await page.getByText('2 / 13',{exact:true}).waitFor()
      assert.match(await page.locator('.viewerCaption').innerText(),/上湖.*一束山光/)
      await page.keyboard.press('Escape')
      await page.locator('dialog[open]').waitFor({state:'detached'})
      await page.waitForFunction(()=>document.activeElement?.dataset.photo==='1')
      await page.locator('.morePrints').click()
      await page.locator('[data-photo="12"]').waitFor()
      await fit(page)
      await page.close()
    }
    const visitor=await open(390)
    const password=await change('password')
    await visitor.goto(base+url)
    await visitor.getByLabel('阅读密码').fill(password)
    await visitor.getByText('打开相册',{exact:true}).tap()
    await visitor.locator('.albumHero').waitFor()
    const key=await change('link')
    await visitor.goto(base+url+'/invite#'+key)
    await visitor.locator('.albumHero').waitFor()
    assert.equal(visitor.url(),base+url)
    await visitor.close()
    console.log('PASS album password and fragment invitation on mobile')
    assert.deepEqual(errors,[])
    console.log('PASS 5 album viewports, keyboard, swipe, Escape, numbering, lazy batches, dark and light')
  }finally{await browser.close()}
}
