// Screenshots are only from the synthetic offline demo, never a CMS test directory.
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
const folder='../previews/v5.3'
try{
  await mkdir(folder,{recursive:true})
  for(const width of [320,390,1366]){
    const mobile=width<600
    const page=await browser.newPage({viewport:{width,height:mobile?844:900},hasTouch:mobile,isMobile:mobile,
      colorScheme:mobile?'light':'dark',reducedMotion:'reduce',locale:'zh-CN'})
    await page.context().setOffline(true)
    await page.goto(pathToFileURL('../v5.3.html').href+'?post=1#likes')
    const like=page.locator('#likes button')
    await like.waitFor()
    await page.evaluate(async()=>{await document.fonts.ready;for(const i of document.images){i.loading='eager';await i.decode()}})
    const shot=async name=>{
      await page.locator('#likes').evaluate(el=>scrollBy({top:el.getBoundingClientRect().top-(innerWidth<600?218:250),behavior:'instant',left:0}))
      await page.waitForTimeout(200)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      const jpeg=await page.screenshot({type:'jpeg',quality:92})
      await writeFile(folder+'/'+width+'-'+name+'.jpg',jpeg,{flag:'wx'})
    }
    await shot('like')
    await like.click()
    assert.equal(await like.getAttribute('aria-pressed'),'true')
    if(width!==320)await shot('liked')
    await page.close()
  }
}finally{await browser.close()}
