import {unlock} from '../../../../../unlock'
export async function POST(req:Request,{params}:{params:Promise<{id:string}>}){
  return unlock(req,(await params).id,'moment')
}
