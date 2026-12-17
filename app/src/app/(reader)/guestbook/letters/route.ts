import { createHmac } from 'node:crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { relationshipID } from '../../../../access'
import { limits } from '../../../../routeLimits'
import { commentError } from '../../../../commentRules'
import { insertLetter, letterWriter, readLetters } from '../../../../guestbook'

function reply(status:number,data:object = {}) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization'}})
}

export async function GET(request:Request) {
  const query = new URL(request.url).searchParams
  if ([...query.keys()].some(key=>!['parent','before'].includes(key) || query.getAll(key).length !== 1)) return reply(400)
  const parent = relationshipID(query.get('parent'))
  const before = relationshipID(query.get('before'))
  if ((query.has('parent') && !parent) || (query.has('before') && !before)) return reply(400)
  const data = await readLetters(parent ?? undefined,before ?? undefined)
  if (parent && !data.items.length) return reply(404)
  return reply(200,data)
}

const budgetState = limits.letters
export async function POST(request:Request) {
  const host = request.headers.get('host')
  const site = request.headers.get('sec-fetch-site')
  if (!host || request.headers.get('origin') !== new URL(request.url).protocol+'//'+host ||
      (site && site !== 'same-origin')) return reply(403)
  if (request.headers.get('content-type') !== 'application/json') return reply(415)
  const size = Number(request.headers.get('content-length'))
  if (!size || size > 8192) return reply(413)
  if (budgetState.pending >= 4) return reply(429)
  budgetState.pending++
  try {
    const data = await request.json().catch(()=>null)
    if (!data || typeof data.message !== 'string' || data.website ||
        Object.keys(data).some(key=>!['nickname','message','parent','writer','website'].includes(key))) return reply(400)
    const parent = relationshipID(data.parent)
    if (data.parent !== undefined && (!parent || typeof data.parent !== 'number')) return reply(400)
    const staff = await letterWriter()
    if (staff) {
      if (!parent || data.writer !== staff.id || data.nickname !== undefined) return reply(409)
    } else {
      if (parent || data.writer !== undefined) return reply(403)
      if (typeof data.nickname !== 'string') return reply(400)
    }
    const nickname = staff?.nickname ?? data.nickname.trim()
    const message = data.message.replace(/\r\n?/g,'\n').trim()
    const error = commentError(nickname,message,!staff,parent?'回复':'留言')
    if (error) return reply(400,{error})
    const {secret} = await getPayload({config})
    const digest = createHmac('sha256',secret)
      .update(JSON.stringify(['guestbook',parent,staff?.id,message.normalize('NFKC').replace(/\s+/gu,'')])).digest('hex')
    const budget = (staff ? budgetState.writers : budgetState.visitors)(parent ?? 0,digest)
    if (budget === 'duplicate') return reply(409,{error:'相同内容刚刚提交过，请勿重复发送。'})
    if (budget !== 'ok') return reply(429)
    const saved = await insertLetter(nickname,message,staff?.kind ?? 'visitor',parent ?? undefined)
    if (!saved) return reply(parent ? 404 : 429)
    return reply(201,staff ? {status:'approved',reply:saved} : {status:'pending'})
  } finally { budgetState.pending-- }
}
