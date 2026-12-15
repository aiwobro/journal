import { getPayload } from 'payload'
import config from '@payload-config'
import { relationshipID } from './access'
import { albumPhotos, coverOf, type Frame } from './albumRules'
import type { Album } from './payload-types'
import { soundtrack } from './publishedMusic'
import { authorize } from './published'
import { mediaImage, missing } from './publishedImage'

const published = { _status: { equals: 'published' } }
const url = (id: number) => '/albums/' + id

// Only this server-only unlock snapshot includes the verifier.
export async function albumGate(raw:string) {
  const id = relationshipID(raw)
  if (!id || String(id)!==raw) return null
  const cms = await getPayload({config})
  const {docs} = await cms.find({
    collection:'albums', draft:false, overrideAccess:true, depth:0, limit:1, showHiddenFields:true,
    where:{and:[published,{id:{equals:id}}]},
    select:{visibility:true,owner:true,createdAt:true,updatedAt:true,readingDigest:true},
  })
  return docs[0] ? {...docs[0],resource:'album' as const} : null
}

async function edition(raw:string) {
  const id = relationshipID(raw)
  if (!id || String(id)!==raw) return null
  const cms = await getPayload({config})
  const {docs} = await cms.find({
    collection:'albums', draft:false, overrideAccess:true, depth:0, limit:1,
    where:{and:[published,{id:{equals:id}}]},
  })
  const album = docs[0]
  const owner = relationshipID(album?.owner)
  if (!album || !owner) return null
  const access = await authorize({...album, resource:'album'},cms.secret)
  if (!access || access==='locked') return access
  const photos = albumPhotos(album.photos)
  return photos && {album,owner,photos}
}

export async function albumImage(raw:string, image:string, small:boolean) {
  const current = await edition(raw)
  if (!current || current==='locked') return missing()
  const {owner,photos} = current
  const id = image==='cover' ? coverOf(photos)?.id : relationshipID(image)
  if (!id || !photos.some(f=>f.id===id)) return missing()
  return mediaImage(owner,id,small)
}

async function authors(ids:number[]) {
  const cms = await getPayload({config})
  if (!ids.length) return new Map<number,string>()
  const {docs} = await cms.find({collection:'users',depth:0,limit:ids.length,overrideAccess:true,
    where:{id:{in:ids}},select:{name:true}})
  return new Map(docs.map(u=>[u.id,u.name]))
}

function card(album:Album, photos:Frame[], author:string, small:boolean) {
  return {title:album.title,summary:album.summary ?? '',author,date:album.updatedAt.slice(0,10),
    count:photos.length,url:url(album.id),image:photos.length ? url(album.id)+'/photos/cover'+(small?'?thumb=1':'') : undefined}
}

export async function albumList(page:number) {
  const cms = await getPayload({config})
  const {docs,totalPages} = await cms.find({collection:'albums',depth:0,limit:9,page,draft:false,overrideAccess:true,
    where:{and:[published,{visibility:{equals:'public'}}]},sort:['-updatedAt','-id']})
  const names = await authors(docs.map(a=>relationshipID(a.owner)!).filter(Boolean))
  const entries = docs.map(a=>card(a,albumPhotos(a.photos) ?? [],names.get(relationshipID(a.owner)!) ?? '',true))
  return {entries,pages:totalPages}
}

export async function albumDetail(raw:string) {
  const current = await edition(raw)
  if (!current || current==='locked') return current
  const {album,photos,owner} = current
  const names = await authors([owner])
  const cms = await getPayload({config})
  const images = !photos.length ? [] : (await cms.find({collection:'media',depth:0,overrideAccess:true,limit:photos.length,
    where:{and:[{owner:{equals:owner}},{id:{in:photos.map(f=>f.id)}}]},select:{width:true,height:true}})).docs
  const sizes = new Map(images.map(m=>[m.id,m]))
  return {track:await soundtrack(album.soundtrack,owner), restricted:album.visibility!=='public',
    entry:card(album,photos,names.get(owner) ?? '',false), photos:photos.map((f,i)=>{
    const src = url(album.id)+'/photos/'+f.id
    const size = sizes.get(f.id)
    return {src,thumb:src+'?thumb=1',alt:f.caption || '第 '+(i+1)+' 张照片',caption:f.caption ?? '',
      place:f.place ?? '',taken:f.taken?.replace('T',' '),width:size?.width ?? undefined,height:size?.height ?? undefined}
  })}
}
