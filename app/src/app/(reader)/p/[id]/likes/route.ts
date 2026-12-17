import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import config from '@payload-config'
import { relationshipID } from '../../../../../access'
import { scopeOf } from '../../../../../discussion'
import { likePost } from '../../../../../published'
import { issueLike, likeIdentity, likeLifetime, type LikeScope } from '../../../../../likeRules'
import { limits } from '../../../../../routeLimits'
import { serializePostWrite } from '../../../../../writeQueue'

type Params = { params:Promise<{id:string}> }
type Action = 'prepare' | 'like' | 'unlike'
const budgetState = limits.likes
function reply(status:number, data:object = {}) {
  return NextResponse.json(data, {status, headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
}

async function run(request:Request, raw:string, version:string, action?:Action) {
  const post = await likePost(raw)
  const owner = relationshipID(post?.owner)
  if (!post || !owner) return reply(404)
  if (version !== post.updatedAt) return reply(409)
  const {db,secret} = await getPayload({config})
  const scope:LikeScope = [post.id, owner, scopeOf(post)]
  const now = Math.floor(Date.now()/1000)
  const name = 'sw-like-' + post.visibility
  const who = likeIdentity(secret, scope, (await cookies()).get(name)?.value, now)
  if (action && !budgetState.take(post.id, who?.digest)) return reply(429)
  const options = {
    httpOnly:true, sameSite:'strict' as const, path:'/p/'+raw+'/likes',
    secure:new URL(request.url).protocol === 'https:' ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(request.headers.get('host') ?? ''),
  }
  // No writes or identifiers on passive reads. Verify the browser accepted
  // the first-party cookie in a second request before creating any record.
  if (action === 'prepare') {
    const res = reply(200)
    if (!who) res.cookies.set(name, issueLike(secret,scope,now), {...options,maxAge:likeLifetime})
    return res
  }
  if (action === 'like' && !who) return reply(428)

  // Recheck the publication inside the SQLite snapshot, including across
  // processes. A republish between auth and this transaction can't mutate it.
  const gate = `EXISTS (SELECT 1 FROM posts WHERE id=? AND owner_id=? AND visibility=?
    AND updated_at=? AND _status='published' AND likes_enabled=1)`
  const check = [post.id,owner,post.visibility,version]
  const summary = {
    sql:`SELECT count(*) AS total, max(digest=?) AS mine, ${gate} AS current
      FROM post_likes WHERE post_id=? AND owner=? AND scope=? AND expires>?`,
    args:[who?.digest ?? '', ...check, ...scope, now],
  }
  const client = db.drizzle.$client
  let result
  if (action && who) {
    const change = action === 'like' ? {
      sql:`INSERT INTO post_likes(post_id,owner,scope,digest,expires)
        SELECT ?,?,?,?,? WHERE ${gate} ON CONFLICT(post_id,owner,scope,digest) DO NOTHING`,
      args:[...scope, who.digest, who.expires, ...check],
    } : {
      sql:`DELETE FROM post_likes WHERE post_id=? AND owner=? AND scope=? AND digest=? AND ${gate}`,
      args:[...scope, who.digest, ...check],
    }
    const cleanup = {
      sql:'DELETE FROM post_likes WHERE rowid IN (SELECT rowid FROM post_likes WHERE expires<=? ORDER BY expires LIMIT 32)',
      args:[now],
    }
    const batch = await client.batch([change,cleanup,summary], 'write')
    result = batch[2]
  } else result = await client.execute(summary)
  const row = result.rows[0]
  if (!row.current) return reply(404)
  const res = reply(200,{count:Number(row.total),liked:!!row.mine})
  if (action === 'unlike' && who) res.cookies.set(name,'',{...options,maxAge:0})
  return res
}

export async function GET(request:Request, {params}:Params) {
  const query = new URL(request.url).searchParams
  if (query.size !== 1 || !query.has('version')) return reply(400)
  return run(request, (await params).id, query.get('version')!)
}

export async function POST(request:Request, {params}:Params) {
  const host = request.headers.get('host')
  const site = request.headers.get('sec-fetch-site')
  if (!host || request.headers.get('origin') !== new URL(request.url).protocol + '//' + host ||
      (site && site !== 'same-origin')) return reply(403)
  if (request.headers.get('content-type') !== 'application/json') return reply(415)
  const size = Number(request.headers.get('content-length'))
  if (!size || size > 256) return reply(413)
  if (budgetState.pending >= 4) return reply(429)
  budgetState.pending++
  try {
    const data = await request.json().catch(()=>null)
    if (!data || Object.keys(data).length !== 2 || typeof data.version !== 'string' ||
        !['prepare','like','unlike'].includes(data.action)) return reply(400)
    const {id} = await params
    return await serializePostWrite(()=>run(request,id,data.version,data.action))
  } finally { budgetState.pending-- }
}
