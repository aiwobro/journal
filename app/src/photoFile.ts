import path from 'node:path'
import { MediaBusy, mediaError, mediaPolicy, readMedia } from './mediaFiles.ts'
import { thumbnail } from './thumbnail.ts'

type Photo = { filename?: string | null; mimeType?: string | null; updatedAt: string }

// Only static, stripped WebP derivatives produced by our encoder. Reject
// metadata chunks, animation, trailing payloads and non-WebP substitutions.
export function cleanWebP(bytes: Buffer) {
  if (bytes.length < 20 || bytes.toString('latin1', 0, 4) !== 'RIFF' ||
      bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString('latin1', 8, 12) !== 'WEBP') return false
  let offset = 12
  for (let i = 0; i < 3 && offset + 8 <= bytes.length; i++) {
    const type = bytes.toString('latin1', offset, offset + 4)
    const length = bytes.readUInt32LE(offset + 4)
    offset += 8 + length + (length % 2)
    if (type === 'VP8 ' || type === 'VP8L') return length > 0 && offset === bytes.length
    if (type !== 'VP8X' && type !== 'ALPH') return false
  }
  return false
}

// Called only after checking either a published reference + owner or CMS access.
export async function photoFile(root: string, photo: Photo, small = false) {
  const name = photo.filename
  if (!name || photo.mimeType !== 'image/webp' || !name.endsWith('.webp') ||
      name !== path.basename(name) || name.includes('\\')) return mediaError()
  const file = path.join(root, 'media', name)
  const load = async () => {
    const bytes = await readMedia(file, 16 * 1024 ** 2)
    if (!cleanWebP(bytes)) throw new Error('图片不可用')
    return bytes
  }
  const job = small ? thumbnail(file, photo.updatedAt, load) : load()
  if (!job) return new Response(null, {status:503,headers:{...mediaPolicy,'Retry-After':'3'}})
  try {
    const bytes = await job
    return new Response(bytes as Buffer<ArrayBuffer>, { headers: { ...mediaPolicy, 'Content-Type': 'image/webp' } })
  } catch (error) {
    return mediaError(error instanceof MediaBusy ? 503 : 404)
  }
}
