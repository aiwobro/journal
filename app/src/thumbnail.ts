import sharp from 'sharp'

// Private process memory only. Call *after* authorizing the edition and media ownership.
const cache = new Map<string, Buffer>()
const pending = new Map<string, Promise<Buffer>>()
let size = 0
let tail = Promise.resolve()
export function thumbnail(file: string, revision: string) {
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
  const job = tail.then(async () => {
    const bytes = await sharp(file, {limitInputPixels: 2048 ** 2})
      .resize(720,720,{fit:'inside',withoutEnlargement:true}).webp({quality:78}).toBuffer()
    cache.set(key, bytes)
    size += bytes.length
    for (const [old, buffer] of cache) {
      if (size <= 12 * 1024 ** 2 && cache.size <= 256) break
      size -= buffer.length
      cache.delete(old)
    }
    return bytes
  }).finally(() => pending.delete(key))
  pending.set(key, job)
  tail = job.then(()=>{},()=>{})
  return job
}
