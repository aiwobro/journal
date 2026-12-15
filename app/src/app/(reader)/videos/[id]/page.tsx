import {notFound} from 'next/navigation'
import {videoDetail} from '../../../../publishedVideo'
import {VideoDetail} from '../../Videos'
import {PasswordGate} from '../../Gate'

export default async function Film({params}:{params:Promise<{id:string}>}){
  const {id}=await params
  const film=await videoDetail(id)
  if(!film)notFound()
  if(film==='locked')return <PasswordGate video id={id}/>
  return <VideoDetail film={film}/>
}
