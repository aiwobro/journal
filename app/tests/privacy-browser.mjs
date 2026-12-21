import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import path from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function privacyBrowser({base,folder,pw,url,key,raw,latest,update,text,title,secret,version}) {
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  async function open(width) {
    const mobile=width<=390
    const page=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,
      locale:'zh-CN',colorScheme:mobile?'light':'dark',reducedMotion:'reduce'})
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',route=>{
      const target=route.request().url()
      if(target.startsWith(base+'/')&&!target.split('#')[0].includes(key))return route.continue()
      errors.push('unexpected URL')
      return route.abort()
    })
    return page
  }
  async function shot(page,name){
    await page.evaluate(()=>document.fonts.ready)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:path.join(folder,page.viewportSize().width+'-'+name+'.jpg'),quality:90})
  }
  try{
    const reader=await open(390)
    await reader.goto(base+url+'/invite#'+key)
    await reader.locator('article').waitFor()
    assert(reader.url()===base+url)
    assert((await reader.locator('article').innerText()).includes(text))
    await reader.close()
    await update({visibility:'password'},true)
    const writer=await open(390)
    await writer.goto(base+'/admin/login')
    await writer.fill('input[type=email]','alice@example.test')
    await writer.fill('input[type=password]',pw)
    await writer.press('input[type=password]','Enter')
    await writer.waitForURL(base+'/admin')
    await writer.goto(base+'/admin/collections/posts/'+raw.split('/').at(-1))
    const field=writer.locator('.reading-controls input[type=password]')
    await field.waitFor({state:'attached'})
    const password=secret()
    const save=()=>writer.waitForResponse(res=>res.request().method()==='PATCH'&&res.url().includes(raw))
    await field.fill(password)
    const draft=save()
    await writer.getByText('保存密码到草稿',{exact:true}).tap()
    assert.equal((await draft).status(),200)
    await writer.waitForFunction(()=>document.querySelector('.reading-controls input')?.value==='')
    assert.equal((await latest()).visibility,'password')
    const publish=save()
    writer.once('dialog',dialog=>dialog.accept())
    await writer.locator('#action-save').tap()
    assert.equal((await publish).status(),200)
    await writer.goto(base+url)
    await writer.locator('article').waitFor()
    const editURL=base+'/admin/collections/posts/'+raw.split('/').at(-1)
    const compare=editURL+'/versions/'+version
    const restore=writer.getByRole('button',{name:'恢复为新草稿',exact:true})
    const restoreRequest=()=>writer.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/versions/'+version))
    writer.on('dialog',dialog=>dialog.accept())
    await writer.goto(compare)
    await writer.waitForFunction(()=>[...document.querySelectorAll('button')].some(el=>el.textContent==='恢复为新草稿'&&!el.disabled))
    await update({title:'其他设备刚保存的私密草稿',visibility:'private'},true)
    const stale=restoreRequest()
    await restore.tap()
    assert.equal((await stale).status(),409)
    await writer.getByText('已有人保存新版，未恢复。请重新打开并核对。').waitFor()
    assert.equal((await latest()).title,'其他设备刚保存的私密草稿')
    await writer.reload()
    const success=restoreRequest()
    await restore.tap()
    assert.equal((await success).status(),200)
    await writer.waitForURL(editURL)
    const restored=await latest()
    assert.equal(restored.visibility,'private')
    assert.equal(restored._status,'draft')
    assert.equal(restored.title,title)
    console.log('PASS mobile historical restore: stale comparison blocked; new draft keeps current privacy')
    await writer.close()
    for(const width of [320,390,1366]){
      const page=await open(width)
      await page.goto(base+url)
      await page.locator('#read-code').waitFor()
      assert(!(await page.content()).includes(title))
      await shot(page,'gate')
      if(width!==320){
        if(width===390){
          await page.fill('#read-code','wrong')
          await page.locator('.gate button').tap()
          await page.locator('[role=alert]').waitFor()
        }
        await page.fill('#read-code',password)
        await page.locator('.gate button').click()
        await page.locator('article').waitFor()
        assert.equal(await page.locator('h1').innerText(),title)
        await page.evaluate(async()=>{for(const img of document.images){img.loading='eager';await img.decode()}})
        await shot(page,'opened')
      }
      await page.close()
    }
    assert.deepEqual(errors,[])
    console.log('PASS share fragment, mobile author, locked / open, light and dark, image decoding')
  }finally{await browser.close()}
}
