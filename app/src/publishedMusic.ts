import { getPayload } from 'payload'
import config from '@payload-config'
import type { Music } from './payload-types'
import { authorize } from './published'
import { relationshipID } from './access'
import { mediaImage, missing } from './publishedImage'
import { playback, sound } from './soundLibrary'

const published = { _status:{equals:'published'} }
const visible = {visibility:{equals:'public'}}

export async function musicGate(raw:string) {
  const id=relationshipID(raw)
  if(!id || String(id)!==raw) return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'music',draft:false,overrideAccess:true,depth:0,limit:1,showHiddenFields:true,
    where:{and:[published,{id:{equals:id}}]},
    select:{visibility:true,owner:true,createdAt:true,updatedAt:true,readingDigest:true}})
  return docs[0] ? {...docs[0],resource:'music' as const} : null
}

async function edition(raw:string) {
  const id=relationshipID(raw)
  if(!id || String(id)!==raw) return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'music',draft:false,overrideAccess:true,depth:0,limit:1,
    where:{and:[published,{id:{equals:id}}]}})
  const track=docs[0]
  const owner=relationshipID(track?.owner)
  if(!track || !owner) return null
  const access=await authorize({...track,resource:'music'},cms.secret)
  if(!access || access==='locked') return access
  return {track,owner}
}

// Explicit projection: no clip key, private metadata, owner ID or verifier in RSC.
function card(track:Music) {
  const url='/music/'+track.id
  const version='?v='+encodeURIComponent(track.updatedAt)
  return {url,title:track.title,artist:track.artist||'',summary:track.summary||'',seconds:track.seconds||0,
    src:url+'/stream'+version,cover:relationshipID(track.cover)?url+'/cover'+version:undefined,
    restricted:track.visibility!=='public'}
}

export async function musicList(page:number) {
  const cms=await getPayload({config})
  const {docs,totalPages}=await cms.find({collection:'music',draft:false,overrideAccess:true,depth:0,limit:9,page,
    where:{and:[published,visible]},sort:['-updatedAt','-id']})
  return {entries:docs.map(card),pages:totalPages}
}

export async function soundtrack(id:number|null|undefined,owner:unknown) {
  const author=relationshipID(owner)
  if(!id || !author) return undefined
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'music',draft:false,overrideAccess:true,depth:0,limit:1,
    where:{and:[published,visible,{owner:{equals:author}},{id:{equals:id}}]}})
  return docs[0] ? card(docs[0]) : undefined
}

export async function musicDetail(id:string) {
  const current=await edition(id)
  return current && current!=='locked' ? card(current.track) : current
}

export async function musicSource(id:string,version:string|null) {
  const current=await edition(id)
  if(!current || current==='locked' || (version!==null && current.track.updatedAt!==version)) return null
  const clip=await sound(current.owner,current.track.sourceKey)
  return clip ? playback(current.owner,clip) : null
}

export async function musicCover(id:string,version:string|null) {
  const current=await edition(id)
  if(!current || current==='locked' || (version!==null && current.track.updatedAt!==version)) return missing()
  const cover=relationshipID(current.track.cover)
  return cover ? mediaImage(current.owner,cover,true) : missing()
}
