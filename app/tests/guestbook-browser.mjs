import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')

export async function guestbookBrowser({base,list,adminPassword,pw}){
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  const sentence='天刚放晴，屋檐上还有雨滴。'
  const answer='谢谢你捎来的好天气。'
  const board=base+'/guestbook'
  async function open(width){
    const mobile=width<600
    const page=await browser.newPage({viewport:{width,height:mobile?844:940},isMobile:mobile,hasTouch:mobile,
      colorScheme:mobile?'light':'dark',reducedMotion:'reduce',locale:'zh-CN'})
    page.setDefaultTimeout(15000)
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',route=>{
      if(route.request().url().startsWith(base+'/'))return route.continue()
      errors.push('external');return route.abort()
    })
    return page
  }
  async function login(page,email,password){
    await page.goto(base+'/admin/login')
    await page.fill('input[type=email]',email)
    await page.fill('input[type=password]',password)
    await page.press('input[type=password]','Enter')
    await page.waitForURL(base+'/admin')
  }
  const check=async page=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  try{
    const tiny=await open(320)
    await tiny.goto(base)
    await tiny.getByLabel('打开导航').tap()
    await check(tiny)
    await tiny.locator('#navigation').getByText('留言板').tap()
    await tiny.waitForURL(board)
    await tiny.locator('textarea').waitFor()
    await check(tiny)
    assert.equal(await tiny.locator('.respond').count(),0)
    await tiny.getByText('更早的留言 ↓').tap()
    await tiny.getByText('更早的回复 ↑').tap()
    await tiny.getByText('林间回信',{exact:true}).waitFor()
    await check(tiny)
    await tiny.close()
    const page=await open(390)
    await page.goto(board)
    await page.getByLabel('昵称').fill('雨巷')
    await page.locator('textarea').fill(sentence)
    await page.route('**/guestbook/letters',r=>r.abort(),{times:1})
    await page.getByText('提交留言').tap()
    await page.locator('#letters>form [role=alert]').filter({hasText:'暂时无法确认是否送达'}).waitFor()
    assert.equal(await page.locator('textarea').inputValue(),sentence)
    assert.equal(await page.getByLabel('昵称').inputValue(),'雨巷')
    await page.getByText('提交留言').tap()
    await page.getByText('已收到你的留言，审核通过后会显示在留言板。').waitFor()
    assert.equal(await page.locator('textarea').inputValue(),'')
    await page.reload()
    assert.equal(await page.getByText(sentence).count(),0)
    await page.close()
    const root=(await list()).docs[0]
    assert.equal(root.message,sentence)
    const desk=await open(1366)
    await login(desk,'admin@example.test',adminPassword)
    await desk.goto(base+'/admin/collections/letters/'+root.id)
    await desk.locator('#field-status').click()
    await desk.getByText('通过',{exact:true}).last().click()
    const saved=desk.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('/api/letters/'+root.id))
    await desk.locator('#action-save').click()
    assert.equal((await saved).status(),200)
    const link=await desk.getByText('前往留言板回复 ↗').getAttribute('href')
    assert.equal(link,'/guestbook?thread='+root.id+'#letters')
    await desk.goto(base+link)
    await desk.getByText(sentence).waitFor()
    await desk.locator('.respond').press('Enter')
    await desk.getByText('取消',{exact:true}).click()
    await desk.waitForFunction(()=>document.activeElement?.classList.contains('respond'))
    await desk.close()
    const writer=await open(390)
    await login(writer,'alice@example.test',pw)
    await writer.goto(board)
    assert.equal(await writer.locator('#letters>form').count(),0)
    const first=writer.locator('.threads>li').first()
    const next=writer.locator('.threads>li').nth(1)
    await next.locator('.respond').tap()
    await next.locator('textarea').fill('保留的另一条草稿')
    await first.locator('.respond').tap()
    await first.locator('textarea').fill(answer)
    await first.getByText('公开回复',{exact:true}).tap()
    await first.getByText('回复已公开。').waitFor()
    assert.equal(await next.locator('textarea').inputValue(),'保留的另一条草稿')
    await first.getByText(answer).waitFor()
    await check(writer)
    await writer.close()
    const reader=await open(1366)
    await reader.goto(board)
    await reader.getByText(answer).waitFor()
    assert.equal(await reader.locator('.threads>li').first().locator('.author').innerText(),'作者')
    await check(reader)
    await reader.close()
    assert.deepEqual(errors,[])
    console.log('PASS guestbook mobile navigation, offline retention, CMS moderation, focus, concurrent drafts and live author reply')
  }finally{await browser.close()}
}
