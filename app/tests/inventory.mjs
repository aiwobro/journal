import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function inventoryTest({base,folder,request,phone,bob,admin,image,boat,forest,unpublished,storyBody}) {
  const url = '/studio-storage', headers = {origin:base,'x-storage-scan':'1'}
  const scan = token => request(url, token, 'POST', undefined, 200, headers)
  for (const token of [null,phone.token,bob.token]) {
    await request(url,token,'GET',undefined,404)
    await request(url,token,'POST',undefined,404,headers)
  }
  await request(url,admin.token,'POST',undefined,403,{...headers,origin:'https://wrong.example'})
  await request(url,admin.token,'POST',undefined,403,{origin:base})
  await request(url,admin.token,'GET',undefined,409)
  console.log('PASS admin-only storage, explicit same-origin scan; GET cannot start work')

  async function addPhoto(sample) {
    const form = new FormData()
    form.append('_payload','{}')
    form.append('file',new Blob([fs.readFileSync('../samples/'+sample+'.jpg')],{type:'image/jpeg'}),'private.jpg')
    return (await request('/api/media',phone.token,'POST',form,201)).doc
  }
  const prior = await addPhoto('lake'), unused = await addPhoto('coast')
  const {doc:initial}=await request('/api/posts?draft=true',phone.token,'POST',
    {title:'历史封面',cover:prior.id,_status:'draft'},201)
  await request('/api/posts/'+initial.id+'?draft=true',phone.token,'PATCH',
    {cover:null,updatedAt:initial.updatedAt,_status:'draft'})
  const post = {title:'不显示这段标题',_status:'published',visibility:'private',category:'life',body:storyBody('隐私正文'),cover:image.id}
  const {doc} = await request('/api/posts',phone.token,'POST',post,201)
  const raw = '/api/posts/'+doc.id+'?draft=true&depth=0'
  await request(raw+'&autosave=true',phone.token,'PATCH',{_status:'draft',updatedAt:doc.updatedAt,cover:unpublished.id})
  await request('/api/posts?draft=true',phone.token,'POST',{...post,_status:'draft'},201)
  const media = path.join(folder,'media')
  for (let i=0;i<23;i++) fs.writeFileSync(path.join(media,'sample-'+i+'.webp'),Buffer.alloc(10+i),{flag:'wx'})
  const before = fs.readdirSync(media).sort()
  const [report, second] = await Promise.all([scan(admin.token),scan(admin.token)])
  assert.equal(report.at,second.at)
  assert.equal(report.at,(await scan(admin.token)).at)
  assert.deepEqual(report.problems,{})
  assert.equal(report.matches,29)
  assert.equal(report.rows.length,20)
  assert.equal(report.states.live.count,3)
  assert.equal(report.states.draft.count,1)
  assert.equal(report.reasons.orphan.count,23)
  assert.equal(report.owners.find(o=>o.id===phone.user.id).groups.photo.count,6)
  assert.equal(report.categories.photo.bytes,before.reduce((sum,name)=>sum+fs.statSync(path.join(media,name)).size,0))
  assert.equal(report.total,report.categories.photo.bytes+report.categories.database.bytes+report.categories.wal.bytes+report.categories.shm.bytes)
  assert.equal(report.disk.reserve,3*1024**3)
  const row = photo=>report.rows.find(r=>r.label===String(photo.id)&&r.kind==='photo')
  for (const photo of [image,boat,forest]) assert.equal(row(photo).works,2)
  assert.equal(row(unpublished).state,'draft')
  assert.equal(row(prior).state,'history')
  assert.equal(row(unused).state,'unused')
  const paged=url+'?at='+report.at
  assert.equal((await request(paged+'&page=2',admin.token)).rows.length,9)
  assert.equal((await request(paged+'&kind=photo&state=draft&owner='+phone.user.id,admin.token)).matches,1)
  await request(paged+'&page=-1',admin.token,'GET',undefined,400)
  await request(paged+'&kind=__proto__',admin.token,'GET',undefined,400)
  await request(paged,phone.token,'GET',undefined,404)
  const response=await fetch(base+paged,{headers:{authorization:'JWT '+admin.token}})
  assert.match(response.headers.get('cache-control'),/private, no-store/)
  const data=await response.text()
  for (const secret of [image.filename,folder,post.title,'隐私正文','sample-','example.test','auth-epoch']) assert(!data.includes(secret))
  assert.deepEqual(fs.readdirSync(media).sort(),before)
  assert.equal((await request(raw,phone.token)).cover,unpublished.id)
  console.log('PASS published, draft, shared, orphan, logical bytes, cooldown, paging, redaction and cache isolation')

  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  try {
    const context=await browser.newContext({viewport:{width:360,height:780},locale:'zh-CN'})
    const login=token=>context.addCookies([{name:'shanwai-token',value:token,url:base,httpOnly:true,sameSite:'Strict'}])
    await login(admin.token)
    const page=await context.newPage()
    page.setDefaultTimeout(12000)
    let requests=0
    page.on('request',r=>{if(r.url().startsWith(base+url)) requests++})
    await page.goto(base+'/admin')
    const panel=page.locator('.storage-panel')
    await panel.locator('summary').first().click()
    assert.equal(requests,0)
    await panel.getByText('开始统计',{exact:true}).click()
    await panel.getByText('引用与清理候选 · 只读报告').waitFor()
    await panel.getByText('容量构成与变化',{exact:true}).click()
    const bars=panel.locator('progress')
    assert(await bars.count()>0)
    assert(await bars.evaluateAll(list=>list.every(bar=>bar.getAttribute('aria-label') && bar.max>0 && bar.position>=0 && bar.position<=1)))
    await panel.getByLabel('引用状态').selectOption('draft')
    await panel.getByText(/共 1 项/).waitFor()
    assert.equal(await panel.locator('.storage-item').count(),1)
    await panel.getByText(/按作者查看/).click()
    await panel.getByText('筛选此组').first().click()
    await panel.getByText(/取消筛选/).waitFor()
    await panel.getByText(/取消筛选/).click()
    await panel.getByText(/取消筛选/).waitFor({state:'hidden'})
    for (const width of [360,1200]) {
      await page.setViewportSize({width,height:780})
      assert(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1))
    }
    await login(phone.token)
    await page.goto(base+'/admin')
    await page.waitForLoadState('networkidle')
    assert.equal(await panel.count(),0)
    console.log('PASS dashboard manual scan, filter, 360/1200px layout and author exclusion')
  } finally { await browser.close() }
}
