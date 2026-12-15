import {readFile, readdir} from 'node:fs/promises'
import path from 'node:path'

export type Clip = {key:string; width:number; height:number; seconds:number; audio:boolean; size:number; bytes:number; codec:'h264'; sourceCodec:'h264'|'hevc'; converted:boolean}
export const videoDir=(owner:number)=>path.resolve(process.env.SITE_DATA_DIR || 'data','video',String(owner))
export const videoKey=(value:unknown):value is string=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
export async function clip(owner:number,key:unknown):Promise<Clip|null>{
  if(!videoKey(key)||!Number.isSafeInteger(owner)||owner<=0)return null
  try {
    const item=JSON.parse(await readFile(path.join(videoDir(owner),key+'.json'),'utf8'))
    return item.key===key && item.width>0 && item.height>0 && item.seconds>0 && item.seconds<=300 ? item : null
  }catch{return null}
}
export async function videoLibrary(owner:number,page:number){
  const entries=await readdir(videoDir(owner)).catch((e:NodeJS.ErrnoException)=>{
    if(e.code==='ENOENT')return []
    throw e
  })
  const keys=entries.filter(n=>n.endsWith('.json')&&videoKey(n.slice(0,-5))).sort()
  const docs=await Promise.all(keys.slice((page-1)*10,page*10).map(n=>clip(owner,n.slice(0,-5))))
  return {docs:docs.filter(Boolean),hasNextPage:page*10<keys.length}
}
export const videoFile=(owner:number,item:Clip)=>({file:path.join(videoDir(owner),item.key+'.mp4'),type:'video/mp4' as const})
export async function videoPoster(owner:number,item:Clip,thumb:boolean){
  const image=await readFile(path.join(videoDir(owner),item.key+(thumb?'.thumb':'.poster'))).catch(()=>null)
  return new Response(image && new Uint8Array(image),{status:image?200:404,headers:{
    'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
    ...(image?{'Content-Type':'image/jpeg'}:{})}})
}
