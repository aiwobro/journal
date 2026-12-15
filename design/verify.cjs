// Usage: node design/verify.cjs. Uses an existing Playwright and browser.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const dir=path.resolve(__dirname,'..','previews');
const url=pathToFileURL(path.resolve(__dirname,'..','index.html')).href;
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--disable-dev-shm-usage']});
 try{
 const p=await browser.newPage({reducedMotion:'reduce',offline:true});p.setDefaultTimeout(3500);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,200))});
 const tap=(action,scope='')=>p.locator(`${scope} [data-action="${action}"]`).first().click();
 const paint=async()=>{await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(im=>im.decode()))})};
 await p.goto(url);await tap('collapse');
 for(const [width,height] of [[1366,900],[390,844],[320,720],[768,1024],[1024,768]]){
  await p.setViewportSize({width,height});
  for(const k of 'ABCDEF'){
   await p.keyboard.press(k);await p.waitForSelector(`body.${k}`);await paint();
   const w=await p.evaluate(()=>document.documentElement.scrollWidth);if(w!==width)errors.push(`Overflow ${width} ${k}: ${w}`);
   if([1366,390].includes(width)){
    await p.locator('#picker').evaluate(e=>e.style.visibility='hidden');
    await p.screenshot({path:path.join(dir,`${k}-${width}.jpg`),type:'jpeg',quality:91});
    await p.locator('#picker').evaluate(e=>e.style.visibility='');
   }
  }
 }
 await p.setViewportSize({width:390,height:844});await tap('collapse');
 for(const k of 'ABCDEF'){
  await tap('mode:'+k);await p.waitForSelector(`body.${k}`);
  await tap('menu');await tap('tech','#panel');await tap('read:1','#panel');await tap('like:1');await p.keyboard.press('Escape');
 }
 await tap('mode:B');await tap('next');assert.equal(await p.locator('.cineText h1').textContent(),'京都，沿着灯亮的方向走。');await tap('prev');
 await tap('mode:C');await tap('music','.player');await p.waitForSelector('body.sounding');await tap('music','.player');
 await tap('mode:D');await tap('filter:1');assert.equal(await p.locator('#logs .row').count(),2);
 await tap('search');await p.fill('#query','京都');await tap('read:2','#panel');await tap('backSearch','#panel');assert.equal(await p.inputValue('#query'),'京都');assert.equal(await p.locator('#results button').count(),1);await p.fill('#query','夏夜');await tap('read:4','#panel');await p.fill('#password input','bad');await p.press('#password input','Enter');await p.waitForSelector('#err:not(:empty)');await p.fill('#password input','0618');await p.press('#password input','Enter');await p.waitForSelector('article');
 await p.fill('#note input','<try>');await p.press('#note input','Enter');assert.equal(await p.locator('#replies').textContent(),'<try>');await tap('close');await tap('menu');await tap('album','#panel');await tap('pic:2','#panel');await tap('pic:3','#panel');await tap('close');await tap('menu');await tap('board','#panel');await p.fill('#note input','留言测试');await p.press('#note input','Enter');assert.match(await p.locator('#replies').textContent(),/留言测试/);
 assert.deepEqual(errors,[]);console.log('PASS: 6 designs × 5 widths, 12 screenshots, navigation, search, album, filters, likes, comments, guestbook, lock demo, music, slideshow.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
