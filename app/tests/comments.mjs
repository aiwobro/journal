import assert from 'node:assert/strict'

export async function commentTest({base,folder,request,phone,bob,admin,pw,content,secret}) {
  const denied=[401,403,404]
  const template={title:'雨后，沿溪进山',category:'travel',body:content('雨停了。我们沿着溪水往山上走，松针上还挂着小小的水珠。'),_status:'published'}
  const create=async(fields={})=>(await request('/api/posts',phone.token,'POST',{...template,...fields},201)).doc
  let article=await create()
  const id=article.id, raw='/api/posts/'+id, url='/p/'+id, endpoint=url+'/comments'
  const current=()=>request(raw+'?draft=true&depth=0',phone.token)
  async function patch(data,draft=false){
    const result=await request(raw+(draft?'?draft=true':''),phone.token,'PATCH',{
      updatedAt:(await current()).updatedAt,_status:draft?'draft':'published',...data})
    if(!draft)article=result.doc
  }
  const credentials=who=>typeof who==='string'?{cookie:who}:who?{authorization:'JWT '+who.token}:{}
  const json=async(route,status,who,data,origin=base)=>{
    const res=await fetch(base+route,{
      method:data?'POST':'GET',headers:{...credentials(who),...data?{origin,'content-type':'application/json'}:{}},
      body:data?JSON.stringify(data):undefined,
    })
    assert.equal(res.status,status,route+' '+res.status+' expected '+status)
    assert.match(res.headers.get('cache-control'),/no-store/)
    return res.json()
  }
  const view=(status=200,who,extra='')=>json(endpoint+'?version='+encodeURIComponent(article.updatedAt)+extra,status,who)
  const submit=(message,status=201,who,fields={},origin=base)=>json(endpoint,status,who,{
    identity:who===phone?'author':who===admin?'admin':'visitor',
    nickname:'松间客',message,version:article.updatedAt,...fields},origin)
  const unlock=async data=>{
    const res=await fetch(base+url+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(data)})
    assert.equal(res.status,200)
    return res.headers.get('set-cookie').split(';')[0]
  }
  const list=(who=phone)=>request('/api/comments?depth=0&limit=100&where[post][equals]='+id,who.token)
  async function moderate(record,status,who=phone,expected=200,fields={}) {
    const result=await request('/api/comments/'+record.id,who.token,'PATCH',{status,updatedAt:record.updatedAt,...fields},expected)
    if(result.doc)record.updatedAt=result.doc.updatedAt
  }
  await view(404)
  await submit('未开启',404)
  await patch({commentsEnabled:true},true)
  await view(404)
  await patch({commentsEnabled:true})
  assert.equal((await view()).items.length,0)
  await request('/api/comments',null,'GET',undefined,denied)
  await request('/api/comments',phone.token,'POST',{status:'approved'},denied)
  await submit('跨站',403,null,{},'https://example.test')
  for(const fields of [{status:'approved'},{owner:bob.user.id},{kind:'author'},{nickname:'管理员'},{website:'spam'},
    {post:id+1},{scope:'public'},{parent:-1},{email:'x@example.test'},{nickname:'长'.repeat(25)}]){
    await submit('不允许',400,null,fields)
  }
  for(const value of ['','a'.repeat(1001),'<script>alert(1)</script>','https://example.test'])await submit(value,400)
  await submit('伪装身份',409,null,{identity:'author'})
  await submit('冒用作者',409,bob,{identity:'author'})
  const rootText='山径上的青苔让我想起家乡。'
  const approvedReply='春天来时，小路两边还会开满野花。'
  const result=await submit(rootText)
  assert.deepEqual(result,{status:'pending'})
  await submit(rootText,409)
  const root=(await list()).docs[0]
  assert.equal(root.status,'pending')
  assert.equal(root.owner,phone.user.id)
  assert.equal(root.post,id)
  assert.equal((await list(bob)).totalDocs,0)
  await request('/api/comments/'+root.id,bob.token,'GET',undefined,denied)
  await moderate(root,'approved',bob,denied)
  assert.equal((await view()).items.length,0)
  assert(!(await request(url)).includes(rootText))
  await submit('待审核不可回复',404,null,{parent:root.id})
  await request('/api/comments/'+root.id,phone.token,'PATCH',{status:'approved'},428)
  const stale={...root}
  await moderate(root,'approved',phone,200,{post:999,owner:bob.user.id,kind:'author',message:'替换正文',nickname:'假名'})
  await moderate(stale,'hidden',admin,409)
  const visible=await view()
  assert.equal(visible.items[0].message,rootText)
  assert.equal(visible.items[0].kind,'visitor')
  assert.equal(visible.items[0].nickname,'松间客')
  assert.deepEqual(Object.keys(visible.items[0]).sort(),['date','id','kind','message','more','nickname','replies'])
  assert((await request(url)).includes(rootText))
  const approved=await submit(approvedReply,201,phone,{parent:root.id,nickname:'冒用别名'})
  assert.equal(approved.status,'approved')
  const author=(await view()).items[0].replies[0]
  assert.equal(author.kind,'author')
  assert.equal(author.nickname,'林舟')
  await submit('不能回复二级',404,null,{parent:author.id})
  await submit('我也看到了。',201,null,{parent:root.id})
  const second=(await list()).docs[0]
  assert.equal((await view()).items[0].replies.length,1)
  await moderate(second,'approved',admin)
  assert.equal((await view()).items[0].replies.length,2)
  await moderate(second,'hidden')
  await moderate(root,'hidden')
  assert(!(await request(url)).includes(approvedReply))
  assert.equal((await view()).items.length,0)
  await view(404,null,'&parent='+root.id)
  await submit('隐藏主评论不可回复',404,null,{parent:root.id})
  await moderate(root,'approved',admin)
  assert.equal((await view()).items[0].replies.length,1)
  console.log('PASS opt-in, visitor validation, authenticated badges, author moderation and hidden reply trees')
  const other=await create({commentsEnabled:true})
  await json('/p/'+other.id+'/comments',404,null,{message:'跨篇回复',nickname:'星子',parent:root.id,identity:'visitor',version:other.updatedAt})
  await json('/p/'+other.id+'/comments?version='+encodeURIComponent(other.updatedAt)+'&parent='+root.id,404)
  for(let n=0;n<5;n++)await submit('管理员回复'+n,201,admin,{parent:root.id})
  const replies=(await view()).items[0]
  assert.equal(replies.replies.length,4)
  assert.equal(replies.more,true)
  const remaining=await view(200,null,'&parent='+root.id+'&cursor='+replies.replies.at(-1).id)
  assert.equal(remaining.replies.length,2)
  assert.equal(remaining.replies[0].kind,'admin')
  assert.equal(remaining.more,false)
  for(let n=0;n<8;n++)await submit('翻页主评论'+n,201,phone)
  const first=await view()
  assert.equal(first.items.length,8)
  assert.equal(first.more,true)
  assert.equal((await view(200,null,'&cursor='+first.items.at(-1).id)).items[0].id,root.id)
  assert((await request(url+'?thread='+root.id,phone.token)).includes(rootText))
  const busy=await create({commentsEnabled:true})
  for(let n=0;n<11;n++)await json('/p/'+busy.id+'/comments',n===10?429:201,null,{
    message:'限频评论'+n,nickname:'星子',identity:'visitor',version:busy.updatedAt})
  console.log('PASS cross-article isolation, moderation deep link, root/reply pagination and visitor quota')
  const was=article.updatedAt
  await patch({commentsEnabled:false},true)
  await view()
  await patch({commentsEnabled:false})
  await view(404)
  await submit('已关闭',404)
  await patch({commentsEnabled:true,visibility:'private'})
  await view(404)
  await view(404,bob)
  await view(200,admin)
  await submit('私密手记',404)
  await submit('私密讨论仅自己可读',201,phone)
  const password=secret()
  await patch({visibility:'password',newReadingPassword:password})
  await view(404)
  await submit('未授权',404)
  const pass=await unlock({action:'password',password})
  assert.equal((await view(200,pass)).items.length,0)
  await submit('密码读者来信',201,pass)
  assert.equal((await view(200,pass)).items.length,0)
  await submit('口令保护下的讨论',201,phone)
  const oldPassItems=(await view(200,pass)).items
  assert.equal(oldPassItems.length,1)
  const oldPassRoot=oldPassItems[0].id
  await submit('旧密码下的回复',201,phone,{parent:oldPassRoot})
  const rotated=secret()
  await patch({newReadingPassword:rotated})
  const newPass=await unlock({action:'password',password:rotated})
  assert.equal((await view(200,newPass)).items.length,0)
  await submit('密码读者来信',201,newPass)
  await submit('密码读者来信',409,newPass)
  await view(404,newPass,'&parent='+oldPassRoot)
  await submit('试图回复旧版',404,newPass,{parent:oldPassRoot})
  await view(404,pass)
  await submit('已撤销',404,pass)
  await patch({visibility:'link'})
  await view(404)
  const {key}=await json(url+'/unlock',200,phone,{action:'share'})
  const invited=await unlock({action:'invite',key})
  await submit('链接读者来信',201,invited)
  assert.equal((await view(200,invited)).items.length,0)
  await submit('分享范围内的讨论',201,phone)
  const oldLinkItems=(await view(200,invited)).items
  assert.equal(oldLinkItems.length,1)
  const oldLinkRoot=oldLinkItems[0].id
  await submit('旧分享下的回复',201,phone,{parent:oldLinkRoot})
  await patch({title:'新的分享范围'})
  const newLink=await json(url+'/unlock',200,phone,{action:'share'})
  const newInvite=await unlock({action:'invite',key:newLink.key})
  assert.equal((await view(200,newInvite)).items.length,0)
  await view(404,newInvite,'&parent='+oldLinkRoot)
  await submit('尝试跨分享范围回复',404,newInvite,{parent:oldLinkRoot})
  console.log('PASS newly authorized readers cannot list or reply to past password or link discussions')
  await view(404,invited)
  await submit('过期链接',404,invited)
  await patch({visibility:'public'})
  await submit('旧页面提交',409,null,{version:was})
  const restored=await request(url)
  assert(!/私密讨论仅自己可读|口令保护下的讨论|分享范围内的讨论/.test(restored))
  assert.equal((await view()).items.length,8)
  await patch({_status:'draft'})
  await view(404,phone)
  await submit('已撤稿',404)
  console.log('PASS draft isolation, closed comments, link/password revocation, restricted-to-public isolation and withdrawal')
  if(['1','comments','consistency'].includes(process.env.SITE_BROWSER)){
    const { commentBrowser }=await import('./comments-browser.mjs')
    await commentBrowser({base,folder,pw,request,phone,article:other})
  }
}
