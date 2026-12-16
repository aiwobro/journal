import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const url=pathToFileURL('../v6.4.html').href
const dest='../previews/v6.4/足迹/'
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
    await page.goto(url+'?map=1')
    await page.locator('.atlasSurface svg path').first().waitFor({state:'attached'})
    await shot('map')
    await page.getByLabel('旅程',{exact:true}).selectOption('1')
    await page.locator('#chosenTrip').click()
    await page.locator('path[stroke-dasharray]').waitFor({state:'attached'})
    await shot('trip')
    if(width!==320){
      await page.locator('.travelLinks a').first().click()
      await page.getByRole('heading',{name:'雾湖初醒'}).waitFor()
      await page.locator('.atlasSurface svg path').first().waitFor({state:'attached'})
      await shot('place')
    }
    await page.close()
  }
}finally{await browser.close()}
