// Export only the fictional demo, with the browser's network disabled.
import {createRequire} from 'node:module'
import {mkdir,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
const folder='../previews/v5.4'
try{
  await mkdir(folder,{recursive:true})
  for(const width of [320,390,1366]){
    const mobile=width<600
    const page=await browser.newPage({viewport:{width,height:mobile?844:960},hasTouch:mobile,isMobile:mobile,
      colorScheme:mobile?'light':'dark',reducedMotion:'reduce',locale:'zh-CN'})
    await page.context().setOffline(true)
    await page.goto(pathToFileURL('../v5.4.html').href+'?guestbook=1')
    await page.getByText('提交留言').waitFor()
    await page.evaluate(()=>document.fonts.ready)
    const shot=async name=>{
      await page.waitForTimeout(250)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await writeFile(folder+'/'+width+'-'+name+'.jpg',await page.screenshot({type:'jpeg',quality:92}),{flag:'wx'})
    }
    await shot('board')
    if(width===390){
      await page.getByLabel('昵称').fill('听雨')
      await page.locator('#letters>form textarea').fill('远处的山雾散了，今天是个适合散步的日子。')
      await page.getByText('提交留言').tap()
      await page.getByText('演示：已模拟待审，未发送或保存。').waitFor()
      await page.evaluate(()=>window.scrollTo(0,0))
      await shot('pending')
    }
    if(width!==320){
      await page.locator('.respond').first().click()
      await page.locator('.threads textarea').fill('在山里听雨的那几天，我也常常想起小城的香樟树。')
      await page.locator('.threads').evaluate(el=>window.scrollBy(0,el.getBoundingClientRect().top-145))
      await page.mouse.move(0,0)
      await shot('reply')
    }
    await page.close()
  }
}finally{await browser.close()}
