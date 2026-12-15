import path from 'node:path'
import { readFile, readdir } from 'node:fs/promises'

export type Sound = { key:string; label:string; seconds:number; format:'mp3'|'m4a'; size:number }
export const soundDir = (owner:number) => path.resolve(process.env.SITE_DATA_DIR || 'data', 'audio', String(owner))
export const validKey = (key:unknown):key is string => typeof key==='string' && /^[a-f0-9]{32}$/.test(key)

export async function sound(owner:number, key:unknown):Promise<Sound|null> {
  if (!validKey(key) || !Number.isSafeInteger(owner) || owner<=0) return null
  try {
    const data = JSON.parse(await readFile(path.join(soundDir(owner),key+'.json'),'utf8'))
    return data.key===key && ['mp3','m4a'].includes(data.format) && data.seconds>0 && data.seconds<=1800 ? data : null
  } catch { return null }
}

export function playback(owner:number, clip:Sound) {
  return {file:path.join(soundDir(owner),clip.key+'.audio'),type:clip.format==='mp3'?'audio/mpeg' as const:'audio/mp4' as const}
}

export async function library(owner:number,page:number) {
  const names = await readdir(soundDir(owner)).catch((err:NodeJS.ErrnoException)=>{
    if(err.code==='ENOENT') return []
    throw err
  })
  const entries = names.filter(n=>/^[a-f0-9]{32}\.json$/.test(n)).sort()
  const keys = entries.slice((page-1)*10,page*10)
  const docs = await Promise.all(keys.map(n=>sound(owner,n.slice(0,32))))
  return {docs:docs.filter(Boolean),hasNextPage:page*10<entries.length}
}
