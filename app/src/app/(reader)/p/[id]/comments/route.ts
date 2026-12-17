import { createHmac } from 'node:crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { discussionPost } from '../../../../../published'
import { relationshipID } from '../../../../../access'
import { discussion, replies, scopeOf, visibleRoot } from '../../../../../discussion'
import { commentError } from '../../../../../commentRules'
import { limits } from '../../../../../routeLimits'
import { serializeReaderComment } from '../../../../../writeQueue'

type Params = { params:Promise<{id:string}> }
function reply(status:number, data:object = {}) {
  return Response.json(data, {status, headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
}

export async function GET(request:Request, {params}:Params) {
  const post = await discussionPost((await params).id)
  if (!post) return reply(404)
  const query = new URL(request.url).searchParams
  if (query.get('version') !== post.updatedAt) return reply(409)
  const cursor = relationshipID(query.get('cursor'))
  if (query.has('cursor') && !cursor) return reply(400)
  if (query.has('parent')) {
    const parent = relationshipID(query.get('parent'))
    if (!parent) return reply(404)
    const thread = await replies(post,parent,cursor ?? 0)
    return thread ? reply(200,thread) : reply(404)
  }
  return reply(200,await discussion(post,cursor ?? undefined))
}

const budgetState = limits.comments
export async function POST(request:Request, {params}:Params) {
  const host = request.headers.get('host')
  const site = request.headers.get('sec-fetch-site')
  if (!host || request.headers.get('origin') !== new URL(request.url).protocol + '//' + host ||
      (site && site !== 'same-origin')) return reply(403)
  if (request.headers.get('content-type') !== 'application/json') return reply(415)
  const size = Number(request.headers.get('content-length'))
  if (!size || size > 8192) return reply(413)
  const data = await request.json().catch(()=>null)
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).some(key=>!['version','parent','nickname','message','identity','website'].includes(key)) ||
      typeof data.message !== 'string' || typeof data.nickname !== 'string' || data.website ||
      (data.parent != null && (typeof data.parent !== 'number' || !relationshipID(data.parent)))) return reply(400)
  const {id} = await params
  if (budgetState.pending >= 4) return reply(429)
  budgetState.pending++
  try {
    return await serializeReaderComment(async () => {
      const post = await discussionPost(id)
      const owner = relationshipID(post?.owner)
      if (!post || !owner) return reply(404)
      const kind = post.staff?.kind ?? 'visitor'
      if (data.version !== post.updatedAt || data.identity !== kind) return reply(409)
      const nickname = post.staff?.nickname ?? data.nickname.trim()
      const message = data.message.replace(/\r\n?/g,'\n').trim()
      const error = commentError(nickname,message,!post.staff)
      if (error) return reply(400,{error})
      const parent = data.parent ?? null
      if (parent && !await visibleRoot(post,parent)) return reply(404)
      const cms = await getPayload({config})
      if (!post.staff) {
        const digest = createHmac('sha256',cms.secret)
          .update(JSON.stringify([post.id,owner,scopeOf(post),parent,message.normalize('NFKC').replace(/\s+/gu,'')])).digest('hex')
        const budget = budgetState.take(post.id,digest)
        if (budget === 'duplicate') return reply(409,{error:'相同内容刚刚提交过，请勿重复发送。'})
        if (budget !== 'ok') return reply(429)
        const waiting = await cms.count({ collection:'comments',overrideAccess:true,
          where:{and:[{post:{equals:post.id}},{status:{equals:'pending'}}]} })
        if (waiting.totalDocs >= 200) return reply(429)
      }
      const status = post.staff ? 'approved' : 'pending'
      await cms.create({collection:'comments',overrideAccess:true,depth:0,
        data:{post:post.id,owner,scope:scopeOf(post),parent,kind,nickname,message,status}})
      return reply(201,{status})
    })
  } finally { budgetState.pending-- }
}
