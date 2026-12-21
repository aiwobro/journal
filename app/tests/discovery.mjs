import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { clips } from './studio-content.mjs'
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright-core')

export async function discoveryTest({base,folder,request,phone,bob,image,content,secret}) {
  const create=async(kind,data,draft=false,writer=phone)=> (await request('/api/'+kind+'?draft='+draft+'&depth=0',writer.token,'POST',{
    visibility:'public',_status:draft?'draft':'published',...data,
  },201)).doc
  const change=async(kind,id,fields,draft=false)=>{
    const raw='/api/'+kind+'/'+id
    const {updatedAt}=await request(raw+'?draft=true&depth=0',phone.token)
    return request(raw+'?draft='+draft,phone.token,'PATCH',{updatedAt,_status:draft?'draft':'published',...fields})
  }
  async function search(q,scope='all',offset=0,expected=200,auth){
    const res=await fetch(base+'/search/results',{method:'POST',headers:{'content-type':'application/json',
      ...(auth?{authorization:'JWT '+auth}:{})},body:JSON.stringify({q,scope,offset})})
    assert.equal(res.status,expected)
    assert.match(res.headers.get('cache-control'),/private, no-store/)
    return res.json()
  }
  const paragraph=t=>content(t).root.children[0]
  const body=content('从木屋出发时，天还没有亮。湖岸边的松树在雾里连成了一片。')
  const sections=['沿着山径出发','湖边的清晨','穿过云杉林','等待第一束光','回到北岸']
  for(const title of sections){
    body.root.children.push({...paragraph(title),type:'heading',tag:'h2'})
    for(let j=0;j<5;j++)body.root.children.push(paragraph([
      '天光一点一点爬过山脊。木船在风里轻轻摇晃，湖边的石头还留着昨夜的雨水。',
      '一条小路从脚下伸向远处。我们没有急着赶路，只在转弯处坐了一会儿，看山的影子慢慢变短。',
      '清晨的雾很薄，掠过树梢时几乎看不见。偶尔有水鸟从芦苇丛里飞起来，在平静的水面划出一道细线。',
      '背包里装着昨天在小镇买的面包，还有一小壶热茶。坐在这里，连时间也慢了下来。',
      '回头望去，岸边的小木屋只剩下一个浅色的点。我们约好，等秋天再来一次。',
    ][j]))
  }
  const link=paragraph('走向')
  link.children.push({...paragraph('蓝'),type:'link',fields:{linkType:'custom',url:'https://example.test/hiddenTarget'}},
    {...paragraph('桥').children[0],format:1})
  body.root.children.push(link)
  const post=(title,other={},draft=false,user)=>create('posts',{title,category:'travel',body:content('石阶上的苔藓'),...other},draft,user)
  for(const visibility of ['link','password','private'])await post('不该出现的湖边'+visibility,{visibility,
    ...(visibility==='password'?{newReadingPassword:secret()}:{}),body:content('隐藏的信纸')})
  await post('未发布的湖边',{body:content('隐藏的信纸')},true)
  const old=await post('山路上的一场雨')
  const siblings=[await post('潮水退去以后'),await post('山野里的小径')]
  const story=await post('湖边住了三天',{body,cover:image.id})
  const url='/p/'+story.id
  const after=await post('冬日的车站',{category:'life'},false,bob)
  await change('posts',story.id,{title:'不该出现的湖边草稿',body:content('隐藏的信纸'),visibility:'private'},true)
  const album=await create('albums',{title:'群山的倒影',summary:'湖边的摄影集',photos:[{id:image.id}]})
  const place=await create('places',{title:'湖边码头',position:{mode:'text'}})
  const trip=await create('trips',{title:'湖边骑行',stops:[{place:place.id,arrival:'2020-05-02'}]})
  await create('places',{title:'不该出现的湖边坐标',position:{mode:'hidden'}})
  const dates={start:'2012-02-29',display:4}
  await create('moments',{title:'湖边的约定',dates,listed:true})
  await create('moments',{title:'不该出现的湖边时光',dates,listed:false})
  const {song,key}=await clips(base,folder,phone)
  await create('music',{title:'晚风',artist:'山间来客',summary:'在湖边录下的吉他声',sourceKey:song})
  await create('videos',{title:'湖边日落',sourceKey:key})
  const found=await search('湖边')
  assert.equal(found.hits.length,7)
  assert.equal(found.next,null)
  assert(!JSON.stringify(found).includes('不该出现'))
  for(const hit of found.hits)assert.deepEqual(Object.keys(hit).sort(),['excerpt','label','title','url'])
  assert(found.hits.some(h=>h.url==='/albums/'+album.id))
  assert(found.hits.some(h=>h.url==='/map/trips/'+trip.id))
  for(const q of ['隐藏的信纸','不该出现','2012-02-29','hiddenTarget','readingDigest',key.slice(0,24),song.slice(0,24),'" OR *']){
    const result=await search(q,'all',0,200,phone.token)
    assert.deepEqual(result,{hits:[],next:null,moreMatches:false})
  }
  for(const q of ['蓝桥','湖 旅行手记','木屋','杉'])assert.deepEqual((await search(q,'posts')).hits.map(h=>h.url),[url])
  await search(key,'all',0,400)
  await search('','all',0,400);await search('a','__proto__',0,400);await search('a','posts',-1,400)
  await search('一 二 三 四 五 六','posts',0,400)
  console.log('PASS seven public sources, short Chinese and split formatting, hidden and non-listed fields, input validation')

  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  try{
    const page=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:960},hasTouch:true})
    page.setDefaultTimeout(10000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.name))
    await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort())
    const btn=name=>page.getByRole('button',{name,exact:true})
    const shot=async name=>{
      await page.mouse.move(0,0);await page.waitForTimeout(230)
      await page.screenshot({path:path.join(folder,name+'.jpg'),quality:92,animations:'disabled'})
    }
    const layout=async width=>{
      await page.setViewportSize({width,height:width>800?960:844})
      await page.waitForTimeout(150)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width))
    }
    const submit=async q=>{
      await page.getByRole('searchbox').fill(q)
      const response=page.waitForResponse(r=>r.url()===base+'/search/results')
      await btn('搜索').click()
      assert.equal((await response).status(),200)
    }
    await page.goto(base)
    await page.getByLabel('全站搜索').click()
    await submit('湖边')
    await page.locator('.searchHit').nth(6).waitFor()
    assert.equal(page.url(),base+'/search')
    assert.equal(await page.locator('.searchHit:has(mark)').count(),7)
    await shot('01-全站搜索')
    for(const width of [1320,1024,801,768,430,390,360,320])await layout(width)
    await layout(390);await shot('02-手机搜索')
    await btn('手记').click()
    await page.getByText(/本页 1 项/).waitFor()
    await page.locator('.searchHit').click()
    await page.waitForURL(base+url)
    await page.locator('.outline summary').waitFor()
    assert.equal(await page.locator('.outline nav a').count(),5)
    assert.equal(await page.locator('.related a').count(),4)
    assert.equal(await page.locator('.related a').first().getAttribute('href'),'/p/'+siblings[1].id)
    assert.equal(await page.locator('.related a').nth(1).getAttribute('href'),'/p/'+after.id)
    assert(!(await page.locator('.related').innerText()).includes('不该出现'))
    assert.equal(await page.evaluate(()=>localStorage.getItem('shanwai:positions:1')),null)
    await btn('记住阅读位置').click()
    await page.locator('.outline summary').click()
    await page.locator('.outline a').nth(2).click()
    await page.waitForFunction(()=>document.querySelector('.reading-progress').value>.2)
    await page.waitForTimeout(700)
    await page.locator('.outline summary').click()
    await shot('03-手机文章目录')
    await page.reload()
    await page.goto(base+url)
    await page.getByRole('button',{name:/继续阅读 ·/}).waitFor()
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('shanwai:positions:1')))
    assert.equal(saved.length,1);assert.deepEqual(Object.keys(saved[0]).sort(),['key','percent','time'])
    await shot('04-继续阅读')
    await page.getByRole('button',{name:/继续阅读 ·/}).click()
    await page.waitForFunction(()=>document.querySelector('.reading-progress').value>.2)
    assert(await page.evaluate(()=>!!document.activeElement?.closest('article .prose')&&!document.activeElement.closest('.positionTools')))
    await layout(1440)
    await page.locator('.outline nav').waitFor()
    await shot('05-长文阅读')
    await page.locator('.related').scrollIntoViewIfNeeded()
    await shot('06-延伸阅读')
    await btn('停止并清除位置').click()
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('shanwai:positions:1')).length),0)
    console.log('PASS search UI, seven widths plus breakpoints, TOC/progress, opt-in resume/clear, public recommendations')

    await change('places',place.id,{visibility:'private'})
    await change('posts',old.id,{visibility:'private'})
    assert.equal((await search('湖边')).hits.length,5)
    await page.goto(base+url)
    await page.locator('.related').waitFor()
    assert.equal(await page.locator('.related a').count(),3)
    await page.goto(base+'/search')
    await submit('蓝桥');await page.locator('.searchHit').click()
    await page.getByText('← 返回搜索').click()
    await page.locator('.searchHit').waitFor()
    assert.equal(await page.getByRole('searchbox').inputValue(),'蓝桥')
    await change('posts',story.id,{visibility:'private'})
    await submit('蓝桥');await page.getByText(/没有匹配/).waitFor()
    assert.equal(await page.locator('.searchHit').count(),0)
    // A staff reader can open their own private article, but cannot turn it
    // into a public search hit, a related listing or a stored reading position.
    await page.context().addCookies([{name:'shanwai-token',value:phone.token,url:base,httpOnly:true,sameSite:'Strict'}])
    await page.goto(base+url)
    await page.locator('main[data-restricted=true] article').waitFor()
    assert.equal(await page.locator('.related,.positionTools').count(),0)
    assert.equal((await search('蓝桥','all',0,200,phone.token)).hits.length,0)
    const long=content('无标题的路')
    for(let i=0;i<12;i++)long.root.children.push(paragraph(('第'+i+'段，雨水滴在石阶上。').repeat(17)))
    const essay=await post('长文分页',{body:long})
    await page.goto(base+'/p/'+essay.id)
    assert(await page.locator('.outline nav a').count()>=3)
    await btn('记住阅读位置').click()
    await change('posts',essay.id,{title:'长文分页 · 修订版'})
    await page.reload()
    await btn('记住阅读位置').waitFor()
    assert.equal(await btn('停止并清除位置').count(),0)
    for(let i=0;i<9;i++)await post('分页手记'+i)
    const first=await search('分页','posts'),second=await search('分页','posts',first.next)
    assert(first.moreMatches);assert.equal(first.hits.length,9);assert.equal(second.hits.length,1)
    assert.equal(new Set([...first.hits,...second.hits].map(h=>h.url)).size,10)
    await page.emulateMedia({colorScheme:'dark'})
    await page.goto(base+'/search');await submit('湖边');await page.locator('.searchHit').first().waitFor()
    await shot('07-深色搜索')
    assert.deepEqual(errors,[])
    console.log('PASS withdrawal and itinerary dependency, return and fresh search, automatic paragraph outline and pagination')
  }finally{await browser.close()}
}
