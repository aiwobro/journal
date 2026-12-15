import {notFound} from 'next/navigation'
import {Invite} from '../../../../Gate'
import {travelKind} from '../../../../../../travelRules'

export default async function Share({params}:{params:Promise<{kind:string;id:string}>}){
  const {kind,id}=await params
  if(!travelKind(kind)||! /^[1-9]\d{0,15}$/.test(id))notFound()
  return <Invite travel={kind} id={id}/>
}
