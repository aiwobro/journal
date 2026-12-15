import {getPayload} from 'payload'
import config from '@payload-config'
import {relationshipID} from './access'
import {authorize} from './published'
import {mediaImage,missing} from './publishedImage'
import {clip,videoFile,videoPoster,type Clip} from './videoLibrary'
import type {Video} from './payload-types'
import {filmIDs,type StoryNode} from './structure'

const published={_status:{equals:'published'}}
const visible={visibility:{equals:'public'}}
const identifier=(raw:string)=>String(relationshipID(raw))===raw?relationshipID(raw):null

export async function videoGate(raw:string){
  const id=identifier(raw)
  if(!id)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'videos',draft:false,overrideAccess:true,depth:0,limit:1,showHiddenFields:true,
    where:{and:[published,{id:{equals:id}}]},select:{owner:true,visibility:true,createdAt:true,updatedAt:true,readingDigest:true}})
  return docs[0]?{...docs[0],resource:'video' as const}:null
}

async function resolve(work:Video){
  const owner=relationshipID(work.owner)
  const item=owner&&await clip(owner,work.sourceKey)
  return item?{work,owner:owner!,item}:null
}
async function edition(raw:string){
  const id=identifier(raw)
  if(!id)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'videos',draft:false,overrideAccess:true,depth:0,limit:1,where:{and:[published,{id:{equals:id}}]}})
  const work=docs[0]
  if(!work)return null
  const access=await authorize({...work,resource:'video'},cms.secret)
  if(!access||access==='locked')return access
  return resolve(work)
}
function project({work,item}:{work:Video;item:Clip}){
  const url='/videos/'+work.id,version='?v='+encodeURIComponent(work.updatedAt)
  return {id:work.id,url,title:work.title,artist:work.artist||'',summary:work.summary||'',place:work.place||'',taken:work.taken||'',
    width:item.width,height:item.height,seconds:item.seconds,src:url+'/stream'+version,cover:url+'/cover'+version,
    thumb:url+'/cover'+version+'&thumb=1',restricted:work.visibility!=='public'}
}
async function cards(docs:Video[]){
  const resolved=await Promise.all(docs.map(resolve))
  return resolved.flatMap(row=>row?[project(row)]:[])
}
export async function videoList(page:number){
  const cms=await getPayload({config})
  const {docs,totalPages}=await cms.find({collection:'videos',draft:false,overrideAccess:true,depth:0,limit:9,page,
    where:{and:[published,visible]},sort:['-updatedAt','-id']})
  return {entries:await cards(docs),pages:totalPages}
}
export async function storyFilms(body:{root:StoryNode},writer:unknown){
  const ids=filmIDs(body),owner=relationshipID(writer)
  if(!ids?.size||!owner)return []
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'videos',draft:false,overrideAccess:true,depth:0,limit:ids.size,
    where:{and:[published,visible,{owner:{equals:owner}},{id:{in:[...ids]}}]}})
  return cards(docs)
}
export async function videoDetail(id:string){
  const current=await edition(id)
  return current&&current!=='locked'?project(current):current
}
export async function videoSource(id:string,version:string|null){
  const row=await edition(id)
  if(!row||row==='locked'||row.work.updatedAt!==version)return null
  return videoFile(row.owner,row.item)
}
export async function videoCover(id:string,q:URLSearchParams){
  const row=await edition(id)
  if(!row||row==='locked'||row.work.updatedAt!==q.get('v'))return missing()
  const cover=relationshipID(row.work.cover),small=q.get('thumb')==='1'
  return cover?mediaImage(row.owner,cover,small):videoPoster(row.owner,row.item,small)
}
