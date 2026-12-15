import { unlock } from '../../../../../unlock'

export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
  return unlock(request,(await params).id,'music')
}
