import {chapter} from '../../../../publishedMoment'
import {selection} from '../../../../timeline'

export async function GET(req:Request){
  return Response.json(await chapter(selection(new URL(req.url).searchParams)),{headers:{'Cache-Control':'private, no-store'}})
}
