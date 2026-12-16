import { cookies, headers } from 'next/headers'
import { granted, type Resource } from './readingAccess'
import { getPayload, type Where } from 'payload'
import config from '@payload-config'
import type { Post } from './payload-types'
import { inlineImageIDs, relationshipID } from './access'

// Raw CMS collections are never public. Keep these narrow reads server-only.
// Both guards matter: an autosaved draft can coexist with a published revision.
const published: Where = { _status: { equals: 'published' } }
const listed: Where = { and: [published, { visibility: { equals: 'public' } }] }
export async function publishedList(category: Post['category'] | undefined, page: number) {
  const cms = await getPayload({ config })
  const result = await cms.find({
    collection: 'posts', overrideAccess: true, draft: false, depth: 0,
    where: category ? { and: [listed, { category: { equals: category } }] } : listed,
    sort: ['-updatedAt', '-id'], limit: 9, page,
    select: { title: true, category: true, updatedAt: true, cover: true },
  })
  return {
    entries: result.docs.map(({ id, title, category, updatedAt, cover }) => ({
      title, category, date: updatedAt.slice(0, 10), url: '/p/' + id,
      image: relationshipID(cover) ? '/p/' + id + '/cover' : undefined,
      thumb: relationshipID(cover) ? '/p/' + id + '/cover?thumb=1' : undefined,
    })),
    pages: result.totalPages,
  }
}

async function staffIdentity(owner: Post['owner']) {
  const incoming = await headers()
  if (!incoming.has('authorization') && !incoming.get('cookie')?.includes('shanwai-token=')) return null
  const cms = await getPayload({ config })
  const { user } = await cms.auth({ headers: incoming })
  if (!user) return null
  if (user.id === relationshipID(owner)) return { kind:'author' as const, nickname:user.name }
  return user.role === 'admin' ? { kind:'admin' as const, nickname:user.name } : null
}

export async function isWriter(owner: Post['owner']) {
  return !!await staffIdentity(owner)
}

// Narrow server-only policy snapshot. Never return the raw result to the reader.
export async function publishedGate(raw: string) {
  const id = relationshipID(raw)
  if (!id || String(id) !== raw) return null
  const cms = await getPayload({ config })
  const { docs } = await cms.find({
    collection: 'posts', overrideAccess: true, draft: false, depth: 0, limit: 1, showHiddenFields: true,
    where: { and: [published, { id: { equals: id } }] },
    select: { visibility: true, commentsEnabled: true, likesEnabled: true, readingDigest: true, updatedAt: true, createdAt: true, owner: true },
  })
  return docs[0] ?? null
}

export const cookieName = (id: number, resource:Resource = 'post') =>
  'sw-' + (resource==='post'?'read':resource) + '-' + id

type Policy = Pick<Post, 'id' | 'visibility' | 'createdAt' | 'updatedAt' | 'owner' | 'commentsEnabled'> & { resource?: Resource }

export async function authorize(post: Policy, secret: string) {
  const staff = post.visibility !== 'public' || post.commentsEnabled ? await staffIdentity(post.owner) : null
  if (post.visibility === 'public' || staff ||
      granted(post, (await cookies()).get(cookieName(post.id, post.resource))?.value, secret)) return { staff }
  return post.visibility === 'password' ? 'locked' : null
}

export const discussionPost = (raw: string) => interactionPost(raw, 'commentsEnabled')
export const likePost = (raw: string) => interactionPost(raw, 'likesEnabled')

async function interactionPost(raw: string, feature: 'commentsEnabled' | 'likesEnabled') {
  const post = await publishedGate(raw)
  if (!post?.[feature]) return null
  const cms = await getPayload({ config })
  const access = await authorize(post, cms.secret)
  if (!access || access === 'locked') return null
  const { id, owner, visibility, updatedAt } = post
  return { id, owner, visibility, updatedAt, ...access }
}

// Cards need neither the Lexical body nor a second lookup after authorization.
export async function publishedCover(raw: string) {
  const id = relationshipID(raw)
  if (!id || String(id) !== raw) return null
  const cms = await getPayload({ config })
  const { docs } = await cms.find({
    collection: 'posts', overrideAccess: true, draft: false, depth: 0, limit: 1,
    where: { and: [published, { id: { equals: id } }] },
    select: { visibility: true, cover: true, owner: true, createdAt: true, updatedAt: true, commentsEnabled: true },
  })
  const post = docs[0]
  if (!post?.cover) return null
  const access = await authorize(post, cms.secret)
  return access && access !== 'locked' ? post : null
}

// Decide against the very same published snapshot that supplies the content.
export async function publishedPost(raw: string) {
  const id = relationshipID(raw)
  if (!id || String(id) !== raw) return null
  const cms = await getPayload({ config })
  const { docs } = await cms.find({
    collection: 'posts', overrideAccess: true, draft: false, depth: 0, limit: 1,
    where: { and: [published, { id: { equals: id } }] },
    select: { title: true, category: true, commentsEnabled: true, likesEnabled: true, visibility: true, cover: true, owner: true,
      body: true, soundtrack:true, createdAt: true, updatedAt: true },
  })
  const post = docs[0]
  if (!post) return null
  const access = await authorize(post, cms.secret)
  if (!access || access === 'locked') return access
  return { ...post, ...access }
}

export async function publishedStory(raw: string) {
  const article = await publishedPost(raw)
  if (!article || article === 'locked') return article
  const cms = await getPayload({ config })
  const author = relationshipID(article.owner)
  if (!author) return null
  const ids = inlineImageIDs(article.body)
  if (!ids) return null
  const [profile, images] = await Promise.all([
    cms.find({
      collection: 'users', overrideAccess: true, depth: 0, limit: 1,
      where: { id: { equals: author } }, select: { name: true },
    }),
    ids.size ? cms.find({
      collection: 'media', overrideAccess: true, depth: 0, limit: ids.size,
      where: { and: [{ id: { in: [...ids] } }, { owner: { equals: author } }] },
      select: { alt: true, width: true, height: true },
    }) : null,
  ])
  const pictures = new Map(images?.docs.map(item => [item.id, item]))
  return { ...article, byline: profile.docs[0]?.name ?? '', pictures }
}
