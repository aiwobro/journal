import assert from 'node:assert/strict'
import {createRequire} from 'node:module'

export async function mapTest({base,request,phone,bob,admin,pw,content,image,secret}){
  const author=phone.token,denied=[401,403,404]
  const create=async(kind,data,draft=false,token=author,status=201)=>(await request('/api/'+kind+'?depth=0&draft='+draft,token,'POST',{
    _status:draft?'draft':'published',...data},status)).doc
  const latest=(raw)=>request(raw+'?depth=0&draft=true',author)
  const edit=async(raw,fields,draft=false,status=200,token=author)=>request(raw+'?depth=0&draft='+draft,token,'PATCH',{
    updatedAt:(await latest(raw)).updatedAt,_status:draft?'draft':'published',...fields},status)
  const atlas=()=>request('/map/data')
  const pos={mode:'city',city:1808926,lat:'31.2345678',lon:'117.7654321'}
  const start=await create('places',{title:'山间起点',position:pos,owner:bob.user.id},true)
  assert.equal(start.visibility,'private');assert.equal(start.owner,phone.user.id)
  const raw='/api/places/'+start.id,url='/map/places/'+start.id
  await request(raw+'?draft=true',null,'GET',undefined,denied)
  await request(raw+'?draft=true',bob.token,'GET',undefined,denied)
  await request(raw,author,'PATCH',{title:'无版本'},428)
  await request('/studio-cities',null,'POST',{q:'杭州'},404)
  assert((await request('/studio-cities',author,'POST',{q:'杭州'})).some(c=>c.id===pos.city))
  await edit(raw,{visibility:'public',position:{...pos,mode:'exact'}},false,400)
  await edit(raw,{position:{...pos,lat:'-91'}},false,400)
  await edit(raw,{position:{...pos,city:999999999}},false,400)
  await edit(raw,{})
  await edit(raw,{updatedAt:start.updatedAt},true,409)
  await request(url,null,'GET',undefined,404)
  assert((await request(url,admin.token)).includes('山间起点'))
  const post=await create('posts',{title:'有雾的早晨',body:content('山间'),visibility:'public'})
  const album=await create('albums',{title:'山谷光影',photos:[{id:image.id}],visibility:'public'})
  const other=await create('posts',{title:'别人作品',body:content('不关联'),visibility:'public'},false,bob.token)
  await edit(raw,{works:[{kind:'posts',id:other.id}]},false,403,admin.token)
  const works=[{kind:'posts',id:post.id},{kind:'albums',id:album.id}]
  const videos=(await request('/api/videos?depth=0&where[visibility][equals]=public&where[_status][equals]=published',author)).docs
  if(videos.length)works.push({kind:'videos',id:videos[0].id})
  await edit(raw,{visibility:'public',works})
  const second=await create('places',{title:'异国终点',visibility:'public',position:{mode:'city',city:1850147}})
  const hidden=await create('places',{title:'隐藏地名',visibility:'public',position:{...pos,mode:'hidden'}})
  const text=await create('places',{title:'无图文字',visibility:'public',position:{...pos,mode:'text'}})
  assert(!(await atlas()).places.find(p=>p.id===text.id).point)
  const row={place:start.id,arrival:'2025-02-01',departure:'2025-02-02'}
  const stops=[row,{place:second.id,arrival:'2025-02-05'},{place:start.id,arrival:'2026-03-15'}]
  await create('trips',{title:'时间错误',stops:[{...row,arrival:'2025-02-30'}]},false,author,400)
  await create('trips',{title:'跨作者',stops},true,bob.token,403)
  await create('trips',{title:'含隐藏站点',visibility:'public',stops:[row,{place:hidden.id}]})
  const trip=await create('trips',{title:'两地重逢',stops},true)
  const route='/map/trips/'+trip.id,traw='/api/trips/'+trip.id
  assert.equal(trip.visibility,'private');await edit(traw,{})
  assert.deepEqual((await atlas()).trips,[])
  await edit(traw,{visibility:'public'})
  const publicData=await atlas()
  assert.equal(publicData.places.length,3);assert.equal(publicData.trips.length,1)
  assert.deepEqual(publicData.trips[0].stops.map(s=>s.place),[start.id,second.id,start.id])
  const cached=publicData.places.find(p=>p.id===start.id).image
  assert.equal(cached,'/albums/'+album.id+'/photos/cover?thumb=1')
  assert((await request(cached)).length>100)
  await edit('/api/albums/'+album.id,{visibility:'private'})
  assert(!(await atlas()).places.find(p=>p.id===start.id).image)
  await request(cached,null,'GET',undefined,404)
  await edit('/api/albums/'+album.id,{visibility:'public'})
  assert.deepEqual(publicData.places.find(p=>p.id===start.id).point,{lat:30.2936,lon:120.1614})
  await edit(raw,{title:'未发布标题',position:{...pos,mode:'hidden'}},true)
  for(const path of [url,route,'/map','/map/data'])for(const headers of [{},{RSC:'1'}]){
    const res=await fetch(base+path,{headers}),body=await res.text()
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/)
    assert(body.includes('山间起点'));for(const value of [pos.lat,pos.lon,'未发布标题','隐藏地名','含隐藏站点','readingDigest','confirmation'])assert(!body.includes(value),path+':'+value)
  }
  const html=await request(url)
  assert(html.includes('有雾的早晨')&&html.includes('山谷光影'))
  if(videos.length)assert(html.includes('/videos/'+videos[0].id))
  await edit('/api/posts/'+post.id,{visibility:'private'})
  assert(!(await request(url)).includes('有雾的早晨'))
  await edit(raw,{title:start.title,position:pos,works:[]})
  assert(!(await request(url)).includes('山谷光影'))
  console.log('PASS place ownership, revisions, drafts, manual city lookup, hidden positions, public visits and work revocation')
  const exact={...pos,mode:'exact',confirmedRevision:(await latest(raw)).updatedAt,confirmation:[start.id,'public',pos.lat,pos.lon].join(':')}
  await edit(raw,{position:exact})
  assert.equal((await atlas()).places.find(p=>p.id===start.id).point.lat,Number(pos.lat))
  const version=(await request('/api/places/versions?where[parent][equals]='+start.id,author)).docs[0].id
  await edit(raw,{position:{...exact,lat:'0'}},false,400)
  await edit(raw,{position:exact,visibility:'password',newReadingPassword:secret()},false,400)
  await edit(raw,{position:pos,visibility:'private'})
  await request('/api/places/versions/'+version+'?draft=true',author,'POST',{},200,{'X-Restore-Base':(await latest(raw)).updatedAt})
  const restored=await latest(raw)
  assert.equal(restored.visibility,'private');assert.equal(restored.position.mode,'hidden');assert(!restored.position.confirmation)
  await edit(raw,{position:exact,visibility:'public'},false,400)
  assert.deepEqual((await atlas()).trips,[]);await request(route,null,'GET',undefined,404)
  const exchange=async(path,data,status=200,token)=>{
    const r=await fetch(base+path+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json',...token?{authorization:'JWT '+token}:{}},body:JSON.stringify(data)})
    assert.equal(r.status,status);if(status!==200)return
    if(data.action==='share')return (await r.json()).key
    const cookie=r.headers.get('set-cookie');assert(cookie.includes('Path='+path+';'));return cookie.split(';')[0]
  }
  for(const [api,path,name] of [[raw,url,start.title],[traw,route,trip.title]]){
    const password=secret()
    await edit(api,{visibility:'password',newReadingPassword:password,...api===raw?{position:pos}:{}})
    assert(!(await request(path)).includes(name))
    await exchange(path,{action:'password',password:'bad'},403)
    const cookie=await exchange(path,{action:'password',password})
    assert((await (await fetch(base+path,{headers:{cookie}})).text()).includes(name))
    assert(!JSON.stringify(await atlas()).includes(name))
    await edit(api,{visibility:'link'})
    const key=await exchange(path,{action:'share'},200,author)
    const share=await exchange(path,{action:'invite',key})
    assert.equal((await fetch(base+path,{headers:{cookie:share}})).status,200)
    await edit(api,{visibility:'link'})
    await exchange(path,{action:'invite',key},404)
    assert.equal((await fetch(base+path,{headers:{cookie:share}})).status,404)
    await edit(api,{visibility:'public'})
  }
  console.log('PASS exact opt-in and invalidation, restore, itinerary suppression, isolated place/trip password and link rotation')
  if(!['api','media'].includes(process.env.SITE_BROWSER)){
    const draft=await create('places',{title:'跨端地点'},true)
    await browserTest({base,pw,trip,latest:()=>latest('/api/places/'+draft.id),id:draft.id})
  }
  await edit(raw,{_status:'draft'})
  await request(url,author,'GET',undefined,404);assert.equal((await atlas()).trips.length,0)
  const publishedTrip=(await request('/api/trips/versions?where[parent][equals]='+trip.id,author)).docs[0]
  assert.equal(publishedTrip.version._status,'published')
  await edit(traw,{_status:'draft',visibility:'private'});await request(route,author,'GET',undefined,404)
  await request('/api/trips/versions/'+publishedTrip.id+'?draft=true',author,'POST',{},200,{'X-Restore-Base':(await latest(traw)).updatedAt})
  const safeTrip=await latest(traw)
  assert.equal(safeTrip.visibility,'private')
  assert.equal(safeTrip._status,'draft')
  assert.deepEqual(safeTrip.stops,[])
  await request(route,author,'GET',undefined,404)
  console.log('PASS trip and place withdrawal, including a stale reference')
}

async function browserTest({base,pw,trip,latest,id}){
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  async function open(width,writer=false){
    const mobile=width<600
    const p=await browser.newPage({viewport:{width,height:860},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',colorScheme:mobile?'light':'dark'})
    p.setDefaultTimeout(12000)
    p.on('pageerror',e=>errors.push(e.name))
    await p.route('**/*',r=>{if(!r.request().url().startsWith(base+'/')){errors.push('external request');return r.abort()}return r.continue()})
    await p.addInitScript(()=>{for(const key of ['getCurrentPosition','watchPosition'])navigator.geolocation[key]=()=>{throw Error('unexpected location')}})
    if(writer){
      await p.goto(base+'/admin/login');await p.fill('input[type=email]','alice@example.test');await p.fill('input[type=password]',pw)
      await p.press('input[type=password]','Enter');await p.waitForURL(base+'/admin');await p.goto(base+'/admin/collections/places/'+id)
      await p.locator('.travelEdit').first().waitFor()
    }
    return p
  }
  try{
    const phone=await open(390,true)
    await phone.getByLabel('搜索本地城市库').fill('杭州')
    await phone.locator('.travelEdit button').filter({hasText:'Hangzhou'}).first().tap()
    await phone.getByRole('combobox',{name:'展示精度'}).selectOption('city')
    for(let i=0;i<45;i++){const d=await latest();if(d.position.city===1808926&&d.position.mode==='city')break;await phone.waitForTimeout(300)}
    assert.equal((await latest()).position.city,1808926);await phone.close()
    const computer=await open(1366,true)
    await computer.getByText(/已选：杭州/).waitFor()
    const mode=computer.getByRole('combobox',{name:'展示精度'})
    assert.equal(await mode.inputValue(),'city')
    await mode.selectOption('exact')
    await computer.getByLabel('纬度（').fill('10.22222')
    await computer.getByLabel('经度（').fill('-20.33333')
    await computer.getByLabel(/我确认向/).check()
    for(let i=0;i<40;i++){if((await latest()).position.confirmation)break;await computer.waitForTimeout(300)}
    assert((await latest()).position.confirmation)
    await computer.getByLabel('经度（').fill('4')
    assert(!(await computer.getByLabel(/我确认向/).isChecked()))
    await computer.close()
    console.log('PASS phone city selection, autosave, desktop draft')
    for(const width of [320,390,1366]){
      const p=await open(width);let docs=0;p.on('request',r=>{if(r.isNavigationRequest())docs++})
      await p.goto(base+'/map');await p.locator('.atlasSurface svg path').first().waitFor({state:'attached'})
      assert.equal(docs,1);assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await p.getByLabel('年份').selectOption('2026');assert.equal(await p.locator('.memoryCards a').count(),1)
      await p.getByLabel('旅程',{exact:true}).selectOption(String(trip.id));await p.locator('path[stroke-dasharray]').waitFor({state:'attached'})
      await p.locator('.mapPin').first().click();await p.getByLabel('放大地图').click()
      const svg=p.locator('.atlasSurface svg'),before=await svg.getAttribute('viewBox')
      if(width===1366){const box=await svg.boundingBox();await p.mouse.move(box.x+24,box.y+24);await p.mouse.down();await p.mouse.move(box.x+50,box.y+40);await p.mouse.up();assert.notEqual(await svg.getAttribute('viewBox'),before)}
      else assert((await p.locator('.atlasSurface').evaluate(e=>getComputedStyle(e).touchAction)).includes('pan-y'))
      const saved=await svg.getAttribute('viewBox')
      await p.locator('#chosenTrip').click();await p.getByRole('heading',{name:trip.title}).waitFor()
      await p.getByText('← 返回山外足迹').click();await p.getByRole('heading',{name:'山外足迹'}).waitFor()
      await p.waitForFunction(box=>document.querySelector('.atlasSurface svg')?.getAttribute('viewBox')===box,saved)
      await p.locator('#chosen').click()
      await p.getByRole('heading',{name:'到访记忆'}).waitFor()
      assert(Number((await svg.getAttribute('viewBox')).split(' ')[2])>=2000,'single place retains regional context')
      await p.getByText('← 返回山外足迹').click()
      await p.getByRole('heading',{name:'山外足迹'}).waitFor()
      assert.equal(docs,1);await p.getByText('仅看列表').click();assert.equal(await p.locator('.atlasSurface').count(),0)
      await p.close();console.log('PASS map cold load, filters, stops, pan/zoom and SPA return',width)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
