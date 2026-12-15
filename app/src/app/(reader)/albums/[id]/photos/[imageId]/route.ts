import { albumImage } from '../../../../../../publishedAlbum'

export async function GET(request:Request, context:{params:Promise<{id:string;imageId:string}>}) {
  const {id,imageId} = await context.params
  return albumImage(id,imageId,new URL(request.url).searchParams.get('thumb')==='1')
}
