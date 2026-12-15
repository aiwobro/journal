import {notFound} from 'next/navigation'
import {PasswordGate} from '../../../Gate'
import {TravelDetail} from '../../../Travel'
import {travelDetail} from '../../../../../publishedTravel'
import {travelKind} from '../../../../../travelRules'

export default async function Memory({params}:{params:Promise<{kind:string;id:string}>}){
  const {kind,id}=await params
  if(!travelKind(kind))notFound()
  const item=await travelDetail(kind,id)
  if(!item)notFound()
  if(item==='locked')return <PasswordGate travel={kind} id={id}/>
  return <TravelDetail item={item}/>
}
