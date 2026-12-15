import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')
const url=pathToFileURL('../v6.1.html').href
const folder='../previews/v6.1/'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
try{
  for(const width of [320,390,1366]){
    const mobile=width<600
    const page=await browser.newPage({viewport:{width,height:mobile?844:920},colorScheme:width===390?'light':'dark',locale:'zh-CN',isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'})
    await page.route('**/*',r=>r.request().url().split('?')[0]===url?r.continue():r.abort())
    const snap=async name=>{
      assert(await page.evaluate(async()=>{
        await document.fonts.ready
        for(const img of document.images){img.loading='eager';await img.decode()}
        return document.documentElement.scrollWidth<=innerWidth
      }))
      await writeFile(folder+width+'-'+name+'.jpg',await page.screenshot({type:'jpeg',quality:90}),{flag:'wx'})
    }
    await page.goto(url+'?albums=1')
    await page.locator('.portfolio').first().waitFor()
    await snap('albums')
    if(width>320){
      await page.locator('.portfolio').first().click()
      await page.locator('.albumHero').waitFor()
      await snap('album')
      await page.locator('[data-photo="1"]').click()
      await page.locator('.viewer[open] img').waitFor()
      await snap('viewer')
    }
    await page.close()
  }
  console.log('PASS album screenshots, local only')
}finally{await browser.close()}
