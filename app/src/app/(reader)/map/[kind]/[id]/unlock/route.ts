import {unlock} from '../../../../../../unlock'
import {travelKind} from '../../../../../../travelRules'

export async function POST(req:Request,{params}:{params:Promise<{kind:string;id:string}>}){
  const {kind,id}=await params
  if(!travelKind(kind))return new Response(null,{status:404})
  return unlock(req,id,kind)
}
