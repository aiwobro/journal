import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function studioEditorTest({base, folder, request, phone, bob, image, boat, forest, storyBody, content}) {
  const token = phone.token
  const api = '/api/posts'
  const list = base + '/admin/collections/posts'
  const count = async () => (await request(api+'?draft=true&limit=1',token)).totalDocs
  const title = '山与湖之间的清晨'
  const body = storyBody('撑船的人还没有来。山谷里只听得到水声，和偶尔从木屋那边传来的几声鸟鸣。')
  body.root.children.splice(1,0,content('沿湖的小径上，落叶还带着露水。对岸的山渐渐有了颜色。').root.children[0])
  const glyphs = body.root.children.filter(n=>n.type==='paragraph')
    .flatMap(n=>n.children).map(n=>Array.from(n.text.replace(/\s/g,'')).length).reduce((a,b)=>a+b,0)
  const {doc} = await request(api+'?depth=0',token,'POST',{
    title, body, category:'travel', cover:image.id, visibility:'public', _status:'published',
  },201)
  const raw = api+'/'+doc.id
  const latest = () => request(raw+'?draft=true&depth=0',token)
  await request(raw+'?draft=true',token,'PATCH',{updatedAt:doc.updatedAt,visibility:'private',_status:'draft'})
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  try {
    const ctx = await browser.newContext({viewport:{width:1440,height:980},isMobile:true,hasTouch:true,locale:'zh-CN'})
    await ctx.addCookies([{name:'shanwai-token',value:token,url:base,httpOnly:true,sameSite:'Strict'}])
    const page = await ctx.newPage()
    page.setDefaultTimeout(10000)
    const errors = [], writes = [], resources = []
    page.on('pageerror',e=>errors.push(e.name))
    page.on('request',r=>{
      const url = new URL(r.url())
      if (url.pathname.startsWith(api) && ['POST','PATCH','DELETE'].includes(r.method()) && !r.headers()['x-http-method-override']) writes.push(r.method())
      if (url.pathname.startsWith('/api/media/file/') && !url.searchParams.has('studio') || r.resourceType()==='media') resources.push(r.resourceType())
    })
    await page.route('**/*',r=>r.request().url().startsWith(base+'/') ? r.continue() : r.abort())
    const bar = page.locator('.sw-write')
    const field = page.locator('input[name=title]')
    const bodyField = page.locator('.ContentEditable__root[contenteditable=true]').first()
    const button = name=>page.getByRole('button',{name,exact:true})
    const shot = async name=>{
      await page.mouse.move(0,0)
      await page.evaluate(()=>document.fonts.ready.then(()=>true))
      await page.waitForTimeout(220)
      await page.screenshot({path:path.join(folder,name+'.jpg'),quality:92,animations:'disabled'})
    }
    const layout = async (width,height=844)=>{
      await page.setViewportSize({width,height})
      await page.waitForTimeout(320)
      const bounds = await page.evaluate(()=>{
        const buttons=[...document.querySelectorAll('.sw-write > a,.sw-write > button,#action-save,#action-save-draft,.doc-controls__dots')]
        return {
          width:Math.max(document.documentElement.scrollWidth,window.innerWidth),
          off:buttons.filter(b=>{const r=b.getBoundingClientRect();return r.left<0 || r.right>innerWidth+.1 || r.height<32 ||
            !b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)) && !b.disabled}).map(b=>b.id||b.className),
          bars:document.querySelectorAll('.fixed-toolbar').length,
        }
      })
      assert.deepEqual(bounds,{width,off:[],bars:1},'layout '+width+' '+JSON.stringify(bounds))
    }
    const open = async url=>{
      assert.equal((await page.goto(url)).status(),200)
      await field.waitFor(); await bodyField.waitFor(); await bar.waitFor()
      await page.locator('.sw-sync span').waitFor()
    }
    const before = await count()
    await open(list+'/create')
    await page.waitForTimeout(2100)
    assert.equal(await count(),before)
    assert.equal(writes.length,0)
    await field.fill('新建未保存的故事')
    await bodyField.click(); await page.keyboard.insertText('小路通向远方。')
    await button('阅读预览').click()
    await page.locator('.sw-reading').getByText('小路通向远方。').waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await count(),before)
    assert.equal(writes.length,0)
    await button('专注写作').click()
    await button('撤销').click()
    assert(!(await bodyField.innerText()).includes('小路通向远方。'))
    await button('重做').click()
    assert((await bodyField.innerText()).includes('小路通向远方。'))
    assert.equal(await field.inputValue(),'新建未保存的故事')
    await button('退出专注').click()
    const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===api)
    await page.locator('#action-save-draft').click()
    assert.equal((await (await created).json()).doc._status,'draft')
    await page.waitForURL(/posts\/\d+$/)
    console.log('PASS create GET, unsaved preview, draft save')

    await open(list+'/'+doc.id)
    const hero = page.locator('.sw-write-cover > img')
    await hero.waitFor()
    await page.waitForFunction(()=>document.querySelector('.sw-write-cover > img')?.naturalWidth>0)
    await page.locator('.sw-count').getByText(`${glyphs} 字 · 2 张图片`,{exact:true}).waitFor()
    await page.locator('.sw-publish-info').getByText(/已发布 · 另有修改/).waitFor()
    assert.equal(await page.getByText('历史版本',{exact:true}).last().getAttribute('href'),'/admin/collections/posts/'+doc.id+'/versions')
    if (!await page.locator('.sw-nav.nav--nav-open').count()) await page.locator('.template-default__nav-toggler').click()
    await page.waitForTimeout(450)
    await shot('01-电脑写作编辑器')
    await layout(1440,980)
    const instance = await bodyField.elementHandle()
    await button('专注写作').click()
    await shot('02-电脑专注写作')
    assert(!await hero.isVisible())
    await layout(1440,980)
    await button('退出专注').click()
    assert(await instance.evaluate(n=>n.isConnected))
    const checkpoint = writes.length
    await button('阅读预览').click()
    const reading=page.locator('.sw-reading')
    await reading.getByText(title,{exact:true}).waitFor()
    await page.waitForFunction(()=>document.querySelector('.sw-reading img')?.naturalWidth>0)
    assert.equal(await reading.locator('a,input,video,audio,iframe').count(),0)
    assert.equal(await reading.locator('img').count(),3)
    await shot('03-阅读预览')
    await button('返回写作').click()
    assert.equal(writes.length,checkpoint)
    assert.deepEqual(resources,[])
    assert.equal((await request(raw+'?depth=0',token)).visibility,'public')
    assert.equal((await latest()).visibility,'private')
    await request(raw+'?draft=true',bob.token,'GET',undefined,404)
    console.log('PASS live/draft isolation, preview, scoped thumbnails, history and focus')

    await page.locator('.template-default__nav-toggler').click()
    await page.waitForTimeout(350)
    for(const w of [1024,768,430,390,360,320]) await layout(w)
    await layout(390)
    await shot('04-手机写作编辑器')
    await button('专注写作').tap()
    await layout(390)
    await shot('05-手机专注写作')
    await page.evaluate(()=>window.scrollTo(0,620))
    const sticky=await page.evaluate(()=>{
      const box=s=>document.querySelector(s).getBoundingClientRect()
      return [box('.doc-controls').top,box('.doc-controls').bottom,box('.fixed-toolbar').top]
    })
    assert(sticky[0]===0 && Math.abs(sticky[1]-sticky[2])<=1, 'sticky '+sticky)
    await page.locator('.fixed-toolbar button').first().tap()
    await page.keyboard.press('Escape')
    await page.evaluate(()=>window.scrollTo(0,0))
    await button('退出专注').tap()
    await button('手记设置').tap()
    await shot('06-手机内容设置')
    await page.locator('#field-visibility').click()
    for(const name of ['公开','仅链接可见','密码阅读','私密 · 仅作者和管理员']) await page.getByRole('option',{name}).waitFor()
    await page.keyboard.press('Escape')
    await button('回到正文').tap()
    await page.waitForFunction(()=>document.activeElement?.classList.contains('ContentEditable__root'))
    await page.evaluate(()=>{window.scrollTo(0,0);document.documentElement.dataset.theme='dark'})
    await layout(1440,980)
    await shot('07-深色写作编辑器')
    await page.evaluate(()=>{document.documentElement.dataset.theme='light'})
    await layout(390)
    const cancelled = new Promise(resolve=>page.once('dialog',async d=>{await d.dismiss();resolve(d.message().includes('私密'))}))
    await page.locator('#action-save').tap()
    assert(await cancelled)
    assert.equal(writes.length,checkpoint)
    console.log('PASS 320–1440 layout, privacy options, publish cancellation')

    const autoSave = () => page.waitForResponse(r=>r.request().method()==='PATCH' &&
      new URL(r.url()).pathname===raw && new URL(r.url()).searchParams.get('autosave')==='true')
    await button('更换封面').tap()
    await page.locator('.sw-picker').getByAltText('阳光穿过林间').tap()
    await page.waitForFunction(()=>document.querySelector('.sw-write-cover img')?.alt==='阳光穿过林间')
    await button('移除封面').tap()
    await button('添加封面').tap()
    await page.locator('.sw-picker').getByAltText('从木船上看远山').tap()
    await hero.waitFor()
    const edited = autoSave()
    await field.fill('湖畔的第二天')
    await bodyField.locator('p').first().click()
    await page.keyboard.press('End'); await page.keyboard.insertText('风从山间吹来。')
    const caret=()=>page.evaluate(()=>{
      const s=getSelection()
      return [document.activeElement.className,s.anchorOffset,s.anchorNode?.textContent?.endsWith('风从山间吹来。')]
    })
    const anchor=await caret()
    assert(anchor[2])
    await button('专注写作').tap()
    await button('退出专注').tap()
    assert.deepEqual(await caret(),anchor)
    assert.equal((await edited).status(),200)
    assert(await instance.evaluate(n=>n.isConnected && n.innerText.includes('风从山间吹来。')))
    await page.locator('.sw-sync').getByText(/已自动保存/).waitFor()
    const saved = await latest()
    assert.equal(saved.title,'湖畔的第二天'); assert.equal(saved.cover,boat.id)
    assert(JSON.stringify(saved.body).includes('风从山间吹来。'))
    assert.equal(saved._status,'draft')
    assert.equal((await request(raw+'?depth=0',token)).cover,image.id)
    await request('/api/media/'+forest.id,token)
    const uploaded = autoSave()
    await page.locator('.sw-cover-upload input').setInputFiles('../samples/tent.jpg')
    await page.waitForFunction(()=>document.querySelector('.sw-write-cover img')?.alt==='手记封面')
    await page.locator('.sw-sync').getByText(/已自动保存/).waitFor()
    assert.equal((await uploaded).status(),200)
    assert.notEqual((await latest()).cover,boat.id)
    assert.deepEqual(errors,[])
    await page.getByLabel('返回手记',{exact:true}).click()
    await page.locator('.sw-catalog').waitFor()
    console.log('PASS inline input, cover picker/upload/unlink, real autosave, return to list')
    for(const slug of ['albums','music','videos','places','trips','moments']) {
      await page.goto(base+'/admin/collections/'+slug+'/create')
      await field.waitFor()
      await page.locator('#action-save-draft').waitFor()
      assert.equal(await bar.count(),0)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390),slug+' mobile width')
    }
    assert.deepEqual(errors,[])
    console.log('PASS other six mobile editors')
  } finally { await browser.close() }
}
