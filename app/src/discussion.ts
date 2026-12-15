import config from '@payload-config'
import { getPayload, type Where } from 'payload'
import type { Comment, Post } from './payload-types'
import type { Discussion, Remark, Thread } from './commentRules'
import { relationshipID } from './access'

type Article = Pick<Post, 'id' | 'owner' | 'visibility' | 'updatedAt'>

// A public edition never inherits comments written under a narrower audience.
// Link and password editions start fresh with each rotation of reader grants.
export function scopeOf(post: Article) {
  return ['link','password'].includes(post.visibility) ? post.visibility + ':' + post.updatedAt : post.visibility
}
function visible(post: Article): Where {
  return { and: [
    { post:{equals:post.id} }, { owner:{equals:relationshipID(post.owner)} },
    { scope:{equals:scopeOf(post)} }, { status:{equals:'approved'} },
  ] }
}
const fields = { nickname:true, kind:true, message:true, createdAt:true } as const
function clean({id,nickname,kind,message,createdAt}: Pick<Comment,'id'|'nickname'|'kind'|'message'|'createdAt'>): Remark {
  return { id,nickname,kind,message,date:createdAt.slice(0,10) }
}
export async function visibleRoot(post: Article, id: number) {
  const cms = await getPayload({config})
  const found = await cms.count({ collection:'comments', overrideAccess:true,
    where:{and:[visible(post),{id:{equals:id}},{parent:{exists:false}}]} })
  return found.totalDocs === 1
}

// Clients may fetch further replies only after rechecking the parent.
export async function replies(post: Article, parent: number, after = 0) {
  const cms = await getPayload({config})
  const result = await cms.find({
    collection:'comments', overrideAccess:true, depth:0, select:fields, pagination:false, limit:5, sort:'id',
    where:{and:[visible(post),{parent:{equals:parent}},{id:{greater_than:after}}]},
  })
  return { replies:result.docs.slice(0,4).map(clean), more:result.docs.length > 4 }
}

export async function discussion(post: Article, before?: number, focus?: number): Promise<Discussion> {
  const cms = await getPayload({config})
  const conditions: Where[] = [visible(post),{parent:{exists:false}}]
  if (focus) conditions.push({id:{equals:focus}})
  if (before) conditions.push({id:{less_than:before}})
  const result = await cms.find({
    collection:'comments', overrideAccess:true, depth:0, select:fields, pagination:false, limit:9, sort:'-id',
    where:{and:conditions},
  })
  const roots = result.docs.slice(0,8)
  if (!roots.length) return {items:[],more:false}
  // One bounded batch on normal pages. A very active thread must not starve later ones.
  const batch = await cms.find({
    collection:'comments', overrideAccess:true, depth:0, select:{...fields,parent:true},
    pagination:false, limit:33, sort:'id',
    where:{and:[visible(post),{parent:{in:roots.map(root=>root.id)}}]},
  })
  const items: Thread[] = []
  for (const root of roots) {
    const rows = batch.docs.filter(row=>row.parent === root.id)
    const children = batch.docs.length === 33 && rows.length <= 4 ? await replies(post,root.id) :
      {replies:rows.slice(0,4).map(clean),more:rows.length > 4}
    items.push({...clean(root), ...children})
  }
  return {items,more:result.docs.length > 8}
}
