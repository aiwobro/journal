import { getPayload } from 'payload'
import config, { dataDir } from '@payload-config'
import { photoFile } from './photoFile'
import { mediaError } from './mediaFiles'
import { publishedCover, publishedPost } from './published'
import { inlineImageIDs, relationshipID } from './access'

export const missing = () => mediaError()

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
  return media ? photoFile(dataDir, media, small) : missing()
}
