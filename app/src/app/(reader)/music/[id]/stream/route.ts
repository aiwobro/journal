import { musicSource } from '../../../../../publishedMusic'
import { audioResponse } from '../../../../../audioStream'

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const {id}=await params
  return audioResponse(request,()=>musicSource(id,new URL(request.url).searchParams.get('v')))
}
export const HEAD=GET
