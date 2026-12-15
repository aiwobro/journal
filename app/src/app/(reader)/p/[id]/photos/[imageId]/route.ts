import { publishedImage } from '../../../../../../publishedImage'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{id: string; imageId: string}> }) {
  const { id, imageId } = await params
  return publishedImage(id, imageId)
}
