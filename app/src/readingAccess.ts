import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

export type Audience = 'public' | 'link' | 'password' | 'private'
export type Resource = 'album' | 'music' | 'post' | 'video'
type Edition = { resource?: Resource; id: number; updatedAt: string; createdAt: string; visibility: Audience }
export const lifetime = 12 * 3600
const digestPattern = /^[\da-f]{32}:[\da-f]{64}$/
export function validDigest(value: unknown): value is string {
  return typeof value === 'string' && digestPattern.test(value)
}
export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && [...value.trim()].length >= 10
}

// One memory-hard job per process, no unbounded queue. Separate from Payload logins.
let busy = false
async function derive(password: string, salt: string) {
  if (busy) return null
  busy = true
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 ** 2 },
        (err, key) => err ? reject(err) : resolve(key))
    })
  } finally { busy = false }
}

export async function newDigest(password: string) {
  if (!validPassword(password)) throw Error('阅读密码长度不符合要求')
  const salt = randomBytes(16).toString('hex')
  const key = await derive(password, salt)
  return key && salt + ':' + key.toString('hex')
}

export async function matches(password: unknown, digest: unknown) {
  if (!validDigest(digest) || !validPassword(password)) return false
  const [salt, expected] = digest.split(':')
  const key = await derive(password, salt)
  return key && timingSafeEqual(key, Buffer.from(expected, 'hex'))
}

// Sliding window, bounded by the global cap. Never record IPs or submitted values.
export function attemptBudget() {
  let recent: { id: number | string; at: number }[] = []
  return (id: number | string, at = Date.now()) => {
    recent = recent.filter(item => at - item.at < 60000)
    if (recent.length >= 30 || recent.filter(item => item.id === id).length >= 8) return false
    recent.push({ id, at })
    return true
  }
}

function sign(post: Edition, purpose: string, secret: string) {
  return createHmac('sha256', secret)
    .update(JSON.stringify([post.resource === 'video' ? 'shanwai:video:1' : post.resource === 'music' ? 'shanwai:music:1' : post.resource === 'album' ? 'shanwai:album:1' : 'shanwai:read:1', purpose, post.id, post.createdAt, post.updatedAt, post.visibility]))
    .digest('base64url')
}

function same(value: unknown, expected: string) {
  return typeof value === 'string' && /^[\w-]{43}$/.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
}

export function invitation(post: Edition, secret: string) {
  return sign(post, 'share', secret)
}

export function acceptsInvite(post: Edition, value: unknown, secret: string) {
  return post.visibility === 'link' && same(value, invitation(post, secret))
}

export function issue(post: Edition, secret: string, now = Date.now()) {
  const until = now + lifetime * 1000
  return until + '.' + sign(post, 'visit:' + until, secret)
}

export function granted(post: Edition, cookie: string | undefined, secret: string, now = Date.now()) {
  if ((post.visibility !== 'link' && post.visibility !== 'password') || !cookie || cookie.length !== 57) return false
  const [until, signature] = cookie.split('.')
  return /^\d{13}$/.test(until) && Number(until) > now && same(signature, sign(post, 'visit:' + until, secret))
}
