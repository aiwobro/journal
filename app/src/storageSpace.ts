import { statfs } from 'node:fs/promises'

// Single local volume. Media writes must leave room for SQLite/WAL and recovery.
const MiB = 1024n ** 2n
const reserve = 3072n * MiB
const overhead = { photo: 64n * MiB, audio: 128n * MiB }

export function capacity(available: bigint) {
  // The video importer reserves its full 300 MiB input limit (prepare_video.py).
  return {
    available: Number(available), reserve: Number(reserve),
    photo: available > reserve + overhead.photo,
    audio: available > reserve + overhead.audio,
    video: available > reserve + 300n * MiB,
  }
}

export async function diskSpace(dir: string) {
  const { bavail, bsize } = await statfs(dir, { bigint: true })
  return capacity(bavail * bsize)
}

export async function uploadSpace(dir: string, kind: keyof typeof overhead) {
  try {
    return (await diskSpace(dir))[kind]
  } catch {
    return false
  }
}
