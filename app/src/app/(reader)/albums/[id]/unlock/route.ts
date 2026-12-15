import { unlock } from '../../../../../unlock'

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return unlock(request, (await context.params).id, 'album')
}
