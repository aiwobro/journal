import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'

export async function guestbookTest({base,folder,request,phone,bob,admin,adminPassword,pw,login}){
  const path='/guestbook/letters'
  const denied=[401,403,404]
  const list=()=>request('/api/letters?sort=-id&limit=50',admin.token)
  async function moderate(id,status,fields={}){
    const route='/api/letters/'+id
    const {updatedAt}=await request(route,admin.token)
    return request(route,admin.token,'PATCH',{status,updatedAt,...fields})
  }
  async function api(data,status=200,user,query='',overrides={}){
    const res=await fetch(base+path+query,{method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,
      headers:{...user?{authorization:'JWT '+user.token}:{},...data?{origin:base,'content-type':'application/json'}:{},...overrides}})
    assert.equal(res.status,status,'guestbook '+status+' expected, got '+res.status)
    assert.match(res.headers.get('cache-control'),/private, no-store/)
    assert(!res.headers.get('set-cookie'))
    return res.json()
  }
  const view=(query='',status=200)=>api(null,status,null,query)
  const guest={nickname:'松影',message:'今天的山路开满了杜鹃。'}
  const reply=(parent,message,user=phone,status=201)=>api({parent,writer:user.user.id,message},status,user)
  assert.deepEqual(await view(),{items:[],more:false})
  assert((await request('/guestbook')).includes('欢迎留下第一句话'))
  for(const token of [null,phone.token,bob.token])await request('/api/letters',token,'GET',undefined,denied)
  for(const token of [null,phone.token,admin.token])await request('/api/letters',token,'POST',guest,denied)
  for(const q of ['?parent=0','?before=0','?parent=1&parent=2','?post=3','?before=foo','?before=9007199254740992'])await view(q,400)
  await api(guest,403,null,'',{origin:'https://example.test'})
  await api(guest,403,null,'',{'sec-fetch-site':'cross-site'})
  await api(guest,415,null,'',{'content-type':'text/plain'})
  await api({...guest,message:'z'.repeat(8300)},413)
  for(const bad of [{nickname:'作 者'},{nickname:' '},{message:'  '},{message:'<img src=x>'},{message:'https://example.test'},
    {message:'a'.repeat(1001)},{status:'approved'},{kind:'admin'},{post:1},{parent:'1'},{parent:0},{website:'ads'},{owner:2}]){
    await api({...guest,...bad},400)
  }
  await api(guest,409,phone)
  assert.deepEqual(await api(guest,201),{status:'pending'})
  await api({...guest,nickname:'第二个名字'},409)
  const root=(await list()).docs[0], id=root.id
  assert.equal(root.status,'pending')
  const focused='/guestbook?thread='+id
  const thread='?parent='+id
  const notVisible=async()=>{
    await view(thread,404)
    await request(focused,admin.token,'GET',undefined,404)
    for(const token of [null,phone.token,admin.token]){
      const html=await request('/guestbook',token)
      assert(!html.includes(guest.message) && !html.includes('林间回信'))
    }
    assert.equal((await view()).items.length,0)
  }
  await notVisible()
  await reply(id,'待审留言不能回复',phone,404)
  await request('/api/letters/'+id,phone.token,'GET',undefined,denied)
  await request('/api/letters/'+id,phone.token,'PATCH',{status:'approved'},denied)
  await request('/api/letters/'+id,admin.token,'DELETE',undefined,denied)
  const route='/api/letters/'+id
  await request(route,admin.token,'PATCH',{status:'approved'},428)
  const email='reviewer@example.test'
  await request('/api/users',admin.token,'POST',{email,name:'审核员',password:pw,role:'admin'},201)
  const reviewer=await login(email,pw)
  const race=await Promise.all([admin,reviewer].map(({token},i)=>
    request(route,token,'PATCH',{status:i?'hidden':'approved',updatedAt:root.updatedAt},[200,409])))
  assert.equal(race.filter(result=>result.doc).length,1)
  const winner=race.find(result=>result.doc).doc
  assert.notEqual(winner.updatedAt,root.updatedAt)
  assert.equal((await request(route,admin.token)).status,winner.status)
  await request(route,reviewer.token,'PATCH',{status:'pending',updatedAt:root.updatedAt},409)
  console.log('PASS simultaneous administrators: stale and missing review revisions cannot overwrite the winner')
  await moderate(id,'approved',{message:'改写',kind:'author',nickname:'伪造',parent:1})
  const shown=(await view()).items[0]
  assert.equal(shown.nickname,guest.nickname)
  assert.equal(shown.message,guest.message)
  assert.equal(shown.kind,'visitor')
  assert.deepEqual(Object.keys(shown).sort(),['date','id','kind','message','more','nickname','replies'])
  assert((await request(focused)).includes(guest.message))
  await api({parent:id,writer:phone.user.id,message:'伪造'},403)
  await api({parent:id,writer:bob.user.id,message:'账号切换'},409,phone)
  await api({parent:id,writer:phone.user.id,nickname:'冒名',message:'伪造'},409,phone)
  const answer=(await reply(id,'林间回信')).reply
  assert.equal(answer.kind,'author')
  assert.equal(answer.nickname,phone.user.name)
  await reply(id,'林间回信',phone,409)
  await reply(answer.id,'回复下的回复',admin,404)
  const second=(await reply(id,'感谢来信',admin)).reply
  assert.equal(second.kind,'admin')
  assert.deepEqual((await view(thread)).items[0].replies,[answer,second])
  await moderate(second.id,'hidden')
  await moderate(id,'hidden')
  await notVisible()
  await reply(id,'主留言已隐藏',admin,404)
  await moderate(id,'approved')
  assert.deepEqual((await view(thread)).items[0].replies,[answer])
  console.log('PASS guestbook submission, filtering, immutable CMS fields, admin-only review, verified replies and hidden trees')
  for(let i=0;i<5;i++)await reply(id,'另一封回信'+i,bob)
  const latest=(await view(thread)).items[0]
  assert.equal(latest.replies.length,4)
  assert(latest.more)
  const early=(await view(thread+'&before='+latest.replies[0].id)).items[0]
  assert.equal(early.replies.length,2)
  assert.equal(early.more,false)
  assert.deepEqual(early.replies[0],answer)
  assert.equal(new Set([...early.replies,...latest.replies].map(x=>x.id)).size,6)
  const fixture=(sql)=>{
    const db=new DatabaseSync(folder+'/site.sqlite')
    try{db.exec(sql)}finally{db.close()}
  }
  fixture(`WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<8)
    INSERT INTO letters(status,nickname,kind,message) SELECT 'approved','旅人','visitor','信笺'||n FROM nums`)
  const page=(await view())
  assert(page.more && page.items.length===8)
  const tail=await view('?before='+page.items.at(-1).id)
  assert.deepEqual(tail.items,[latest])
  assert(!tail.more)
  assert(!(await request('/')).includes(guest.message))
  assert(!(await request('/guestbook')).includes('山径上的青苔让我想起家乡。'))
  console.log('PASS guestbook pagination, approval recheck, isolation from article comments')
  const browser=['1','guestbook','consistency'].includes(process.env.SITE_BROWSER)
  if(browser){
    const {guestbookBrowser}=await import('./guestbook-browser.mjs')
    await guestbookBrowser({base,list,adminPassword,pw})
  }
  fixture(`WITH RECURSIVE nums(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM nums WHERE n<200)
    INSERT INTO letters(nickname,kind,message) SELECT '测试','visitor','队列'||n FROM nums`)
  await api({...guest,message:'待审上限'},429)
  fixture("UPDATE letters SET status='hidden' WHERE status='pending'")
  for(let i=2+Number(browser);i<10;i++)await api({...guest,message:'不同内容'+i},201)
  await api({...guest,message:'超过限额'},429)
  console.log('PASS guestbook pending cap, duplicate and rate limits')
}
