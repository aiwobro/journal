import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import sharp from 'sharp'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function studioTest({base,folder,request,phone,bob,admin,pw,image,boat,forest,unpublished,content}) {
  async function create(title, photo, draft, token=phone.token) {
    return (await request('/api/posts'+(draft?'?draft=true':''), token, 'POST', {
      title, cover:photo?.id, _status:draft?'draft':'published', visibility:'private', category:'life',
      body:content('不应出现在工作台的示例正文'),
    },201)).doc
  }
  await create('仅限另一作者的未发布手记',null,true,bob.token)
  const original=await create('在湖边住了三天',image,false)
  await create('风吹过山林',forest,false)
  await create('海边的傍晚',unpublished,true)
  await create('把周末留给森林',forest,true)
  const revision=await request('/api/posts/'+original.id+'?draft=true&autosave=true',phone.token,'PATCH',{
    updatedAt:original.updatedAt,_status:'draft',title:'划向群山之间',cover:boat.id,
  })
  const thumb='/api/media/file/'+encodeURIComponent(boat.filename)+'?studio=thumb'
  const bytes=await request(thumb,phone.token)
  const {width,height}=await sharp(bytes).metadata()
  assert(Math.max(width,height)<=720, 'dashboard loads a thumbnail')
  await request(thumb,bob.token,'GET',undefined,[403,404])
  await request(thumb,null,'GET',undefined,[403,404])
  const response=await fetch(base+thumb,{method:'HEAD',headers:{authorization:'JWT '+phone.token}})
  assert.equal(response.status,200)
  assert.match(response.headers.get('cache-control'),/private, no-store/)
  const anonymous=await fetch(base+'/admin',{redirect:'manual'})
  const publicHTML=await anonymous.text()
  // Next may stream a login redirect after the initial headers.
  assert(!publicHTML.includes('划向群山之间') && !publicHTML.includes('仅限另一作者') && !publicHTML.includes(boat.filename))
  assert([302,303,307,308].includes(anonymous.status) || (anonymous.status===200 && publicHTML.includes('/admin/login')))
  const html=await request('/admin',null,'GET',undefined,200,{cookie:'shanwai-token='+phone.token,'sec-fetch-site':'same-origin'})
  assert(!html.includes('仅限另一作者') && !html.includes('不应出现在工作台的示例正文'))
  const markers=['sw-desk','暂时无法加载概览','划向群山之间','在湖边住了三天','海边的傍晚','还没有手记草稿','/admin/login']
  assert(html.includes('划向群山之间') && html.includes('在湖边住了三天'), 'workspace: '+markers.filter(m=>html.includes(m)).join(','))
  console.log('PASS personal dashboard, published and newer autosave, minimum fields, thumbnail access + HEAD')

  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  try {
    const ctx=await browser.newContext({viewport:{width:1440,height:960},locale:'zh-CN'})
    const page=await ctx.newPage()
    page.setDefaultTimeout(12000)
    let scans=0, writes=0
    const failures=[]
    page.on('pageerror',err=>failures.push(err.name))
    page.on('request',r=>{
      if(r.url().startsWith(base+'/studio-storage')) scans++
      if(r.method()==='POST'&&r.url().startsWith(base+'/api/posts')) writes++
    })
    async function check(name) {
      await page.evaluate(()=>document.fonts.ready)
      const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)
      assert(fits, 'viewport overflow: '+name)
      await page.mouse.move(0,0)
      await page.screenshot({path:path.join(folder,name+'.jpg'),quality:92,animations:'disabled'})
    }
    await page.goto(base+'/admin/login')
    await page.locator('.sw-login').waitFor()
    await check('login')
    await page.setViewportSize({width:360,height:780}); await check('phone-login')
    await page.setViewportSize({width:1440,height:960})
    await page.locator('input[name=email]').fill('alice@example.test')
    await page.fill('input[type=password]',pw)
    await page.press('input[type=password]','Enter')
    await page.waitForURL(base+'/admin')
    const desk=page.locator('.sw-desk')
    await desk.waitFor()
    assert.equal(await desk.locator('.sw-post:not(.sw-published)').count(),3)
    assert.equal(await desk.locator('.sw-published').count(),2)
    assert.deepEqual(await desk.locator('.sw-overview strong').allTextContents(),['4','4','3','0'])
    assert.equal(await page.locator('.sw-nav nav a[href*="letters"],.sw-nav nav a[href*="users"],.storage-panel').count(),0)
    await page.locator('.sw-nav.nav--nav-hydrated').waitFor({state:'attached'})
    await page.locator('.sw-nav.nav--nav-open').waitFor()
    assert.equal(await page.locator('.sw-nav nav a[href*="/collections/"]').count(),9)
    assert.equal(await desk.locator('.sw-published').filter({hasText:'另有草稿'}).count(),1)
    await page.locator('.sw-cover img').evaluateAll(images=>Promise.all(images.map(image=>image.decode())))
    await check('dashboard')
    await page.locator('.sw-nav button[aria-label="切换深色外观"]').click()
    await page.locator('html[data-theme=dark]').waitFor()
    await check('dark')
    await page.locator('.sw-nav button[aria-label="切换浅色外观"]').click()
    await page.locator('.template-default__nav-toggler').click()
    await page.locator('.sw-nav[inert]').waitFor({state:'attached'})
    await page.locator('.template-default__nav-toggler').click()
    await page.locator('.sw-nav.nav--nav-open').waitFor()
    console.log('PASS native login, dashboard counts, gated navigation, dark mode and desktop toggle')
    for (const width of [1024,768,320]) {
      await page.setViewportSize({width,height:800})
      await check('layout-'+width)
    }
    await page.setViewportSize({width:360,height:780});await page.reload()
    await page.locator('.sw-bottom').waitFor()
    await check('phone')
    await page.locator('.app-header__mobile-nav-toggler').click()
    await page.locator('.sw-nav.nav--nav-open').waitFor()
    await page.locator('.sw-bottom').waitFor({state:'hidden'})
    await check('phone-nav')
    await page.locator('.sw-nav-head button').click()
    await page.locator('.sw-nav[inert]').waitFor({state:'attached'})
    await page.locator('.sw-post:not(.sw-published)').filter({hasText:'划向群山之间'}).click()
    await page.locator('input[name=title]').waitFor()
    assert.equal(await page.inputValue('input[name=title]'),'划向群山之间')
    await check('phone-editor')
    await page.goto(base+'/admin')
    await page.locator('.sw-bottom a[href$="/create"]').click()
    await page.locator('input[name=title]').waitFor()
    assert.equal(await page.inputValue('input[name=title]'),'')
    assert.equal(writes,0)
    const latest=await request('/api/posts/'+original.id+'?draft=true&depth=0',phone.token)
    assert.equal(latest.updatedAt,revision.doc.updatedAt)
    await page.goto(base+'/admin')
    await page.locator('.sw-heading a').first().click()
    await page.waitForURL(/collections\/posts\?/)
    await page.getByText('海边的傍晚',{exact:true}).first().waitFor()
    assert(!(await page.innerText('body')).includes('风吹过山林'))
    console.log('PASS mobile menu, resume draft, non-writing create, filtered list')
    for (const t of ['雨中的山路','街角的咖啡店','冬日散步']) await create(t,null,true)
    await page.goto(base+'/admin')
    await desk.waitFor()
    assert.equal(await desk.locator('.sw-post:not(.sw-published)').count(),3)
    assert.equal(await desk.locator('.sw-post:not(.sw-published)').filter({hasText:'划向群山之间'}).count(),0)
    assert.equal(await desk.locator('.sw-published').filter({hasText:'另有草稿'}).count(),1)
    console.log('PASS newer unpublished edit is marked even outside the three displayed drafts')
    await ctx.addCookies([{name:'shanwai-token',value:admin.token,url:base,httpOnly:true,sameSite:'Strict'}])
    await page.goto(base+'/admin')
    await page.locator('.storage-panel').waitFor()
    assert.equal(await page.locator('.sw-post').count(),0)
    assert.equal(await page.locator('.sw-nav nav a[href*="letters"],.sw-nav nav a[href*="users"]').count(),2)
    await page.locator('.app-header__mobile-nav-toggler').click()
    await page.locator('.sw-nav nav a[href$="#studio-storage"]').click()
    await page.locator('.sw-nav[inert]').waitFor({state:'attached'})
    await page.waitForURL('**/admin#studio-storage')
    await page.locator('.storage-panel summary').click()
    assert.equal(scans,0)
    assert.deepEqual(failures,[])
    console.log('PASS admin entry, empty personal workspace, no automatic storage requests')
  } finally {await browser.close()}
}
