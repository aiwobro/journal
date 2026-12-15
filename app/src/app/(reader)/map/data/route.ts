import {atlas} from '../../../../publishedTravel'

export async function GET(){
  return Response.json(await atlas(),{headers:{'Cache-Control':'private, no-store'}})
}
