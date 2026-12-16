import {Timeline} from '../Timeline'
import {chapter} from '../../../publishedMoment'
import {selection} from '../../../timeline'

export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const q=new URLSearchParams()
  for(const [k,v] of Object.entries(await searchParams))if(typeof v==='string')q.set(k,v)
  return <Timeline data={await chapter(selection(q))}/>
}
