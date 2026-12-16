import {notFound} from 'next/navigation'
import {momentDetail} from '../../../../publishedMoment'
import {MomentPage} from '../../Timeline'
import {PasswordGate} from '../../Gate'
export default async function Page({params}:{params:Promise<{id:string}>}){
  const {id}=await params
  const item=await momentDetail(id)
  if(!item)notFound()
  if(item==='locked')return <PasswordGate id={id} travel="moment"/>
  return <MomentPage item={item}/>
}
