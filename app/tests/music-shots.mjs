import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const url=pathToFileURL('../v6.2.html').href
const dest='../previews/v6.2/成片/'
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
    await page.goto(url+'?music=1')
    await page.locator('.trackStart').first().waitFor()
    await page.locator('.musicIntro').click()
    await shot(width===320?'music-dark':'music')
    await page.locator('.trackStart').first().click()
    await page.waitForFunction(()=>document.querySelector('audio')?.currentTime>0.2)
    await page.getByText('展开',{exact:true}).click()
    const progress=page.getByLabel('播放进度')
    const {width:w,height:h}=await progress.boundingBox()
    await progress.click({position:{x:w*0.34,y:h/2}})
    await shot('player')
    if(width!==320){
      await page.getByText('收起',{exact:true}).click()
      if(mobile)await page.getByLabel('打开导航').click()
      await page.locator('#navigation').getByText('相册',{exact:true}).click()
      await page.locator('.portfolio').first().waitFor()
      await page.locator('.portfolio').first().click()
      await page.locator('.albumHero').waitFor()
      assert(await page.locator('audio').evaluate(a=>!a.paused))
      await shot('album-listening')
    }
    await page.close()
  }
}finally{await browser.close()}
