import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { notes } from './field-notes.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function frontTest({base,folder,addImage,content,uploadNode,publish,request}) {
  const long = '穿过山谷之后，' + 'MorningLight'.repeat(12)
  const first = await publish({title:long,category:'tech',body:content('长文测试')})
  const plain = await request('/')
  assert(plain.includes(long) && !plain.includes('/cover') && !plain.includes('class="strip"'))
  for (const title of ['书架旁的光','一条旧街','窗外的雨']) {
    await publish({title,category:'life',body:content('日常随笔。')})
  }
  const ids = []
  for (const note of notes.toReversed()) {
    const body = content('')
    const paragraph = text => content(text).root.children[0]
    body.root.children = []
    for (const block of note.blocks) {
      if (block.photo) body.root.children.push(uploadNode(await addImage(block.photo,block.caption)))
      else if (block.heading) body.root.children.push({...paragraph(block.heading),type:'heading',tag:'h2'})
      else if (block.quote) body.root.children.push({...paragraph(block.quote),type:'quote'})
      else if (block.code) {
        const node = paragraph(block.code)
        node.children[0].format=16
        body.root.children.push(node)
      } else if (block.list) body.root.children.push({type:'list',version:1,tag:'ol',listType:'number',start:1,
        children:block.list.map((text,i)=>({...paragraph(text),type:'listitem',value:i+1}))})
      else body.root.children.push(paragraph(block))
    }
    const cover = note.cover && (await addImage(note.cover,note.title)).id
    ids.unshift(await publish({cover,body,title:note.title,category:note.category}))
  }
  const home=await request('/')
  const second=await request('/?page=2')
  assert(!home.includes(long) && second.includes(long))
  for (const html of [home,second,await request('/?category=travel')]) {
    assert(!/未发布修改|另一位作者的草稿|手机上还没写完|电脑保存的版本|\/api\/media\/|@example.test/.test(html))
  }
  await request('/?category=unknown',null,'GET',undefined,404)
  await request('/?page=0',null,'GET',undefined,404)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  try {
    for (const [width,height] of [[320,640],[390,844],[768,1024],[1366,900],[1920,1080]]) {
      const mobile=width<800
      const page=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,
        locale:'zh-CN',reducedMotion:'reduce',colorScheme:'light'})
      page.setDefaultTimeout(9000)
      page.on('pageerror',e=>errors.push(e.name))
      page.on('response',res=>{if(res.status()>=400)errors.push(new URL(res.url()).pathname)})
      await page.route('**/*',route=>route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
      const check=async (name,fullPage=false)=>{
        const actual=await page.evaluate(async()=>{
          await document.fonts.ready
          await document.fonts.load('29px Ink','山外手记')
          for(const img of document.images){
            if (!img.offsetWidth) continue
            img.loading='eager'
            await img.decode()
            if (!/^\/p\/\d+\/(cover|photos\/\d+)$/.test(img.getAttribute('src'))) throw Error('Unexpected image URL')
          }
          return document.documentElement.scrollWidth
        })
        assert(actual<=width,`${name}: ${actual} > ${width}`)
        if (name && [390,1366].includes(width)) await page.screenshot({path:path.join(folder,`${width}-${name}.jpg`),quality:91,fullPage})
      }
      await page.goto(base+'/')
      const css=()=>page.evaluate(()=>getComputedStyle(document.body).backgroundColor)
      const light=await css()
      assert.equal(await page.locator('.entry').count(),9)
      assert.equal(await page.locator('.strip button').count(),4)
      await check('home')
      assert(await page.getByLabel('自动轮播').isVisible())
      await page.getByLabel('下一张').click()
      await page.getByRole('heading',{level:1,name:notes[1].title}).waitFor()
      assert.equal(await page.locator('.caption a').getAttribute('href'),'/p/'+ids[1])
      await check('selected')
      await page.keyboard.press('ArrowLeft')
      assert.match(await page.locator('h1').innerText(),/山川湖海/)
      await page.getByLabel('自动轮播').click()
      await page.getByLabel('暂停轮播').waitFor()
      await page.locator('.source').focus()
      await page.getByLabel('自动轮播').waitFor()
      await page.locator('.pill').click()
      await page.waitForFunction(()=>scrollY>100 && !document.querySelector('.bar.clear'))
      await check('cards')
      await page.emulateMedia({colorScheme:'dark'})
      assert.notEqual(await css(),light)
      await check('dark')
      await page.emulateMedia({colorScheme:'light'})
      await page.locator('.heading').getByText('旅行',{exact:true}).click()
      await page.waitForURL('**/?category=travel#notes')
      assert.deepEqual(await page.locator('.entry h3').allTextContents(),[notes[0].title,notes[1].title,notes[5].title])
      await check()
      await page.locator('.entry').first().click()
      await page.waitForURL(base+'/p/'+ids[0])
      assert.equal(await page.locator('article h1').innerText(),notes[0].title)
      assert.match(await page.locator('.meta').innerText(),/林舟/)
      assert.equal(await page.locator('article blockquote').count(),1)
      assert.equal(await page.locator('article figure img[loading=lazy]').count(),2)
      await check('story',true)
      await page.emulateMedia({colorScheme:'dark'})
      assert.notEqual(await css(),light)
      await check('story-dark')
      await page.waitForFunction(()=>document.querySelector('.back').href.includes('category=travel'))
      await page.locator('.back').click()
      await page.waitForURL('**/?category=travel#entry-'+ids[0])
      if(mobile){
        await page.getByLabel('打开导航').tap()
        await page.getByLabel('收起导航').waitFor()
      }
      await page.locator('#navigation').getByText('技术笔记').click()
      await page.waitForURL('**/?category=tech#notes')
      assert.equal(await page.locator('.entry').count(),2)
      assert.equal(await page.locator('.entry img').count(),0)
      await check()
      await page.locator('.entry').first().click()
      await page.locator('article code').waitFor()
      assert.equal(await page.locator('article ol li').count(),3)
      await check('tech')
      await page.goto(base+'/?page=2')
      assert.equal(await page.locator('.entry').count(),1)
      await page.locator('.entry').click()
      await page.waitForURL(base+'/p/'+first)
      assert.equal(await page.locator('h1').innerText(),long)
      await check()
      await page.waitForFunction(()=>document.querySelector('.back').href.includes('page=2'))
      await page.locator('.back').click()
      await page.waitForURL('**/?page=2#entry-'+first)
      await page.close()
      console.log('PASS V4 cover, controls, themes, sections, reading, no cover, pagination & overflow',width)
    }
    assert.deepEqual(errors,[])
    console.log('PASS V4 screenshots',folder)
  } finally {await browser.close()}
}
