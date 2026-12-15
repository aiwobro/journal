import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import path from 'node:path'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function commentBrowser({base,folder,pw,request,phone,article}) {
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  const url='/p/'+article.id
  const enter=base+url+'#comments'
  const body='松针上的水珠，好像沿途藏着许多小镜子。'
  const reply='那天雾散得慢，我在溪边坐了很久。谢谢你也留意到它们。'
  const list=()=>request('/api/comments?depth=0&where[post][equals]='+article.id,phone.token)
  async function pageFor(width){
    const mobile=width<600
    const page=await browser.newPage({viewport:{width,height:mobile?844:940},isMobile:mobile,hasTouch:mobile,
      reducedMotion:'reduce',colorScheme:mobile?'light':'dark',locale:'zh-CN'})
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',route=>{
      if(route.request().url().startsWith(base+'/'))return route.continue()
      errors.push('external');return route.abort()
    })
    return page
  }
  async function shot(page,name){
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(500)
    await page.locator('#comments').evaluate(el=>el.scrollIntoView())
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.screenshot({path:path.join(folder,page.viewportSize().width+'-'+name+'.jpg'),quality:90})
  }
  try{
    const guest=await pageFor(390)
    await guest.goto(enter)
    await guest.locator('#comments label input').fill('松间客')
    await guest.locator('#comments textarea').fill(body)
    await guest.locator('.send button').tap()
    await guest.getByText('已收到，审核通过后将显示在这里。').waitFor()
    await shot(guest,'pending')
    assert.equal(await guest.locator('.remark').count(),0)
    const comment=(await list()).docs[0]
    const writer=await pageFor(1366)
    await writer.goto(base+'/admin/login')
    await writer.fill('input[type=email]','alice@example.test')
    await writer.fill('input[type=password]',pw)
    await writer.press('input[type=password]','Enter')
    await writer.waitForURL(base+'/admin')
    await writer.goto(base+'/admin/collections/comments/'+comment.id)
    const control=writer.locator('#field-status')
    await control.waitFor()
    await control.click()
    await writer.getByText('通过',{exact:true}).last().click()
    const saved=writer.waitForResponse(res=>res.request().method()==='PATCH'&&res.url().includes('/api/comments/'+comment.id))
    await writer.locator('#action-save').click()
    assert.equal((await saved).status(),200)
    assert.equal((await list()).docs[0].status,'approved')
    const link=await writer.getByText('前往当前发布版回复 ↗').getAttribute('href')
    assert.equal(link,url+'?thread='+comment.id+'#comments')
    await writer.goto(base+link)
    await writer.locator('.respond').click()
    await writer.locator('.conversation textarea').fill(reply)
    const published=writer.waitForResponse(res=>res.request().method()==='POST'&&res.url().includes(url+'/comments'))
    await writer.getByText('直接回复',{exact:true}).click()
    assert.equal((await published).status(),201)
    await writer.getByText(reply,{exact:true}).waitFor()
    await writer.goto(enter)
    await shot(writer,'comments')
    await writer.close()
    await guest.reload()
    await guest.getByText(reply,{exact:true}).waitFor()
    assert.equal(await guest.locator('.speaker .author').innerText(),'作者')
    await shot(guest,'comments')
    await guest.locator('.respond').tap()
    await guest.locator('#comments label input').fill('溪边散步')
    await guest.locator('#comments textarea').fill('我也想去溪边坐坐。')
    await shot(guest,'reply')
    await guest.locator('.send button').tap()
    await guest.getByText('已收到，审核通过后将显示在这里。').waitFor()
    const response=(await list()).docs[0]
    assert.equal(response.parent,comment.id)
    assert.equal(response.status,'pending')
    await guest.close()
    const tiny=await pageFor(320)
    await tiny.goto(enter)
    await tiny.locator('.remark').first().waitFor()
    await shot(tiny,'comments')
    await tiny.close()
    assert.deepEqual(errors,[])
    console.log('PASS mobile submission and reply, studio moderation, verified author reply, light/dark screenshots')
  }finally{await browser.close()}
}
