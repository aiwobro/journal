import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import config from '@payload-config'
import { cookieName, isWriter, publishedGate } from './published'
import { acceptsInvite, invitation, issue, lifetime, matches } from './readingAccess'

import { momentGate } from './publishedMoment'
import { travelGate } from './publishedTravel'
import { travelKind } from './travelRules'
import { videoGate } from './publishedVideo'
import { musicGate } from './publishedMusic'
import { albumGate } from './publishedAlbum'

import { limits } from './routeLimits'
function reply(status: number, data = {}) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function unlock(request: Request, id: string, resource: import("./readingAccess").Resource = "post") {
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  // NextURL normalizes loopback IPs to localhost. Compare the actual HTTP authority.
  const url = new URL(request.url)
  const host = request.headers.get('host')
  if (!host || (site && site !== 'same-origin') ||
      (origin && origin !== url.protocol + '//' + host)) return reply(403)
  if (request.headers.get('content-type') !== 'application/json') return reply(415)
  const length = Number(request.headers.get('content-length'))
  if (!length || length > 2048) return reply(413)
  const input = await request.json().catch(() => null)
  if (!input || !['password','invite','share'].includes(input.action)) return reply(400)
  const post = resource==='moment'?await momentGate(id):travelKind(resource) ? await travelGate(resource,id) : resource==="video" ? await videoGate(id) : resource==="music" ? await musicGate(id) : resource==="album" ? await albumGate(id) : await publishedGate(id)
  if (!post) return reply(404)
  const { secret } = await getPayload({ config })
  if (input.action === 'share') {
    if (post.visibility !== 'link' || !await isWriter(post.owner)) return reply(404)
    return reply(200, { key: invitation(post, secret) })
  }
  if (input.action === 'password' && post.visibility === 'password') {
    if (!limits.passwords(resource+':'+post.id)) return reply(429)
    const ok = await matches(input.password, post.readingDigest)
    if (ok === null) return reply(429)
    if (!ok) return reply(403)
  } else if (input.action !== 'invite' || !acceptsInvite(post, input.key, secret)) return reply(404)
  const res = reply(200)
  res.cookies.set(cookieName(post.id, resource), issue(post, secret), {
    httpOnly: true, sameSite: 'strict', maxAge: lifetime, path: (resource==='moment'?'/timeline/':travelKind(resource) ? '/map/'+resource+'/' : resource==='video' ? '/videos/' : resource==='music' ? '/music/' : resource==='album' ? '/albums/' : '/p/') + id,
    secure: url.protocol === 'https:' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host),
  })
  return res
}
