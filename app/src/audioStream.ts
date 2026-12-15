import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'

// Only a server-side resolver may supply a path, never a URL or a client filename.
// Re-resolve the current published edition, grant and media ownership on EVERY request.
type Source<T extends string> = () => Promise<{ file: string; type: T } | null>
type ResolveAudio = Source<'audio/mpeg' | 'audio/mp4' | 'application/zip'>
type ResolveVideo = Source<'video/mp4'>
type ResolveOriginal = Source<'application/octet-stream'>

const policy = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
}
const empty = (status: number) => new Response(null, { status, headers: policy })

// Single byte ranges only. A valid end beyond EOF is clipped, not rejected.
function interval(range: string, size: number) {
  if (range.length > 96) return null
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range)
  if (!match) return null
  const [, left, right] = match
  if (!left && !right) return null
  const a = Number(left), b = Number(right)
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null
  const start = left ? a : Math.max(0, size - b)
  const end = left && right ? Math.min(b, size - 1) : size - 1
  return start <= end ? { start, end } : null
}

const chunkSize = 64 * 1024
let active = 0

export function audioResponse(request: Request, resolve: ResolveAudio) {
  return streamResponse(request, resolve)
}

// Playback and private downloads share a bounded transport and slot pool.
export function videoResponse(request: Request, resolve: ResolveVideo) {
  return streamResponse(request, resolve)
}

export function originalResponse(request: Request, resolve: ResolveOriginal) {
  return streamResponse(request, resolve)
}

async function streamResponse(request: Request, resolve: ResolveAudio | ResolveVideo | ResolveOriginal): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return empty(405)
  const source = await resolve()
  if (!source) return empty(404)
  if (active >= 12) return empty(503)
  active++
  let file: FileHandle | undefined
  let handedOff = false
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let abort: (() => void) | undefined
  async function release() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    if (abort) request.signal.removeEventListener('abort', abort)
    try { await file?.close() } finally { active-- }
  }

  try {
    file = await open(source.file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    const info = await file.stat()
    const size = info.size
    if (!info.isFile() || !Number.isSafeInteger(size) || size <= 0) return empty(404)

    // Range is a GET modifier (RFC 9110). No validators are issued for private files.
    const range = request.method === 'GET' && !request.headers.has('if-range')
      ? request.headers.get('range') : null
    const part = range === null ? { start: 0, end: size - 1 } : interval(range, size)
    if (!part) return new Response(null, { status: 416, headers: {
      ...policy, 'Content-Range': 'bytes */' + size, 'Accept-Ranges': 'bytes',
    } })
    const { start, end } = part
    const headers = new Headers({
      ...policy, 'Content-Type': source.type, 'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    })
    if (source.type === 'application/octet-stream') headers.set('Content-Disposition','attachment; filename="original.mov"')
    if (source.type === 'application/zip') headers.set('Content-Disposition','attachment; filename="metadata.zip"')
    if (request.method === 'HEAD') {
      // Next 16 strips Content-Length from App Router responses. Preserve
      // the authorized length for clients doing a metadata-only check.
      headers.set(source.type === 'video/mp4' || source.type === 'application/octet-stream' ? 'X-Video-Bytes' : 'X-Audio-Bytes', String(size))
      return new Response(null, { headers })
    }
    if (range !== null) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)

    const handle = file
    let cursor = start
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        abort = () => {
          if (closed) return
          controller.error(new Error('播放已中断'))
          void release()
        }
        if (request.signal.aborted) return abort()
        request.signal.addEventListener('abort', abort, { once: true })
        timer = setTimeout(abort, 60000)
        timer.unref()
      },
      async pull(controller) {
        if (closed) return
        timer?.refresh()
        try {
          const bytes = new Uint8Array(Math.min(chunkSize, end - cursor + 1))
          const { bytesRead } = await handle.read(bytes, 0, bytes.length, cursor)
          if (closed) return
          if (!bytesRead) throw new Error('媒体不完整')
          cursor += bytesRead
          controller.enqueue(bytes.subarray(0, bytesRead))
          if (cursor > end) {
            controller.close()
            await release()
          }
        } catch {
          if (!closed) controller.error(new Error('播放已中断'))
          await release()
        }
      },
      cancel: release,
    })
    const response = new Response(body, { status: range === null ? 200 : 206, headers })
    handedOff = true
    return response
  } catch {
    return empty(404)
  } finally {
    if (!handedOff) await release()
  }
}
