import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const likeLifetime = 30 * 86400
export type LikeScope = [number, number, string]

function mac(secret:string, scope:LikeScope, purpose:string, value:string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['shanwai:like:1', ...scope, purpose, value])).digest('base64url')
}

export function issueLike(secret:string, scope:LikeScope, now:number) {
  const token = (now + likeLifetime) + '.' + randomBytes(24).toString('base64url')
  return token + '.' + mac(secret, scope, 'cookie', token)
}

export function likeIdentity(secret:string, scope:LikeScope, cookie:string | undefined, now:number) {
  if (!cookie || !/^\d{10}\.[\w-]{32}\.[\w-]{43}$/.test(cookie)) return null
  const [until, nonce, signature] = cookie.split('.')
  const expires = Number(until)
  if (expires <= now || expires > now + likeLifetime) return null
  const expected = mac(secret, scope, 'cookie', until + '.' + nonce)
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
  return { expires, digest:mac(secret, scope, 'row', cookie) }
}

// Fixed global cap bounds the list even if every request has a different ID.
export function likeBudget() {
  let recent: { post:number; key?:string; at:number }[] = []
  return (post:number, key?:string, at = Date.now()) => {
    recent = recent.filter(row => at - row.at < 60000)
    if (recent.length >= 180 || recent.filter(row=>row.post === post).length >= 60 ||
        (key && recent.filter(row=>row.key === key).length >= 12)) return false
    recent.push({post,key,at})
    return true
  }
}
