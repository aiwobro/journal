import { videoSource } from '../../../../../publishedVideo'
import { videoResponse } from '../../../../../audioStream'

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  const {id}=await params
  return videoResponse(request,()=>videoSource(id,new URL(request.url).searchParams.get('v')))
}
export const HEAD=GET
