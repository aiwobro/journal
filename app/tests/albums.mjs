import assert from 'node:assert/strict'
import sharp from 'sharp'

export async function albumTest({base,request,phone,bob,admin,pw,secret,image,boat,forest,content}) {
  const author=phone.token, denied=[401,403,404]
  const upload=async (buffer,name,expected=201)=>{
    const form=new FormData()
    form.append('_payload','{}')
    form.append('file',new Blob([buffer],{type:'image/jpeg'}),name+'.jpg')
    return (await request('/api/media?depth=0',author,'POST',form,expected)).doc
  }
  const fixture=await sharp({create:{width:1100,height:470,channels:3,background:'#cea967'}})
    .withMetadata({orientation:6}).withExifMerge({IFD0:{Model:'fixture camera'},IFD3:{GPSLatitudeRef:'N',GPSLatitude:'1/1 2/1 3/1'}}).jpeg().toBuffer()
  const meta=await sharp(fixture).metadata()
  assert(meta.exif && meta.orientation===6 && meta.exif.includes('fixture camera'))
  const oversized=Buffer.from(fixture)
  const start=oversized.indexOf(Buffer.from([0xff,0xc0]))
  assert(start>0)
  oversized.writeUInt16BE(8000,start+5)
  oversized.writeUInt16BE(8000,start+7)
  await upload(oversized,'pixel-limit',400)
  const portrait=await upload(fixture,'oriented')
  assert.equal(portrait.width,470);assert.equal(portrait.height,1100)
  const stored=await request('/api/media/file/'+portrait.filename,author)
  assert(!(await sharp(stored).metadata()).exif)
  await request('/api/media/'+portrait.id,author,'PATCH',{alt:'禁止替换'},denied)
  const title='北岸的散步', summary='慢慢走回木屋', caption='一束山光', place='上湖', taken='2026-06-01T06:25'
  const photos=[{id:image.id},{id:portrait.id,cover:true,caption,place,taken},{id:boat.id}]
  const fields={title,summary,photos,_status:'draft'}
  const create=async data=>(await request('/api/albums?draft=true&depth=0',author,'POST',data,201)).doc
  assert((await request('/albums')).includes('还没有公开的相册'))
  await request('/api/albums?draft=true',bob.token,'POST',fields,403)
  await request('/api/albums?draft=true',author,'POST',{...fields,photos:[...photos,photos[0]]},400)
  await request('/api/albums',author,'POST',{...fields,photos:[],_status:'published'},400)
  const doc=await create({...fields,owner:bob.user.id})
  assert.equal(doc.visibility,'private');assert.equal(doc.owner,phone.user.id)
  const raw='/api/albums/'+doc.id,url='/albums/'+doc.id, cover=url+'/photos/cover'
  const photo=id=>url+'/photos/'+id
  const latest=()=>request(raw+'?depth=0&draft=true',author)
  const update=async(fields,draft=false,status=200)=>request(raw+(draft?'?draft=true':''),author,'PATCH',{
    updatedAt:(await latest()).updatedAt,_status:draft?'draft':'published',...fields},status)
  const paths=[cover,photo(portrait.id),photo(image.id)].flatMap(p=>[p,p+'?thumb=1'])
  const hidden=async(cookie='')=>{
    for(const path of paths){const res=await fetch(base+path,{headers:{cookie}});assert.equal(res.status,404,path);assert.match(res.headers.get('cache-control'),/no-store/)}
    assert(!(await request('/albums')).includes(title))
  }
  await hidden()
  await request(url,null,'GET',undefined,404)
  await request(raw+'?draft=true',bob.token,'GET',undefined,denied)
  await request(raw+'?draft=true',null,'GET',undefined,denied)
  assert.equal((await request('/api/albums/versions',bob.token)).totalDocs,0)
  await request(raw,author,'PATCH',{_status:'published'},428)
  const race=await Promise.all(['a','b'].map(x=>request(raw+'?draft=true',author,'PATCH',{updatedAt:doc.updatedAt,summary:x,_status:'draft'},[200,409])))
  assert.equal(race.filter(x=>x.doc).length,1)
  await update({updatedAt:doc.updatedAt},false,409)
  await update({summary})
  await hidden()
  for(const token of [author,admin.token])assert((await request(url,token)).includes(caption))
  await request(url,bob.token,'GET',undefined,404)
  await update({visibility:'public'})
  const html=await request(url)
  for(const item of [title,summary,caption,place,taken.replace('T',' '),'林舟'])assert(html.includes(item),item)
  assert(!/\/api\/media|readingDigest|fixture camera|@example\.test/.test(html))
  assert((await request('/albums')).includes(title))
  assert((await request(cover)).equals(stored))
  await request(photo(forest.id)+'?thumb=1',null,'GET',undefined,404)
  for(const suffix of ['', '?thumb=1']){
    const res=await fetch(base+cover+suffix)
    assert.match(res.headers.get('cache-control'),/private, no-store/)
    const info=await sharp(Buffer.from(await res.arrayBuffer())).metadata()
    assert(!info.exif&&!info.xmp&&!info.iptc&&!info.orientation);assert.equal(info.height,suffix?720:1100)
  }
  console.log('PASS album editor revisions, ownership, private/public, rotated photo, metadata and thumb')
  const post=(await request('/api/posts',author,'POST',{title:'复用照片',cover:portrait.id,body:content('复用'),_status:'published'},201)).doc
  await update({photos:[{id:forest.id,caption:'未发布图注'}],title:'未发布标题'},true)
  assert((await request(url)).includes(caption));assert(!(await request(url)).includes('未发布图注'))
  await request(photo(forest.id),null,'GET',undefined,404)
  await update({title,photos:[{id:forest.id}]})
  for(const suffix of ['','?thumb=1']){
    assert((await request(cover+suffix)).equals(await request(photo(forest.id)+suffix)))
    assert(!(await request(cover+suffix)).equals(stored))
    for(const item of photos)await request(photo(item.id)+suffix,null,'GET',undefined,404)
  }
  assert((await request('/p/'+post.id+'/cover')).equals(stored))
  const other=await create({title:'另一册',photos:[{id:portrait.id}],_status:'draft'})
  await request('/api/albums/'+other.id,author,'PATCH',{updatedAt:other.updatedAt,_status:'published',visibility:'public'})
  const second='/albums/'+other.id
  await request(second+'/photos/'+image.id,null,'GET',undefined,404)
  assert((await request(second+'/photos/'+portrait.id)).equals(stored))
  const password=secret()
  await update({photos,visibility:'password'},false,400)
  await update({photos,visibility:'password',newReadingPassword:password})
  const versions=await request('/api/albums/versions?where[parent][equals]='+doc.id,author)
  const version=versions.docs[0].id
  assert(!JSON.stringify([versions,await latest()]).includes(password));assert(!JSON.stringify(versions).includes('readingDigest'))
  for(const headers of [{},{RSC:'1'}]){
    const res=await fetch(base+url,{headers}), locked=await res.text()
    assert.match(res.headers.get('cache-control'),/no-store/)
    for(const item of [title,caption,place,summary,'林舟',cover,password,'readingDigest'])assert(!locked.includes(item))
  }
  const exchange=async(data,status,token)=>{
    const res=await fetch(base+url+'/unlock',{method:'POST',headers:{origin:base,'content-type':'application/json',...token?{authorization:'JWT '+token}:{}},body:JSON.stringify(data)})
    assert.equal(res.status,status)
    if(status!==200)return
    if(data.action==='share')return (await res.json()).key
    const header=res.headers.get('set-cookie');assert(header.includes('Path='+url+';'));assert.match(header,/HttpOnly/)
    return header.split(';')[0]
  }
  await exchange({action:'password',password:'no'},403)
  const cookie=await exchange({action:'password',password},200)
  const visit=async c=>{for(const path of [url,...paths]){
    const res=await fetch(base+path,{headers:{cookie:c}});assert.equal(res.status,200);await res.arrayBuffer()
  }}
  await visit(cookie);await hidden()
  await update({visibility:'link'})
  await hidden(cookie)
  await exchange({action:'share'},404,bob.token)
  const key=await exchange({action:'share'},200,author)
  const shared=await exchange({action:'invite',key},200)
  await visit(shared)
  await update({title})
  await hidden(shared);await exchange({action:'invite',key},404)
  await update({visibility:'private'})
  await request('/api/albums/versions/'+version+'?draft=true',author,'POST',{},200,{'X-Restore-Base':(await latest()).updatedAt})
  assert.equal((await latest()).visibility,'private')
  await update({visibility:'password'},false,400)
  await update({_status:'draft'})
  await hidden();await request(url,author,'GET',undefined,404)
  assert((await request(second+'/photos/'+portrait.id)).equals(stored))
  const secondRaw='/api/albums/'+other.id
  await request(secondRaw,author,'PATCH',{updatedAt:(await request(secondRaw,author)).updatedAt,_status:'draft'})
  console.log('PASS album reuse across posts, drafts, removal, password/link rotation, restore and withdrawal')
  if(['albums','1'].includes(process.env.SITE_BROWSER)){
    const more=[]
    for(let i=0;i<10;i++)more.push({id:(await upload(fixture,'album-'+i)).id})
    await update({photos:[...photos,...more],visibility:'public',title})
    const draft=await create({title:'山间的路',photos:[],_status:'draft'})
    const {albumBrowser}=await import('./albums-browser.mjs')
    await albumBrowser({base,url,pw,id:draft.id,change:async mode=>{
      await update({visibility:mode,...mode==='password'?{newReadingPassword:password}:{}})
      return mode==='link' ? exchange({action:'share'},200,author) : password
    },latest:()=>request('/api/albums/'+draft.id+'?draft=true&depth=0',author)})
  }
  for(let i=0;i<10;i++)await request('/api/albums',author,'POST',{...fields,title:'分页相册'+i,visibility:'public',_status:'published'},201)
  const list=await request('/albums'), next=await request('/albums?page=2')
  assert.equal((list.match(/class="portfolio"/g)||[]).length,9)
  assert(next.includes('分页相册0'))
  await request('/albums?page=3',null,'GET',undefined,404)
  console.log('PASS album pagination ignores private editions')
}
