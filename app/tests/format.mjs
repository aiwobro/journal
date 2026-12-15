import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { extras, gallery, intro, markdown, title } from './structured.mjs'
const { chromium }=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function formatTest({base,folder,token,password,request,content,uploadNode,images}) {
  const draft=await request('/api/posts?draft=true',token,'POST',{
    title,category:'travel',body:content(intro),cover:images[2].id,_status:'draft',
  },201)
  const id=draft.doc.id, raw='/api/posts/'+id, read='/p/'+id
  const latest=()=>request(raw+'?draft=true&depth=0',token)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const faults=[]
  async function newPage(width) {
    const phone=width<720
    const page=await browser.newPage({viewport:{width,height:phone?844:900},isMobile:phone,hasTouch:phone,
      locale:'zh-CN',colorScheme:'light',reducedMotion:'reduce'})
    page.setDefaultTimeout(12000)
    page.on('pageerror',err=>{faults.push(err.name);console.log('page error',err.name,err.message.slice(0,100))})
    await page.route('**/*',route=>{
      const req=route.request()
      if(req.url().startsWith(base+'/'))return route.continue()
      faults.push(req.resourceType());return route.abort()
    })
    return page
  }
  async function fit(page){
    const width=await page.evaluate(()=>document.documentElement.scrollWidth)
    assert(width<=page.viewportSize().width+1,'overflow: '+width+' vs '+page.viewportSize().width)
  }
  const save=page=>page.waitForResponse(res=>res.request().method()==='PATCH'&&res.url().includes(raw))
  const shot=async(page,name,fullPage=false)=>{
    await page.evaluate(()=>document.fonts.ready)
    await fit(page)
    await page.screenshot({path:path.join(folder,`${page.viewportSize().width}-${name}.jpg`),quality:90,fullPage})
  }
  async function edit(width) {
    const page=await newPage(width)
    await page.goto(base+'/admin/login')
    await page.fill('input[type=email]', 'alice@example.test')
    await page.fill('input[type=password]',password)
    await page.press('input[type=password]','Enter')
    await page.waitForURL(base+'/admin')
    await page.goto(base+'/admin/collections/posts/'+id)
    await page.locator('.format-bar').waitFor()
    return page
  }
  try {
    const phone=await edit(390)
    await phone.getByText('导入 Markdown',{exact:true}).tap()
    await phone.locator('.markdown-import textarea').fill(markdown)
    const autosave=save(phone)
    await phone.getByText('追加到正文',{exact:true}).tap()
    await phone.locator('[contenteditable=true] table').first().waitFor()
    assert.equal((await autosave).status(),200)
    await fit(phone)
    const imported=(await latest()).body
    assert.equal(imported.root.children[0].children[0].text,intro)
    assert(imported.root.children.some(n=>n.fields?.blockType==='snippet'))
    const mobileTable=phone.locator('[contenteditable=true] table').first()
    async function resize(page,table,label,selector,count) {
      const row=label==='删除当前行'?2:1
      const col=label==='删除当前列'?1:0
      await table.locator('tr').nth(row).locator('td').nth(col).tap()
      await page.getByRole('button',{name:label,exact:true}).tap()
      console.log('table action',label,await table.locator('tr').evaluateAll(rows=>rows.map(r=>[r.cells.length,r.querySelectorAll('th').length])))
      await page.waitForFunction(([selector,count])=>document.querySelectorAll('[contenteditable=true] table')[0].querySelectorAll(selector).length===count,[selector,count])
      await fit(page)
    }
    await resize(phone,mobileTable,'下方加行','tr',5)
    await resize(phone,mobileTable,'右侧加列','tr:first-of-type th',6)
    await resize(phone,mobileTable,'删除当前列','tr:first-of-type th',5)
    await resize(phone,mobileTable,'删除当前行','tr',4)
    await phone.waitForTimeout(3000)
    console.log('PASS mobile add/remove rows and columns')
    await phone.setViewportSize({width:320,height:710})
    await fit(phone)
    await phone.close()
    console.log('PASS mobile Markdown append, table and code autosave, retain original text')
    const desktop=await edit(1366)
    await desktop.locator('[contenteditable=true] table').first().waitFor()
    assert.match(await desktop.locator('[contenteditable=true]').first().innerText(),/民宿/)
    const saved=save(desktop)
    await desktop.getByText('＋ 表格',{exact:true}).click()
    await desktop.waitForFunction(()=>document.querySelectorAll('[contenteditable=true] table').length===2)
    assert(await desktop.evaluate(()=>Boolean(window.getSelection()?.anchorNode?.parentElement?.closest('th, td'))))
    await desktop.keyboard.insertText('补充记录')
    assert.equal((await saved).status(),200)
    await desktop.waitForTimeout(2200)
    const current=await latest()
    assert(JSON.stringify(current.body).includes('补充记录'))
    assert.equal(current.body.root.children.filter(n=>n.type==='table').length,2)
    await desktop.close()
    console.log('PASS desktop resumption, insert new table and edit cell')
    const body=current.body
    body.root.children=body.root.children.filter(node=>!(node.type==='table'&&JSON.stringify(node).includes('补充记录')))
    const photoNodes=images.map((image,i)=>({...uploadNode(image),fields:{caption:gallery[i][1],place:gallery[i][2]}}))
    const nodes=body.root.children
    nodes.splice(2,0,...photoNodes)
    nodes.push(...extras.map(f=>({type:'block',format:'',version:2,fields:{...f,id:randomBytes(12).toString('hex')}})))
    const unsafe=structuredClone(body)
    unsafe.root.children.push({type:'paragraph',version:1,children:[{type:'link',version:3,fields:{linkType:'custom',url:'javascript:bad'},children:[]}]})
    await request(raw+'?draft=true',token,'PATCH',{updatedAt:current.updatedAt,_status:'draft',body:unsafe},400)
    await request(raw,token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'published',body})
    const privateBody=structuredClone(body)
    privateBody.root.children.find(n=>n.type==='upload').fields={caption:'非公开图注',place:'非公开位置'}
    await request(raw+'?draft=true&autosave=true',token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'draft',body:privateBody})
    const html=await request(read)
    assert(html.includes('清晨的船头') && html.includes('湖心') && !/非公开图注|非公开位置|\/api\/media\//.test(html))
    console.log('PASS restricted links, unpublished captions and locations')
    for(const width of [320,390,768,1366,1920]) {
      const page=await newPage(width)
      await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:base})
      await page.goto(base+read)
      await page.locator('.outline summary').waitFor()
      if(width>=1220) await page.locator('.outline nav').waitFor()
      await page.evaluate(async()=>{for(const img of document.images){img.loading='eager';await img.decode()}})
      await fit(page)
      assert.equal(await page.locator('table th').count(),5)
      assert.equal(await page.locator('table tr').count(),4)
      assert.equal(await page.locator('.tasks input:checked').count(),2)
      assert.equal(await page.locator('.gallery img').count(),3)
      assert.equal(await page.locator('h4').innerText(),'按拍摄日整理')
      assert.equal(await page.locator('a[rel~="noreferrer"]').count(),1)
      assert(await page.locator('code .keyword').count())
      assert.match(await page.locator('.callout').innerText(),/提示/)
      if(width===390||width===1366)await shot(page,'structured',true)
      if(width<1220)await page.locator('.outline summary').click()
      await page.locator('.outline a').getByText('两个人的旅行账本').click()
      await page.waitForFunction(()=>document.querySelector('.reading-progress').value>0)
      if(width<720)assert(await page.locator('.tableFrame').evaluate(t=>{t.scrollLeft=100;return t.scrollLeft>0}))
      await page.locator('.tableFrame').evaluate(t=>{t.scrollLeft=0})
      if(width===390||width===1366)await shot(page,'table')
      await page.getByText('复制代码',{exact:true}).click()
      await page.getByText('已复制',{exact:true}).waitFor()
      assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/const trip/)
      await page.locator('.fold summary').click()
      assert(await page.locator('.fold p').isVisible())
      await page.emulateMedia({colorScheme:'dark'})
      await page.locator('h4').evaluate(el=>el.scrollIntoView())
      if(width===390||width===1366)await shot(page,'snippet')
      await page.locator('a[data-photo]').first().click()
      await page.locator('dialog[open] img').waitFor()
      if(width===390) {
        const touch=await page.context().newCDPSession(page)
        for(const [type,x] of [['touchStart',320],['touchMove',240],['touchMove',110],['touchEnd',0]]) {
          await touch.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y:400}]:[]})
        }
        await page.locator('.viewerCaption').getByText(/北岸/).waitFor()
      } else await page.getByLabel('下一张照片').click()
      assert.match(await page.locator('.viewerCaption').innerText(),/北岸/)
      await page.locator('dialog img').evaluate(img=>img.decode())
      if(width===390||width===1366)await shot(page,'gallery')
      await page.keyboard.press('Escape')
      await page.locator('dialog').waitFor({state:'hidden'})
      await page.close()
      console.log('PASS V4.1 structured article, table, TOC, clipboard, gallery',width)
    }
    assert.deepEqual(faults,[])
    await request(raw,token,'PATCH',{updatedAt:(await latest()).updatedAt,_status:'draft'})
    await request(read,null,'GET',undefined,404)
    for(const image of images)await request(read+'/photos/'+image.id,null,'GET',undefined,404)
    console.log('PASS V4.1 withdrawal and screenshots',folder)
  } finally {await browser.close()}
}
