import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

export async function localDraftTest({base,request,phone,bob,admin,image,storyBody}) {
  const writer=phone.token
  const initial={title:'手机起稿',category:'travel',body:storyBody('仅在正文'),cover:image.id,visibility:'password',_status:'draft'}
  const {doc}=await request('/api/posts?draft=true&depth=0',writer,'POST',initial,201)
  const api='/api/posts/'+doc.id
  const read=()=>request(api+'?draft=true&depth=0',writer)
  const path='/admin/collections/posts/'
  const url=base+path+doc.id
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage']})
  try {
    const ctx=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true,locale:'zh-CN'})
    ctx.setDefaultTimeout(12000)
    const login=token=>ctx.addCookies([{name:'shanwai-token',value:token,url:base,httpOnly:true,sameSite:'Strict'}])
    await login(writer)
    const writes=[]
    await ctx.route('**/*',route=>{
      const req=route.request()
      if(!req.url().startsWith(base+'/'))return route.abort()
      if(req.url().startsWith(base+'/api/posts') && ['POST','PATCH'].includes(req.method()) &&
        !req.headers()['x-payload-http-method-override'])writes.push(req.method())
      return route.continue()
    })
    const title=p=>p.locator('input[name=title]')
    const open=async(target=url)=>{
      const page=await ctx.newPage()
      await page.goto(target)
      await title(page).waitFor()
      await page.locator('[contenteditable=true]').first().waitFor()
      return page
    }
    const panel=p=>p.locator('.local-drafts')
    const status=p=>panel(p).locator('.draft-status')
    const expand=async p=>{await status(p).locator('button').tap();await panel(p).locator('.draft-panel').waitFor()}
    const saved=async p=>{await status(p).getByText(/已存本机/).waitFor()}
    const rows=page=>page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('shanwai-writing')
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error())
      })
      const result=await new Promise((resolve,reject)=>{
        const req=db.transaction('entries').objectStore('entries').getAll()
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error())
      })
      db.close()
      return result.filter(r=>r.content)
    })
    let page=await open()
    await status(page).getByText('已同步服务器').waitFor()
    await expand(page)
    await ctx.setOffline(true)
    await title(page).fill('未启用的修改')
    await page.waitForTimeout(550)
    assert.equal((await rows(page)).length,0)
    await panel(page).getByText('在此设备开启').tap()
    await panel(page).getByText('关闭并清空本机草稿').waitFor()
    await title(page).fill('手机未同步')
    const editor=page.locator('[contenteditable=true]').first()
    await editor.locator('p').last().tap()
    await page.keyboard.press('End')
    await page.keyboard.insertText('手机新增一行')
    await saved(page)
    const [stored]=await rows(page)
    assert.equal(stored.content.title,'手机未同步')
    assert.equal(stored.post,doc.id)
    assert.equal(stored.content.cover,image.id)
    assert(JSON.stringify(stored.content).includes('手机新增一行'))
    assert(!/email|readingDigest|password|filename|shanwai-token|visibility|newReadingPassword/.test(JSON.stringify(stored)))
    assert.equal(stored.expires-stored.saved,7*86400000)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=360))
    await page.close()
    await ctx.setOffline(false)
    console.log('PASS opt-in only, offline mobile text and media snapshot, private fields excluded, narrow layout')

    const {doc:newer}=await request(api+'?draft=true&depth=0',writer,'PATCH',{
      title:'电脑新版',updatedAt:(await read()).updatedAt,_status:'draft'})
    writes.length=0
    page=await open()
    await status(page).getByText('本机草稿（1）').waitFor()
    assert.equal(await title(page).inputValue(),'电脑新版')
    await expand(page)
    await panel(page).getByText(/手机未同步.*服务器版本已变化/).tap()
    assert((await panel(page).locator('textarea').inputValue()).includes('手机新增一行'))
    assert.deepEqual(writes,[])
    await panel(page).getByText('恢复为私密新草稿').tap()
    const copy=panel(page).getByText('打开恢复的草稿')
    await copy.waitFor()
    const id=Number((await copy.getAttribute('href')).split('/').at(-1))
    assert.notEqual(id,doc.id)
    const recovered=await request('/api/posts/'+id+'?draft=true&depth=0',writer)
    assert.equal(recovered._status,'draft')
    assert.equal(recovered.visibility,'private')
    assert.equal(recovered.cover,image.id)
    assert.equal(recovered.category,'travel')
    assert(!recovered.commentsEnabled&&!recovered.likesEnabled)
    assert(JSON.stringify(recovered.body).includes('手机新增一行'))
    assert.equal((await read()).updatedAt,newer.updatedAt)
    await request('/p/'+id,null,'GET',undefined,404)
    assert.deepEqual(writes,['POST'])
    console.log('PASS reopen after crash, newer server revision, explicit private copy only and no PATCH')
    await page.close()

    await login(bob.token)
    page=await open(base+path+'create')
    await expand(page)
    await panel(page).getByText('在此设备开启').waitFor()
    assert(!(await panel(page).innerText()).includes('手机未同步'))
    await page.close()
    await login(admin.token)
    page=await open()
    assert.equal(await panel(page).count(),0)
    await page.close()
    await login(writer)
    console.log('PASS shared browser: separate accounts, no local capture while editing another author')

    page=await open(base+path+'create')
    await status(page).getByText('本机草稿（1）').waitFor()
    const second=await open(base+path+'create')
    await status(second).getByText('本机草稿（1）').waitFor()
    await ctx.setOffline(true)
    await title(page).fill('新手记甲')
    await title(second).fill('新手记乙')
    await Promise.all([saved(page),saved(second)])
    assert.deepEqual((await rows(page)).map(r=>r.content.title).sort(),['手机未同步','新手记甲','新手记乙'].sort())
    await title(page).fill('刚切入后台')
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    await saved(page)
    assert((await rows(page)).some(r=>r.content.title==='刚切入后台'))
    await page.close()
    await second.close()
    await ctx.setOffline(false)
    console.log('PASS simultaneous new posts use independent slots and pagehide flushes pending input')

    page=await open()
    await status(page).getByText('本机草稿（3）').waitFor()
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{
        const req=indexedDB.open('shanwai-writing')
        req.onsuccess=()=>resolve(req.result)
      })
      await new Promise(resolve=>{
        const tx=db.transaction('entries','readwrite'), store=tx.objectStore('entries')
        const req=store.getAll()
        req.onsuccess=()=>{
          const record=req.result.find(r=>r.post)
          record.expires=Date.now()-1
          record.saved=record.expires-7*86400000
          store.put(record)
        }
        tx.oncomplete=resolve
      })
      db.close()
    })
    await expand(page)
    await status(page).getByText('本机草稿（2）').waitFor()
    assert(!(await rows(page)).some(r=>r.post))
    await panel(page).getByText(/刚切入后台/).tap()
    await panel(page).getByText('恢复为私密新草稿').tap()
    await panel(page).getByText('打开恢复的草稿').waitFor()
    page.once('dialog',d=>d.accept())
    await panel(page).getByText('丢弃这份本机草稿').tap()
    await status(page).getByText('本机草稿（1）').waitFor()
    console.log('PASS expired snapshots removed, never-created post recovered, manual discard')

    await title(page).fill('在线同步')
    await saved(page)
    await status(page).getByText('已同步服务器').waitFor()
    assert.equal((await read()).title,'在线同步')
    assert.equal((await rows(page)).length,1)
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(value,...args){
        if(value?.content){IDBObjectStore.prototype.put=put;this.transaction.abort();return}
        return put.call(this,value,...args)
      }
    })
    await ctx.setOffline(true)
    await title(page).fill('存储故障')
    await panel(page).getByText(/本机保存失败/).waitFor()
    assert(!(await status(page).innerText()).includes('已存本机'))
    assert.equal((await rows(page)).length,1)
    await panel(page).getByText('重试本机保存').tap()
    await saved(page)
    assert((await rows(page)).some(r=>r.content.title==='存储故障'))
    page.once('dialog',d=>d.accept())
    await panel(page).getByText('关闭并清空本机草稿').tap()
    await status(page).getByText(/未开启/).waitFor()
    assert.equal((await rows(page)).length,0)
    await page.close()
    console.log('PASS exact sync retirement, storage failure leaves prior copies intact, explicit disable and clear')

    await ctx.setOffline(false)
    for (const slug of ['albums','music','videos','places','trips','moments']) {
      const route='/api/'+slug+'?draft=true&limit=1'
      const before=(await request(route,writer)).totalDocs
      const tab=await ctx.newPage()
      await tab.goto(base+'/admin/collections/'+slug+'/create')
      await title(tab).waitFor()
      assert.equal(await panel(tab).count(),0)
      await tab.close()
      assert.equal((await request(route,writer)).totalDocs,before,slug)
    }
    const count=(await request('/api/posts?draft=true&limit=1',writer)).totalDocs
    page=await open(base+path+'create')
    await title(page).fill('从手机新建')
    await page.waitForTimeout(2200)
    assert.equal((await request('/api/posts?draft=true&limit=1',writer)).totalDocs,count)
    const created=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/posts'&&r.status()===201)
    await page.locator('#action-save-draft').tap()
    const first=(await (await created).json()).doc
    assert.equal(first._status,'draft')
    await page.waitForURL(base+path+first.id)
    await title(page).fill('首次保存后自动续写')
    await page.waitForResponse(r=>r.request().method()==='PATCH'&&new URL(r.url()).pathname==='/api/posts/'+first.id&&r.ok())
    const updated=await request('/api/posts/'+first.id+'?draft=true&depth=0',writer)
    assert.equal(updated.title,'首次保存后自动续写')
    assert.notEqual(updated.updatedAt,first.updatedAt)
    console.log('PASS seven create pages never write on GET, manual first save and subsequent autosave')

    await expand(page)
    await panel(page).getByText('在此设备开启').tap()
    await panel(page).getByText('关闭并清空本机草稿').waitFor()
    await request('/api/posts/'+first.id+'?draft=true',writer,'PATCH',{
      updatedAt:updated.updatedAt,title:'另一设备已保存',_status:'draft'})
    await title(page).fill('发生冲突的文字')
    await status(page).getByText(/版本冲突/).waitFor()
    await saved(page)
    const pending=await rows(page)
    assert.equal(pending.length,1)
    assert.equal(pending[0].content.title,'发生冲突的文字')
    assert.equal((await request('/api/posts/'+first.id+'?draft=true&depth=0',writer)).title,'另一设备已保存')
    await page.close()
    console.log('PASS actual 409 preserves local snapshot without replacing server revision')

    page=await open()
    await expand(page)
    await panel(page).getByText(/发生冲突的文字/).tap()
    await login(bob.token)
    const rejected=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/posts')
    await panel(page).getByText('恢复为私密新草稿').tap()
    assert.equal((await rejected).status(),403)
    await panel(page).getByText(/恢复未确认/).waitFor()
    assert.equal((await rows(page)).length,1)
    assert.equal((await request('/api/posts?draft=true',bob.token)).totalDocs,0)
    console.log('PASS changed login cannot restore under another account or lose local text')
  } finally {await browser.close()}
}
