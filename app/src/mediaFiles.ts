import { constants } from 'node:fs'
import { mkdir, open, realpath } from 'node:fs/promises'
import path from 'node:path'

export const mediaPolicy = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
}
export const mediaError = (status = 404) => new Response(null, { status, headers: mediaPolicy })

// Paths are built by the server. Reject redirected parent directories as well
// as symlinks at the leaf. Only the service account may write this tree.
export async function checkedDirectory(dir: string) {
  if (await realpath(dir) !== path.resolve(dir)) throw new Error('媒体目录不可用')
  return dir
}

export async function prepareDirectory(root: string, ...parts: string[]) {
  let dir = await checkedDirectory(root)
  for (const part of parts) {
    dir = path.join(dir, part)
    await mkdir(dir, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    })
    await checkedDirectory(dir)
  }
  return dir
}

export async function openMedia(file: string) {
  await checkedDirectory(path.dirname(file))
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1 || !Number.isSafeInteger(info.size) || info.size <= 0) {
      throw new Error('媒体不可用')
    }
    return { handle, size: info.size }
  } catch (error) {
    await handle.close()
    throw error
  }
}

// Bound concurrent in-memory reads across reader and admin bundles.
// This does not include stream chunks or the separately budgeted thumbnail LRU.
const runtime = globalThis as typeof globalThis & { __shanwaiReads?: { bytes: number } }
const pool = runtime.__shanwaiReads ??= { bytes: 0 }
export class MediaBusy extends Error {}

// Read from the checked descriptor, never reopen the path or grow until EOF.
export async function readMedia(file: string, limit: number) {
  const { handle, size } = await openMedia(file)
  let reserved = 0
  try {
    if (size > limit) throw new Error('媒体超出限制')
    if (pool.bytes + size > 32 * 1024 ** 2) throw new MediaBusy()
    reserved = size
    pool.bytes += reserved
    const buffer = Buffer.allocUnsafe(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await handle.read(buffer, offset, size - offset, offset)
      if (!bytesRead) throw new Error('媒体不完整')
      offset += bytesRead
    }
    return buffer
  } finally {
    pool.bytes -= reserved
    await handle.close()
  }
}
