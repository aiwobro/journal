import {videoCover} from '../../../../../publishedVideo'

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
  return videoCover((await params).id,new URL(request.url).searchParams)
}
export const HEAD=GET
