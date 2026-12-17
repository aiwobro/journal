import assert from 'node:assert/strict'
import { copyFile, mkdir, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

export async function mediaTest({base,folder,request,phone,bob,admin,image,boat,forest,content,storyBody,unpublished}) {
  const auth=token=>token?{authorization:'JWT '+token}:{}
  const dir=path.join(folder,'media')
  const file='/api/media/file/'+image.filename
  assert.match(image.filename,/^[a-f0-9-]{36}\.webp$/)
  const check=async (route,status,token,method='GET')=>{
    const res=await fetch(base+route,{method,headers:{...auth(token),range:'bytes=3-1',
      'if-none-match':'*','if-modified-since':'Wed, 21 Oct 2099 07:28:00 GMT'}})
    assert.equal(res.status,status,method+' '+route)
    assert.match(res.headers.get('cache-control'),/private, no-store/)
    assert.equal(res.headers.get('cross-origin-resource-policy'),'same-origin')
    assert.equal(res.headers.get('x-content-type-options'),'nosniff')
    for(const k of ['content-range','etag','last-modified','accept-ranges'])assert(!res.headers.has(k),k)
    const data=Buffer.from(await res.arrayBuffer())
    if(status===404)assert(!res.headers.has('content-type'))
    if(status===404||method==='HEAD')assert.equal(data.length,0)
    else {
      assert.equal(res.headers.get('content-type'),'image/webp')
      assert.equal((await sharp(data).metadata()).format,'webp')
    }
  }
  await copyFile(path.join(dir,image.filename),path.join(dir,'unregistered.webp'))
  for(const method of ['GET','HEAD']){
    for(const token of [null,bob.token])await check(file,404,token,method)
    for(const token of [phone.token,admin.token])await check(file,200,token,method)
    await check('/api/media/file/unregistered.webp',404,admin.token,method)
  }
  console.log('PASS CMS file: registered owner/admin only, conditional GET/HEAD and orphan denial')

  const upload=async(data,expected,suffix='',token=phone.token)=>{
    const form=new FormData()
    form.append('_payload','{}')
    form.append('file',new Blob([data],{type:'image/png'}),'private-location.png')
    const result=await request('/api/media'+suffix,token,'POST',form,expected)
    assert(!JSON.stringify(result).includes('private-location'))
    assert(!JSON.stringify(result).includes(folder))
    return result.doc
  }
  await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),400)
  const pic=sharp({create:{width:96,height:48,channels:4,background:'#ff000080'}})
  const png=await pic.clone().withMetadata().png().toBuffer()
  await upload(png,403,'',null)
  const photo=await upload(png,201,'?uploadEdits[crop][width]=12&uploadEdits[crop][height]=8')
  assert.equal(photo.width,96);assert.equal(photo.height,48)
  const meta=await sharp(await request('/api/media/file/'+photo.filename,phone.token)).metadata()
  assert(meta.hasAlpha && !meta.exif && !meta.icc && !meta.xmp)
  await upload(await pic.clone().webp().toBuffer(),201)
  console.log('PASS static upload, opaque names, transparency, metadata removal and disabled crop')

  const create=async visibility=>(await request('/api/posts?depth=0',phone.token,'POST',{
    title:'媒体边界',body:storyBody('关联照片'),cover:image.id,visibility,_status:'published'},201)).doc
  const first=await create('public'), other=await create('private')
  const root='/p/'+first.id, thumb='/cover?thumb=1', inline='/photos/'+boat.id
  const save=async(fields,draft=false)=>{
    const api='/api/posts/'+first.id
    const {updatedAt}=await request(api+'?draft=true&depth=0',phone.token)
    await request(api+(draft?'?draft=true':''),phone.token,'PATCH',{updatedAt,_status:draft?'draft':'published',...fields})
  }
  for(const suffix of [thumb,inline]){
    await check(root+suffix,200)
    await check('/p/'+other.id+suffix,404,bob.token)
    await check('/p/'+other.id+suffix,200,phone.token)
  }
  await save({cover:unpublished.id,body:content('草稿')},true)
  assert((await request(root+'/cover')).equals(await request(file,phone.token)))
  await check(root+inline,200)
  await save({cover:forest.id,body:content('替换并移除')})
  assert((await request(root+'/cover')).equals(await request('/api/media/file/'+forest.filename,phone.token)))
  await check(root+inline,404)
  await check(root+thumb,200)
  await save({visibility:'private'})
  for(const method of ['GET','HEAD'])for(const endpoint of ['/cover',thumb,inline])
    await check(root+endpoint,404,null,method)
  await check(root+thumb,200,phone.token)
  await save({visibility:'public'})
  await check(root+thumb,200)
  await save({_status:'draft'})
  await check(root+thumb,404)
  console.log('PASS shared and cached photos: draft isolation, removal, replacement, private, republish and withdrawal')

  const owner=admin.user.id, fake='a'.repeat(64)
  const video=path.join(folder,'video',String(owner))
  await mkdir(video,{recursive:true})
  await writeFile(path.join(video,fake+'.json'),JSON.stringify({key:fake,width:8,height:8,size:1,bytes:1,seconds:1}))
  for(const suffix of ['.poster','.mp4'])await symlink(path.join(dir,image.filename),path.join(video,fake+suffix))
  for(const part of ['poster','play']){
    const route='/studio-video?owner='+owner+'&key='+fake+'&'+part+'=1'
    for(const method of ['GET','HEAD'])await check(route,404,admin.token,method)
  }
  console.log('PASS video poster and stream reject symlink substitutions')
}
