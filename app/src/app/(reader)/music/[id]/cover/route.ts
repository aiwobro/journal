import { musicCover } from '../../../../../publishedMusic'

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
  return musicCover((await params).id,new URL(request.url).searchParams.get('v'))
}
