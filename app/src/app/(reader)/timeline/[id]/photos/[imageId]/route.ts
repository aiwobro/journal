import {momentImage} from '../../../../../../publishedMoment'
export async function GET(req:Request,{params}:{params:Promise<{id:string;imageId:string}>}){
  const {id,imageId}=await params
  return momentImage(id,imageId,new URL(req.url).searchParams.get('thumb')==='1')
}
