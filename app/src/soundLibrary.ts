import path from 'node:path'
import { readdir } from 'node:fs/promises'
import { checkedDirectory, readMedia } from './mediaFiles.ts'

export type Sound = { key:string; label:string; seconds:number; format:'mp3'|'m4a'; size:number }
export const soundDir = (owner:number) => path.resolve(process.env.SITE_DATA_DIR || 'data', 'audio', String(owner))
export const validKey = (key:unknown):key is string => typeof key==='string' && /^[a-f0-9]{32}$/.test(key)

export async function sound(owner:number, key:unknown):Promise<Sound|null> {
  if (!validKey(key) || !Number.isSafeInteger(owner) || owner<=0) return null
  try {
    const data = JSON.parse((await readMedia(path.join(soundDir(owner),key+'.json'), 8192)).toString('utf8'))
    return data.key===key && Number.isSafeInteger(data.size) && data.size>0 && ['mp3','m4a'].includes(data.format) && data.seconds>0 && data.seconds<=1800 ? data : null
  } catch { return null }
}

export function playback(owner:number, clip:Sound) {
  return {file:path.join(soundDir(owner),clip.key+'.audio'),expectedSize:clip.size,type:clip.format==='mp3'?'audio/mpeg' as const:'audio/mp4' as const}
}

export async function library(owner:number,page:number) {
  const names = await checkedDirectory(soundDir(owner)).then(dir=>readdir(dir)).catch(()=>[])
  const entries = names.filter(n=>/^[a-f0-9]{32}\.json$/.test(n)).sort()
  const keys = entries.slice((page-1)*10,page*10)
  const docs = await Promise.all(keys.map(n=>sound(owner,n.slice(0,32))))
  return {docs:docs.filter(Boolean),hasNextPage:page*10<entries.length}
}
