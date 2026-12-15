import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function syncTest({base,folder,id,password,current,laptopEdit}) {
  const browser = await chromium.launch({ executablePath:process.env.CHROME_BIN, args:['--disable-dev-shm-usage'] })
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
      locale:'zh-CN',colorScheme:'light',reducedMotion:'reduce'})
    page.setDefaultTimeout(13000)
    let uploads=0
    const inflight=new Set()
    let peak=0
    const edit=req=>req.method()==='PATCH' && new URL(req.url()).pathname==='/api/posts/'+id
    const save=()=>page.waitForResponse(res=>edit(res.request()))
    const shot=async name=>{
      await page.evaluate(async()=>{await document.fonts.ready; window.scrollTo(0,0)})
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390))
      await page.screenshot({path:path.join(folder,name+'.jpg'),quality:91,fullPage:true})
    }
    page.on('response',res=>inflight.delete(res.request()))
    page.on('requestfailed',req=>inflight.delete(req))
    await page.route('**/*',async route=>{
      const req=route.request()
      if(!req.url().startsWith(base+'/')) return route.abort()
      if(req.method()==='POST' && new URL(req.url()).pathname==='/api/media') {
        uploads++
        if(uploads===2 || uploads===5) return route.abort('failed')
        inflight.add(req)
        peak=Math.max(peak,inflight.size)
      }
      return route.continue()
    })
    await page.goto(base+'/admin/login')
    await page.fill('input[type=email]','alice@example.test')
    await page.fill('input[type=password]',password)
    await page.press('input[type=password]','Enter')
    await page.waitForURL(base+'/admin')
    await page.goto(base+'/admin/collections/posts/'+id)
    const title=page.locator('input[name=title]')
    await title.waitFor()
    await page.locator('[contenteditable=true]').first().waitFor()
    const input=page.locator('.photo-batch input')
    await input.setInputFiles(['../samples/road.jpg','../samples/tent.jpg','../samples/sun.jpg'])
    const retry=page.getByRole('button',{name:'重试剩余照片'})
    await retry.waitFor()
    await page.locator('img[src*="road.webp"]').waitFor()
    await shot('resume')
    await retry.tap()
    await page.getByText('已在文末插入 3 张照片。').waitFor()
    const inline=page.locator('[contenteditable=true] img')
    await page.locator('img[src*="sun.webp"]').waitFor()
    assert.deepEqual(await inline.evaluateAll(images=>images.map(img=>new URL(img.src).pathname.split('/').pop())),
      ['road.webp','tent.webp','sun.webp'])
    assert.equal(uploads,4)
    assert.equal(peak,1)
    const waitFor=async pred=>{
      for(let i=0;i<50;i++){
        if(pred(await current())) return
        await page.waitForTimeout(250)
      }
      assert.fail('server state did not converge')
    }
    await waitFor(doc=>doc.body.root.children.filter(x=>x.type==='upload').length===3)
    await page.waitForTimeout(1200)
    await shot('batch')
    await page.setViewportSize({width:320,height:700})
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=320))
    await page.setViewportSize({width:390,height:844})
    console.log('PASS serial batch, resume after interruption, preserve order')
    await page.context().setOffline(true)
    const dropped=page.waitForEvent('requestfailed',edit)
    await title.fill('离线时写下的标题')
    await title.blur()
    await dropped
    await page.getByText(/当前离线/).waitFor()
    await page.waitForTimeout(4400)
    await shot('offline')
    assert.notEqual((await current()).title,'离线时写下的标题')
    const recovered=save()
    await page.context().setOffline(false)
    assert.equal((await recovered).status(),200)
    await waitFor(doc=>doc.title==='离线时写下的标题')
    await page.waitForTimeout(900)
    console.log('PASS interrupted draft autosave retried after reconnect')
    const publish=save()
    await page.locator('#action-save').tap()
    assert.equal((await publish).status(),200)
    await waitFor(doc=>doc._status==='published')
    assert.equal((await page.request.get(base+'/p/'+id)).status(),200)
    await page.locator('.doc-controls__dots').tap()
    page.once('dialog',dialog=>dialog.accept())
    const withdraw=save()
    await page.getByRole('button',{name:'撤回发布'}).tap()
    assert.equal((await withdraw).status(),200)
    await waitFor(doc=>doc._status==='draft')
    assert.equal((await page.request.get(base+'/p/'+id)).status(),404)
    console.log('PASS publish and withdraw in mobile UI')
    await page.reload()
    await title.waitFor()
    await page.locator('img[src*="sun.webp"]').waitFor()
    await laptopEdit()
    const stale=save()
    await title.fill('手机上还没写完')
    await title.blur()
    assert.equal((await stale).status(),409)
    const copy=page.getByRole('button',{name:'另存为新草稿'})
    await copy.waitFor()
    assert.equal(await title.inputValue(),'手机上还没写完')
    await page.waitForTimeout(4200)
    await shot('conflict')
    const created=page.waitForResponse(res=>res.request().method()==='POST' && new URL(res.url()).pathname==='/api/posts')
    await copy.tap()
    const response=await created
    assert.equal(response.status(),201)
    const copyID=(await response.json()).doc.id
    await page.getByText('打开已保存的副本').waitFor()
    assert.equal((await current()).title,'电脑保存的版本')
    await title.fill('副本之后又写了一句')
    await copy.waitFor()
    console.log('PASS stale phone retains content, copy created separately, can save further changes')
    await page.goto(base+'/admin/collections/posts/'+copyID)
    await input.setInputFiles(['../samples/boat.jpg','../samples/night.jpg'])
    const afterSkip=page.waitForResponse(res=>res.request().method()==='PATCH' &&
      new URL(res.url()).pathname==='/api/posts/'+copyID)
    await page.getByRole('button',{name:'跳过这张'}).tap()
    await page.locator('[contenteditable=true] img[src*="night.webp"]').waitFor()
    assert.equal(await page.locator('[contenteditable=true] img[src*="boat.webp"]').count(),0)
    assert.equal(uploads,6)
    assert.equal((await afterSkip).status(),200)
    console.log('PASS skip failed photo and continue')
    return copyID
  } finally { await browser.close() }
}
