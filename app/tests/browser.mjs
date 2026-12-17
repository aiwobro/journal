import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function browserTest({ base, folder, id, password, published }) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || undefined, args: ['--disable-dev-shm-usage'],
  })
  const faults = []
  let uploaded
  const shot = async (page, name, photoCount) => {
    const badImages = await page.evaluate(async () => {
      await document.fonts.ready
      const images=[...document.images].filter(img=>img.src && img.offsetWidth>0)
      const failed=[]
      await Promise.all(images.map(async img=>{
        img.loading='eager'
        try {await img.decode()}catch{failed.push(new URL(img.src).pathname.slice(0,60))}
      }))
      return failed
    })
    assert.deepEqual(badImages,[])
    // Mobile browsers may grow innerWidth to fit an overflowing image.
    const viewport = page.viewportSize().width
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      photos: [...document.querySelectorAll('[contenteditable=true] img, article img')].map(img => {
        const box = img.getBoundingClientRect()
        const frame = img.closest('[contenteditable=true], article').getBoundingClientRect()
        return { left: box.left, right: box.right, width: box.width,
          inside: box.left >= frame.left - 1 && box.right <= frame.right + 1 }
      }),
    }))
    assert(layout.width <= viewport + 1, JSON.stringify(layout))
    assert.equal(layout.photos.length, photoCount)
    assert(layout.photos.every(p => p.left >= 0 && p.right <= viewport + 1 && p.width > 100 && p.inside), JSON.stringify(layout))
    if (name) await page.screenshot({ path: path.join(folder, name+'.jpg'), quality: 91, fullPage: true })
  }
  try {
    for (const width of (published ? [390] : [390, 1366])) {
      const phone=width===390
      const page=await browser.newPage({
        viewport:{width,height:phone ? 844 : 920}, isMobile:phone, hasTouch:phone,
        locale:'zh-CN', reducedMotion:'reduce', colorScheme:'light',
      })
      page.setDefaultTimeout(10000)
      page.on('pageerror', err => faults.push(err.name))
      await page.route('**/*',route => route.request().url().startsWith(base+'/') ? route.continue() : route.abort())
      if(published) {
        await page.goto(base+'/p/'+id)
        await page.waitForSelector('article figure img')
        assert.equal(await page.locator('article img').count(),3)
        assert.deepEqual(await page.locator('article figcaption').allTextContents(),['从木船上看远山','阳光穿过林间'])
        assert((await page.innerText('article')).includes('旅途中的湖水'))
        await shot(page,'reader',3)
        await page.setViewportSize({width:320,height:700})
        await shot(page,null,3)
      } else {
        await page.goto(base+'/admin/login')
        await page.locator('input[type=email],input[name=email]').first().fill('alice@example.test')
        await page.fill('input[type=password]',password)
        await page.press('input[type=password]','Enter')
        await page.waitForURL(base+'/admin')
        await page.goto(base+'/admin/collections/posts/'+id)
        const title=page.locator('input[name=title]')
        await title.waitFor()
        await page.locator('[contenteditable=true]').first().waitFor()
        assert((await page.innerText('body')).includes('清晨的湖水'))
        if(phone) {
          const save=page.waitForResponse(res=>res.request().method()==='PATCH'&&res.url().includes('/api/posts/'+id))
          await title.fill('在多洛米蒂，等一场晨雾')
          await title.blur()
          const titleSaved=await save
          assert.equal(titleSaved.status(),200)
          assert.match(titleSaved.request().postData(),/"updatedAt":"[0-9]{4}-/, 'missing form revision timestamp')
        } else {
          assert.equal(await title.inputValue(),'在多洛米蒂，等一场晨雾')
        }
        await page.waitForFunction(()=>document.querySelectorAll('img[src*="/api/media/file/"]').length>=3)
        await page.waitForFunction(()=>!document.querySelector('.doc-controls')?.textContent.includes('保存中'))
        await page.waitForTimeout(300)
        if (phone) {
          await shot(page,'phone',2)
          await page.setViewportSize({width:320,height:700})
          await shot(page,null,2)
          await page.setViewportSize({width:390,height:844})
          const end = page.locator('[contenteditable=true] p').last()
          await end.tap()
          // Move the active editor caret, not the paragraph element, to the end.
          await page.keyboard.press('Control+End')
          await page.locator('[data-dropdown-key="add"]').tap()
          await page.locator('[data-item-key="upload"]').tap()
          await page.locator('.list-drawer .list-header__create-new-button').tap()
          await page.locator('.file-field input[type=file]').setInputFiles('../samples/peak.jpg')
          await page.locator('input[name=alt]').fill('山脊上的光')
          const [response, saved] = await Promise.all([
            page.waitForResponse(res => res.request().method()==='POST' && new URL(res.url()).pathname==='/api/media'),
            page.waitForResponse(res => res.request().method()==='PATCH' && res.url().includes('/api/posts/'+id)),
            page.getByRole('button',{name:'保存',exact:true}).last().tap(),
          ])
          assert.equal(response.status(),201)
          assert.equal(saved.status(),200)
          uploaded=(await response.json()).doc.filename
          assert.match(uploaded,/^[a-f0-9-]{36}\.webp$/)
          await page.locator('[contenteditable=true] img[src*="'+uploaded+'"]').waitFor()
          await page.waitForFunction(()=>!document.querySelector('.doc-controls')?.textContent.includes('保存中'))
          await page.getByText('成功创建 图片',{exact:true}).waitFor({state:'hidden'})
          await shot(page,'uploaded',3)
          console.log('PASS mobile toolbar → file input → draft autosave')
        } else {
          await page.locator('[contenteditable=true] img[src*="'+uploaded+'"]').waitFor()
          assert((await page.locator('[contenteditable=true]').first().innerText()).includes('等太阳越过山脊，我们沿着湖边的小路走回去。'))
          await shot(page,'desktop',3)
        }
        await page.goto(base+'/admin/collections/posts')
      }
      await page.close()
    }
    assert.deepEqual(faults,[])
    console.log('PASS browser:',published?'reader':'mobile edit → desktop resume',folder)
  } finally {
    await browser.close()
  }
}
