import { statfs } from 'node:fs/promises'

// Single local volume. Media writes must leave room for SQLite/WAL and recovery.
const MiB = 1024n ** 2n
const reserve = 3072n * MiB
const overhead = { photo: 64n * MiB, audio: 128n * MiB }

export async function uploadSpace(dir: string, kind: keyof typeof overhead) {
  try {
    const { bavail, bsize } = await statfs(dir, { bigint: true })
    return bavail * bsize > reserve + overhead[kind]
  } catch {
    return false
  }
}
