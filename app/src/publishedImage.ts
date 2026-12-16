import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { getPayload } from 'payload'
import config, { dataDir } from '@payload-config'
import { thumbnail } from './thumbnail'
import { publishedCover, publishedPost } from './published'
import { inlineImageIDs, relationshipID } from './access'

export const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })

export async function coverImage(postId: string, small: boolean) {
  const post = await publishedCover(postId)
  const id = relationshipID(post?.cover)
  const owner = relationshipID(post?.owner)
  return id && owner ? mediaImage(owner, id, small) : missing()
}

export async function publishedImage(postId: string, inlineId: string) {
  const post = await publishedPost(postId)
  if (!post || post === 'locked') return missing()
  const id = relationshipID(inlineId)
  const owner = relationshipID(post.owner)
  if (!id || !owner || !inlineImageIDs(post.body)?.has(id)) return missing()
  return mediaImage(owner, id)
}

export async function mediaImage(owner: number, id: number, small = false) {
  const cms = await getPayload({ config })
  const { docs } = await cms.find({
    collection: 'media', overrideAccess: true, depth: 0, limit: 1,
    where: { and: [{ id: { equals: id } }, { owner: { equals: owner } }] },
  })
  const media = docs[0]
  if (!media?.filename || media.mimeType !== 'image/webp' ||
      path.basename(media.filename) !== media.filename) return missing()

  const file = path.join(dataDir, 'media', media.filename)
  const job = small ? thumbnail(file, media.updatedAt) : readFile(file)
  if (!job) return new Response(null, {status:503,headers:{'Cache-Control':'no-store','Retry-After':'3'}})
  const bytes = await job.catch(()=>null)
  if (!bytes) return missing()
  return new Response(new Uint8Array(bytes), { headers: {
    'Content-Type': 'image/webp', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'private, no-store',
  } })
}
