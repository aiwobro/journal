// Set PLAYWRIGHT_PATH and CHROME_BIN to use a local installation.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright-core');
const {pathToFileURL}=require('node:url');
const url=pathToFileURL(path.resolve(__dirname,'../../v2.html')).href;
const dir=path.resolve(__dirname,'../../previews/v2');fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--disable-dev-shm-usage']});
 try{
  const p=await browser.newPage({offline:true,reducedMotion:'reduce',colorScheme:'light'});
  const errors=[];
  p.setDefaultTimeout(4200);
  p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
  p.on('console',m=>{if(['error','warning'].includes(m.type()))errors.push(m.text().slice(0,180))});
  const paint=()=>p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(el=>el.decode()));await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))});
  const snap=async name=>{await paint();await p.screenshot({path:path.join(dir,name+'.jpg'),type:'jpeg',quality:92})};
  const tap=(action,scope='')=>p.locator(`${scope} [data-action="${action}"]`).first().click();
  const color=()=>p.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  const check=async name=>{const [w,sw]=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth]);if(sw!==w)errors.push(`overflow ${w} ${name}: ${sw}`)};
  const y=()=>p.evaluate(()=>scrollY);
  const start=async(width,height)=>{await p.setViewportSize({width,height});await p.emulateMedia({colorScheme:'light'});await p.goto(url);await p.reload();await p.waitForSelector('#cover');await paint()};
  for(const [width,height] of [[1366,900],[390,844],[320,680],[768,1024],[1024,768]]){
   await start(width,height);const capture=width===390||width===1366;
   const screen=async view=>{await check(view);if(capture)await snap(`${width}-${view}`)};
   await screen('cover');await tap('next');await screen('feature');await p.click('.actions a');await p.waitForSelector('article');assert.equal(await p.locator('dialog[open]').count(),0);await check('kyoto');
   await tap('back');await p.waitForSelector('#cover');assert.match(await p.innerText('.caption h1'),/京都/);await tap('prev');await tap('explore');await screen('cards');assert(await p.locator('.hello h2').evaluate(el=>el.offsetHeight<parseFloat(getComputedStyle(el).lineHeight)*1.4));
   const initial=await color();await p.emulateMedia({colorScheme:'dark'});assert.notEqual(await color(),initial);await screen('dark');await p.emulateMedia({colorScheme:'light'});
   await p.click('.lead');await p.waitForSelector('.storyHead');await screen('story');await p.goBack();await p.waitForSelector('#cover');
   await p.click('.techCard');await p.waitForSelector('.columns');await screen('tech');await p.goBack();await p.waitForSelector('#cover');
   await p.click('.mini a:nth-child(2)');await screen('album');await p.click('.gallery button');await tap('pic:1','dialog');await p.keyboard.press('Escape');await p.goBack();await p.waitForSelector('#cover');
   await p.click('footer a[href="#/about"]');await check('about');await p.click('.sub .soft');await screen('board');
   console.log(`checked ${width}px`);
  }
  await start(390,844);
  await tap('theme');assert.equal(await p.locator('header path[d="undefined"]').count(),0);await tap('set:light');await tap('theme');await tap('set:dark');const dark=await color();await p.reload();await p.waitForSelector('#cover');assert.equal(await color(),dark);
  await tap('theme');await tap('set:system');assert.notEqual(await color(),dark);
  await tap('explore');await tap('music','.player');await p.waitForSelector('#listening:not([hidden])');
  const before=await y();assert(before>600);
  await p.click('.lead');await p.waitForSelector('.storyHead');assert.equal(await y(),0);assert(p.url().endsWith('#/post/braies'));
  const direct=p.url();await p.waitForSelector('body.playing');await p.waitForSelector('#listening:visible');assert.equal(await p.evaluate(()=>audio.state),'running');
  await tap('like');await tap('comment');await p.fill('#reply textarea','<abc>');await p.click('#reply button');assert.equal(await p.innerText('#comments p'),'<abc>');
  await p.goBack();await p.waitForSelector('.lead');assert(Math.abs((await y())-before)<=2);await p.goForward();await p.waitForSelector('.storyHead');assert.equal(await p.innerText('#comments p'),'<abc>');
  await tap('music','#listening');await p.goBack();await p.waitForSelector('.lead');await tap('search');await p.fill('#q','京都');await p.click('#matches a');await tap('back');await p.waitForSelector('#q');assert.equal(await p.inputValue('#q'),'京都');await tap('close');
  await p.click('.mini a:last-child');await p.fill('#gate input','1');await p.press('#gate input','Enter');assert(await p.innerText('#err'));await p.fill('#gate input','0618');await p.press('#gate input','Enter');await p.waitForSelector('article');
  await tap('menu');await p.click('dialog a[href="#/board"]');await p.fill('#reply textarea','hello');await p.click('#reply button');assert.equal(await p.innerText('#comments p:first-child'),'hello');
  await p.goto(direct);await p.reload();await p.waitForSelector('article');assert.match(await p.innerText('h1'),/多洛米蒂/);
  await p.emulateMedia({reducedMotion:'no-preference'});await p.goto(url);await p.reload();await p.waitForSelector('#cover');await p.waitForSelector('.caption .selected',{timeout:15500});await tap('cycle');assert.equal(await p.getAttribute('[data-action=cycle]','aria-label'),'自动轮播');
  assert.deepEqual(errors,[]);console.log('PASS: 5 widths, page routes, history and scroll, album, search restore, automatic + manual theme, audio across routes, demo gate, feedback and automatic covers.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
