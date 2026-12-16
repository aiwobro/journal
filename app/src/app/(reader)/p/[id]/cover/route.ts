import { coverImage } from '../../../../../publishedImage'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{id: string}> }) {
  const small = new URL(request.url).searchParams.get('thumb') === '1'
  return coverImage((await params).id, small)
}
