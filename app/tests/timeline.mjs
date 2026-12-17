import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'
import {linkConsent} from '../src/momentRules.ts'

export async function timelineTest({base,request,phone,bob,admin,pw,content,image,secret}){
  const writer=phone.token,a=phone.user.id
  const create=async(data,draft=false,token=writer,status=201,kind='moments')=>
    (await request('/api/'+kind+'?depth=0&draft='+draft,token,'POST',{_status:draft?'draft':'published',...data},status)).doc
  const latest=raw=>request(raw+'?depth=0&draft=true',writer)
  const edit=async(raw,data,draft=false,status=200,token=writer)=>request(raw+'?draft='+draft+'&depth=0',token,'PATCH',
    {updatedAt:(await latest(raw)).updatedAt,_status:draft?'draft':'published',...data},status)
  const dataUrl='/timeline/data?author='+a
  const list=(q='')=>request(dataUrl+q)
  const dates={start:'2012-02-29T16:37',end:'2013-01-01',display:4,approx:true}
  const m=await create({title:'折纸船的清晨',owner:bob.user.id,dates,photos:[{id:image.id,taken:'2012-02-29',place:'私有地名'}]},true)
  assert.equal(m.owner,a);assert.equal(m.visibility,'private');assert(!m.listed)
  const raw='/api/moments/'+m.id,url='/timeline/'+m.id,photo=url+'/photos/cover?thumb=1'
  for(const token of [null,bob.token])await request(raw,token,'GET',undefined,[401,403,404])
  await request(raw,writer,'PATCH',{title:'缺版本'},428)
  await edit(raw,{dates:{start:'2099-05-01',display:4}},false,400)
  await edit(raw,{dates:{start:'2001-02-29',display:10}},false,400)
  await edit(raw,{listed:true})
  assert.equal((await list()).count,0)
  await edit(raw,{updatedAt:m.updatedAt},true,409)
  for(const page of [url,photo])await request(page,null,'GET',undefined,404)
  assert((await request(url,admin.token)).includes(m.title))
  await edit(raw,{visibility:'public',listed:false})
  assert.equal((await list()).count,0);assert((await request(url)).includes(m.title))
  const other=await create({title:'另位作者',body:content('作品'),visibility:'public'},false,bob.token,201,'posts')
  await edit(raw,{links:[{kind:'posts',id:other.id}]},false,403,admin.token)
  await create({title:'不能跨作者',dates,photos:[{id:image.id}]},true,bob.token,403)
  const post=await create({title:'纸船出发',body:content('作品'),visibility:'public'},false,writer,201,'posts')
  await edit(raw,{listed:true,dateKey:'1987',links:[{kind:'posts',id:post.id}]},false,200,admin.token)
  const projection=await list()
  assert.equal(projection.count,1);assert.equal(projection.cards[0].date,'2012')
  assert.equal(projection.cards[0].until,'2013');assert.equal((await request('/timeline/data')).count,0)
  await edit(raw,{title:'仅供草稿',dates:{start:'1981',display:4}},true)
  for(const route of [dataUrl,url,'/timeline?author='+a])for(const headers of [{},{RSC:'1'}]){
    const res=await fetch(base+route,{headers})
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/)
    const body=await res.text();assert(body.includes(m.title))
    for(const value of ['2012-02','16:37','2013-01','私有地名','仅供草稿','readingDigest','mapReview','/api/media/file'])assert(!body.includes(value),value)
  }
  assert((await request(photo)).length>100)
  assert((await request(url)).includes(post.title))
  await edit('/api/posts/'+post.id,{visibility:'private'})
  assert(!(await request(url)).includes(post.title))
  console.log('PASS timeline owner, editor, revision, media, draft, public opt-in, civil precision and work withdrawal')

  const exchange=async(data,status=200,token)=>{
    const res=await fetch(base+url+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json',
      ...token?{authorization:'JWT '+token}:{}},body:JSON.stringify(data)})
    assert.equal(res.status,status)
    if(status!==200)return
    if(data.action==='share')return (await res.json()).key
    const cookie=res.headers.get('set-cookie')
    assert(cookie.startsWith('sw-moment-')&&cookie.includes('Path='+url+';')&&cookie.includes('HttpOnly'))
    return cookie.split(';')[0]
  }
  const password=secret()
  await edit(raw,{links:[],dates,title:m.title,visibility:'password',newReadingPassword:password})
  assert(!(await request(url)).includes(m.title))
  await request(photo,null,'GET',undefined,404)
  await exchange({action:'password',password:'wrong'},403)
  const cookie=await exchange({action:'password',password})
  assert.equal((await fetch(base+photo,{headers:{cookie}})).status,200)
  await edit(raw,{visibility:'link'})
  assert.equal((await fetch(base+photo,{headers:{cookie}})).status,404)
  const key=await exchange({action:'share'},200,writer)
  const ticket=await exchange({action:'invite',key})
  assert((await (await fetch(base+url,{headers:{cookie:ticket}})).text()).includes(m.title))
  await edit(raw,{visibility:'link'})
  await exchange({action:'invite',key},404)
  assert.equal((await fetch(base+photo,{headers:{cookie:ticket}})).status,404)
  console.log('PASS timeline password, share, paths, edition rotation and protected thumbnails')

  const pos={mode:'city',city:1808926,lat:'30.1245678',lon:'118.0123456'}
  const place=await create({title:'雨后小码头',position:pos,visibility:'public'},false,writer,201,'places')
  const trip=await create({title:'追赶水鸟',visibility:'public',stops:[{place:place.id,arrival:'2012-02-28'}]},false,writer,201,'trips')
  const refs=[{kind:'places',id:place.id},{kind:'trips',id:trip.id}]
  const placePath='/map/places/'+place.id,tripPath='/map/trips/'+trip.id
  await edit(raw,{visibility:'public',listed:true,backlink:true,links:refs},true)
  await edit(raw,{},false,400)
  const draft=await latest(raw)
  assert(draft.mapReview.stamp)
  const review={revision:draft.updatedAt,approved:linkConsent(m.id,'public',true,true,dates,refs,draft.mapReview.stamp)}
  await edit(raw,{mapReview:review})
  const version=(await request('/api/moments/versions?where[parent][equals]='+m.id,writer)).docs[0].id
  for(const p of [placePath,tripPath])assert((await request(p)).includes(m.title))
  const body=await request(url)
  assert(body.includes(trip.title)&&body.includes(place.title)&&!body.includes(pos.lat)&&!body.includes('2012-02-28'))
  await edit(raw,{dates:{...dates,display:10}},false,400)
  await edit('/api/places/'+place.id,{position:{mode:'hidden'}})
  const after=await request(url)
  assert(!after.includes(trip.title)&&!after.includes(place.title))
  assert(!(await request(placePath)).includes(m.title))
  await edit(raw,{visibility:'private',links:[]})
  await request('/api/moments/versions/'+version+'?draft=true',writer,'POST',{},200,{'X-Restore-Base':(await latest(raw)).updatedAt})
  const restored=await latest(raw)
  assert.equal(restored.visibility,'private');assert(!restored.listed&&!restored.backlink&&!restored.links.length&&!restored.photos.length)
  assert(!restored.mapReview.approved);assert.equal(restored.dates.display,4)
  console.log('PASS map opt-in, reverse links, hidden stop, travel withdrawal, draft-only restore')
  const visible={dates:{start:'2020-08-02',display:7},listed:true,visibility:'public'}
  for(let i=0;i<14;i++)await create({...visible,title:'夏天的第'+i+'天'})
  const album=await create({title:'窗边光影',visibility:'public',photos:[{id:image.id}]},false,writer,201,'albums')
  const lead=await create({...visible,title:'日光落在窗台',photos:[{id:image.id}],links:[{kind:'albums',id:album.id}],topic:'photo',featured:true})
  const first=await list(),second=await list('&page=2')
  assert.deepEqual(first.years,['2020']);assert.equal(first.cards[0].id,lead.id)
  assert.equal(new Set([...first.cards,...second.cards].map(r=>r.id)).size,15)
  assert.equal((await list('&order=asc&page=2')).cards.at(-1).id,lead.id)
  assert.equal((await list('&topic=photo&featured=1&year=2020')).count,1)
  await edit('/api/moments/'+first.cards[1].id,{summary:'编辑不改变发生日期'})
  const before=await list();assert.deepEqual(before.cards.map(r=>r.id),first.cards.map(r=>r.id))
  for(const visibility of ['private','link','password','public'])await create({
    dates:{start:'1943-01-01',display:10},title:'隐藏的一年',listed:visibility!=='public',visibility,
    ...visibility==='password'?{newReadingPassword:secret()}:{} })
  assert.deepEqual(await list(),before);assert.deepEqual(await list('&page=2'),second)
  await create({...visible,title:'站主的小诗'},false,admin.token)
  assert.equal((await request('/timeline/data')).cards[0].title,'站主的小诗')
  assert.equal((await list()).count,15)
  console.log('PASS timeline stable tie-breaks, pagination, author separation, no private years or counts')
  if(!['api','media'].includes(process.env.SITE_BROWSER)){
    const pin=await create({title:'看海的窗户',visibility:'public',position:{mode:'text'}},false,writer,201,'places')
    const note=await create({title:'手机续写',links:[{kind:'places',id:pin.id}]},true)
    await browserTest({base,pw,a,lead,album,id:note.id,latest:()=>latest('/api/moments/'+note.id)})
  }
  await edit('/api/moments/'+lead.id,{_status:'draft'})
  await request('/timeline/'+lead.id+'/photos/cover',null,'GET',undefined,404)
  assert.equal((await list()).count,14)
  console.log('PASS timeline withdrawal')
}

async function browserTest({base,pw,a,lead,album,id,latest}){
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  const errors=[]
  async function open(width,editor=false){
    const p=await browser.newPage({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,locale:'zh-CN',colorScheme:width>800?'dark':'light'})
    p.setDefaultTimeout(15000)
    p.on('pageerror',e=>errors.push(e.name))
    await p.route('**/*',r=>{if(!r.request().url().startsWith(base+'/')){errors.push('external');return r.abort()}return r.continue()})
    if(editor){
      await p.goto(base+'/admin/login');await p.fill('input[type=email]','alice@example.test');await p.fill('input[type=password]',pw)
      await p.press('input[type=password]','Enter');await p.waitForURL(base+'/admin')
      await p.goto(base+'/admin/collections/moments/'+id)
      await p.getByLabel('开始日期',{exact:true}).waitFor()
    }
    return p
  }
  try{
    const phone=await open(390,true)
    await phone.getByLabel('开始日期',{exact:true}).fill('2020-01-03')
    await phone.getByLabel('读者最多看到').selectOption('7')
    for(let i=0;i<45;i++){if((await latest()).dates.display===7)break;await wait(300)}
    assert.equal((await latest()).dates.start,'2020-01-03');await phone.close()
    const desktop=await open(1366,true)
    await desktop.getByText('读者看到：2020年1月').waitFor()
    // Controlled input: consent only changes after the draft revision is fetched.
    const consent=desktop.getByLabel(/我确认向当前读者/)
    assert.equal(await consent.isChecked(),false)
    const revision=desktop.waitForResponse(r=>r.url()===base+'/api/moments/'+id+'?draft=true&depth=0'&&r.request().method()==='GET')
    await consent.click()
    assert.equal((await revision).status(),200)
    await consent.and(desktop.locator('input:checked')).waitFor()
    assert(await consent.isChecked())
    for(let i=0;i<45;i++){if((await latest()).mapReview.approved)break;await wait(300)}
    assert((await latest()).mapReview.approved)
    await desktop.goto(base+'/admin/collections/albums/'+album.id)
    desktop.once('dialog',d=>d.accept())
    const pending=desktop.waitForResponse(res=>res.url().includes('/api/moments?')&&res.request().method()==='POST')
    await desktop.getByText('记录到时光 · 创建私密草稿').click()
    const saved=(await (await pending).json()).doc
    assert.equal(saved.visibility,'private');assert.equal(saved._status,'draft')
    assert.equal(saved.dates.start,'');assert.deepEqual(saved.links,[{kind:'albums',id:album.id}])
    await desktop.getByText('继续编辑时光草稿 ↗').waitFor()
    await desktop.close()
    console.log('PASS timeline UI map confirmation and private draft from album')
    console.log('PASS timeline mobile quick entry, autosave and desktop continuation')
    for(const width of [320,390,1366]){
      const p=await open(width)
      let docs=0
      p.on('request',r=>{if(r.isNavigationRequest())docs++})
      await p.goto(base+'/timeline')
      await p.waitForFunction(()=>document.documentElement.dataset.readerReady==='true')
      await p.getByText('林舟',{exact:true}).click()
      await p.locator('.timeYears').getByText('2020').click()
      await p.waitForURL(/year=2020/)
      assert.equal(await p.locator('.momentCard').count(),12)
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      await p.getByText('下一页 →').click();await p.waitForURL(/page=2/)
      assert.equal(await p.locator('.momentCard').count(),3)
      await p.goBack();await p.locator('#moment-'+lead.id).click()
      await p.locator('[data-photo]').click()
      await p.locator('.viewer[open] img').waitFor()
      await p.keyboard.press('Escape')
      await p.locator('#keepsakes a').click()
      await p.locator('.albumHero').getByText('← 返回时光').click()
      await p.locator('.momentPage>a').first().click()
      await p.waitForURL(new RegExp('author='+a+'&year=2020#moment-'+lead.id))
      await p.waitForFunction(id=>document.getElementById('moment-'+id)?.getBoundingClientRect().top<innerHeight,lead.id)
      assert.equal(docs,1);await p.close()
      console.log('PASS timeline cold navigation, years, paging, album and return',width)
    }
    assert.deepEqual(errors,[])
  }finally{await browser.close()}
}
