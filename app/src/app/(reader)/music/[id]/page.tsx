import { notFound } from 'next/navigation'
import { musicDetail } from '../../../../publishedMusic'
import { MusicPage } from '../../Music'
import { PasswordGate } from '../../Gate'

export default async function Track({params}:{params:Promise<{id:string}>}) {
  const {id}=await params
  const track=await musicDetail(id)
  if(!track) notFound()
  if(track==='locked') return <PasswordGate music id={id}/>
  return <MusicPage entries={[track]} detail/>
}
