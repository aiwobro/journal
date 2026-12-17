import sharp from 'sharp'

// Private process memory only. Call *after* authorizing the edition and media ownership.
function createPool() {
  return { cache: new Map<string, Buffer>(), pending: new Map<string, Promise<Buffer>>(),
    size: 0, tail: Promise.resolve() }
}
const runtime = globalThis as typeof globalThis & { __shanwaiThumbs?: ReturnType<typeof createPool> }
const pool = runtime.__shanwaiThumbs ??= createPool()
const { cache, pending } = pool
export function thumbnail(file: string, revision: string, load: () => Promise<Buffer>) {
  const key = JSON.stringify([file, revision])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return Promise.resolve(hit)
  }
  const running = pending.get(key)
  if (running) return running
  if (pending.size >= 24) return null
  const job = pool.tail.then(async () => {
    const bytes = await sharp(await load(), {limitInputPixels: 2048 ** 2}).timeout({ seconds: 8 })
      .resize(720,720,{fit:'inside',withoutEnlargement:true}).webp({quality:78}).toBuffer()
    cache.set(key, bytes)
    pool.size += bytes.length
    for (const [old, buffer] of cache) {
      if (pool.size <= 12 * 1024 ** 2 && cache.size <= 256) break
      pool.size -= buffer.length
      cache.delete(old)
    }
    return bytes
  }).finally(() => pending.delete(key))
  pending.set(key, job)
  pool.tail = job.then(()=>{},()=>{})
  return job
}
