import { publishedImage } from '../../../../../publishedImage'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{id: string}> }) {
  return publishedImage((await params).id)
}
