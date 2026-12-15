import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')

export async function likeBrowser({base,article}){
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const url=base+'/p/'+article.id+'#likes'
  const errors=[]
  const button=page=>page.locator('#likes button')
  async function expect(page,liked,count){
    await page.locator('#likes button[aria-busy=false][aria-pressed='+liked+']').getByText(String(count),{exact:true}).waitFor()
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  try{
    for(const width of [320,390,1366]){
      const mobile=width<600
      const context=await browser.newContext({viewport:{width,height:mobile?844:900},hasTouch:mobile,isMobile:mobile,
        reducedMotion:mobile?'reduce':'no-preference',colorScheme:mobile?'light':'dark',locale:'zh-CN'})
      context.setDefaultTimeout(12000)
      context.on('weberror',event=>errors.push(event.error().name))
      const page=await context.newPage()
      await page.goto(url)
      await expect(page,false,0)
      assert.equal((await context.cookies()).filter(c=>c.name.startsWith('sw-like')).length,0)
      assert((await button(page).boundingBox()).height>=44)
      if(width===390){
        const other=await context.newPage()
        await other.goto(url)
        await expect(other,false,0)
        await Promise.all([page,other].map(p=>button(p).evaluate(b=>{b.click();b.click()})))
        await expect(other,true,1)
        await expect(page,true,1)
        await other.close()
      }else if(mobile)await button(page).tap()
      else await button(page).press('Enter')
      await expect(page,true,1)
      await page.reload()
      await expect(page,true,1)
      if(width===390){
        // Drop the response after the server commits, then recover with a read, not a toggle.
        await page.route('**/likes',async route=>{await route.fetch();await route.abort()},{times:1})
        await button(page).tap()
        await page.locator('#likes [role=alert]').waitFor()
        await page.getByRole('button',{name:'重新获取'}).tap()
      }else if(mobile)await button(page).tap()
      else await button(page).press('Space')
      await expect(page,false,0)
      await page.reload()
      await expect(page,false,0)
      assert.equal((await context.cookies()).filter(c=>c.name.startsWith('sw-like')).length,0)
      await context.close()
      console.log('PASS likes, reload, cancel, keyboard/touch, layout',width)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
