import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function syncTest({base,folder,id,password,current,laptopEdit,track,withdrawTrack,fullDraft}) {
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
    const photos=[]
    page.on('response',res=>{
      if(inflight.delete(res.request()) && res.status()===201)photos.push(res.json().then(body=>body.doc.filename))
    })
    const uploaded=async index=>{
      const filename=await photos[index]
      assert.match(filename,/^[a-f0-9-]{36}\.webp$/)
      await page.locator('[contenteditable=true] img[src*="'+filename+'"]').waitFor()
    }
    page.on('requestfailed',req=>inflight.delete(req))
    await page.route('**/*',async route=>{
      const req=route.request()
      if(!req.url().startsWith(base+'/')) return route.abort()
      if(req.method()==='POST' && new URL(req.url()).pathname==='/api/media') {
        // Payload uses POST with a GET override to look up the selected cover.
        if(req.headers()['x-payload-http-method-override']==='GET') return route.continue()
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
    await uploaded(0)
    await shot('resume')
    await retry.tap()
    await page.getByText('已在文末插入 3 张照片。').waitFor()
    const inline=page.locator('[contenteditable=true] img')
    await uploaded(2)
    assert.deepEqual(await inline.evaluateAll(images=>images.map(img=>new URL(img.src).pathname.split('/').pop())),
      await Promise.all(photos))
    assert.equal(uploads,4)
    assert.equal(peak,1)
    const waitFor=async (pred,read=current)=>{
      for(let i=0;i<50;i++){
        if(pred(await read())) return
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
    page.once('dialog',dialog=>dialog.accept())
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
    await uploaded(2)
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
    const saveCopy=async()=>{
      const created=page.waitForResponse(res=>res.request().method()==='POST' && new URL(res.url()).pathname==='/api/posts')
      await copy.tap()
      const response=await created
      assert.equal(response.status(),201)
      return (await response.json()).doc
    }
    const first=await saveCopy()
    const copyID=first.id
    assert.equal(first.soundtrack,track.id)
    await page.getByText(/修改已另存/).waitFor()
    await page.getByRole('button',{name:'移除配乐'}).tap()
    await copy.waitFor()
    await page.getByText(/另存后又有修改/).waitFor()
    assert.equal(await page.getByText(/修改已另存/).count(),0)
    await page.getByRole('button',{name:'选择配乐'}).tap()
    await page.getByRole('button',{name:'选用 · '+track.title}).tap()
    await page.getByText(/修改已另存/).waitFor()
    await title.fill('副本之后又写了一句')
    await copy.waitFor()
    await withdrawTrack()
    const fallback=await saveCopy()
    assert.equal(fallback.soundtrack,null)
    assert.equal(fallback.visibility,'private')
    assert.equal(fallback._status,'draft')
    assert.deepEqual(fallback.body,first.body)
    await page.getByText(/配乐已失效，未写入副本/).waitFor()
    assert.equal((await current()).title,'电脑保存的版本')
    console.log('PASS copy preserves music, detects music-only changes and reports unavailable tracks')
    console.log('PASS stale phone retains content, copy created separately, can save further changes')
    await page.goto(base+'/admin/collections/posts/'+copyID)
    await input.setInputFiles(['../samples/boat.jpg','../samples/night.jpg'])
    const afterSkip=page.waitForResponse(res=>res.request().method()==='PATCH' &&
      new URL(res.url()).pathname==='/api/posts/'+copyID)
    const next=page.waitForResponse(res=>res.request().method()==='POST' &&
      new URL(res.url()).pathname==='/api/media' && res.status()===201)
    await page.getByRole('button',{name:'跳过这张'}).tap()
    await next
    await uploaded(3)
    assert.equal(await inline.count(),4)
    assert.equal(photos.length,4)
    assert.equal(uploads,6)
    assert.equal((await afterSkip).status(),200)
    console.log('PASS skip failed photo and continue')
    const {fullID,readFull}=await fullDraft()
    await page.goto(base+'/admin/collections/posts/'+fullID)
    await page.locator('[contenteditable=true]').first().waitFor()
    await page.getByText('每篇最多 80 张，还可添加 3 张').waitFor()
    const files=['road','boat','sun','tent','night','lake','italy','forest'].map(name=>'../samples/'+name+'.jpg')
    await input.setInputFiles(files)
    await page.getByText(/超过剩余额度/).waitFor()
    assert.equal(uploads,6)
    const saves=[]
    page.on('response',res=>{
      if(res.request().method()==='PATCH' && new URL(res.url()).pathname==='/api/posts/'+fullID) saves.push(res.status())
    })
    await input.setInputFiles(['../samples/road.jpg','../samples/boat.jpg','../samples/sun.jpg'])
    await page.getByText('每篇最多 80 张，还可添加 0 张').waitFor()
    assert.equal(uploads,9)
    // Autosave may persist an intermediate batch before the last photo is inserted.
    await waitFor(doc=>doc.body.root.children.filter(n=>n.type==='upload').length===80,readFull)
    assert(saves.length && saves.every(status=>status===200))
    console.log('PASS 77 distinct photos with reused cover: reject 8 before upload, save 3')
    return copyID
  } finally { await browser.close() }
}
