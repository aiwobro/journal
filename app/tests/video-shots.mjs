import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const url=pathToFileURL('../v6.3.html').href
const dest='../previews/v6.3/成片/'
await mkdir(dest,{recursive:true})
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage','--disable-audio-output']})
try{
  for(const width of [320,390,1366]){
    const mobile=width<500
    const page=await browser.newPage({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile,
      colorScheme:width===320?'dark':'light',locale:'zh-CN',reducedMotion:'reduce'})
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
    async function shot(name){
      const path=dest+width+'-'+name+'.jpg'
      await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>{i.loading='eager';return i.decode()}))})
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await writeFile(path,await page.screenshot({type:'jpeg',quality:90}),{flag:'wx'})
      console.log('PASS screenshot',path)
    }
    await page.goto(url+'?videos=1')
    await page.locator('.portfolio').first().waitFor()
    await shot('films')
    await page.locator('.portfolio').nth(width===390?1:0).click()
    await page.locator('.filmScreen button').waitFor()
    await shot(width===390?'portrait':'film')
    if(width!==320){
      await page.goto(url+'?post=1')
      await page.locator('.filmScreen button').waitFor()
      await page.locator('.filmScreen').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
      await shot('inline')
    }
    await page.close()
  }
}finally{await browser.close()}
