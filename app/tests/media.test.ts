import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, symlink, writeFile, link } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { prepareDirectory, readMedia } from '../src/mediaFiles.ts'
import { cleanWebP, photoFile } from '../src/photoFile.ts'
import { sound } from '../src/soundLibrary.ts'
import { audioResponse } from '../src/audioStream.ts'

test('reject metadata, animation containers, arbitrary bytes and trailing data',async()=>{
  const image=sharp({create:{width:10,height:10,channels:3,background:'#ccc'}})
  const clean=await image.clone().webp().toBuffer()
  assert(cleanWebP(clean))
  assert(!cleanWebP(await image.clone().withMetadata().webp().toBuffer()))
  assert(!cleanWebP(await image.clone().jpeg().toBuffer()))
  assert(!cleanWebP(Buffer.concat([clean,Buffer.from('secret')])))
  const animation=Buffer.from(clean)
  animation.write('ANIM',12)
  assert(!cleanWebP(animation))
})

test('checked descriptors reject redirects, hard links, oversized sidecars and changed stream sizes',async()=>{
  await mkdir('.runs',{recursive:true})
  const dir=await mkdtemp(path.resolve('.runs/media-'))
  const media=await prepareDirectory(dir,'media')
  const key='a'.repeat(32)
  const file=path.join(media,'test.webp')
  const bytes=await sharp({create:{width:10,height:10,channels:3,background:'#ccc'}}).webp().toBuffer()
  await writeFile(file,bytes)
  const photo={filename:'test.webp',updatedAt:'1',mimeType:'image/webp'}
  assert.equal((await photoFile(dir,photo)).status,200)
  await assert.rejects(readMedia(file,bytes.length-1))
  const mismatch=await audioResponse(new Request('http://localhost/',{headers:{range:'bytes=0-2'}}),
    async()=>({file,type:'audio/mpeg',expectedSize:bytes.length+1}))
  assert.equal(mismatch.status,404)
  assert(!mismatch.headers.has('content-range'))
  await symlink(file,path.join(media,'redirect.webp'))
  await symlink(media,path.join(dir,'audio'))
  await assert.rejects(prepareDirectory(dir,'audio','1'))
  await assert.rejects(readMedia(path.join(dir,'audio','test.webp'),1024))
  await link(file,path.join(media,'hard.webp'))
  for(const filename of ['hard.webp','redirect.webp','../test.webp'])for(const small of [true,false])
    assert.equal((await photoFile(dir,{...photo,filename},small)).status,404)
  const saved=process.env.SITE_DATA_DIR
  try {
    process.env.SITE_DATA_DIR=dir
    await mkdir(path.join(media,'1'))
    await writeFile(path.join(media,'1',key+'.json'),JSON.stringify({key,size:5,seconds:5,format:'mp3'}))
    assert.equal(await sound(1,key),null)
  } finally {
    if(saved===undefined)delete process.env.SITE_DATA_DIR
    else process.env.SITE_DATA_DIR=saved
  }
})
