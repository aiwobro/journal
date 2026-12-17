import { createHmac, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A data directory keeps its signing generation across restarts. The recovery
// snapshot deliberately excludes it: even a byte-identical restored SQLite file
// must not resurrect a JWT session, a reader grant or a share link.
export function siteSecret(master: string, directory: string) {
  const file = join(directory, '.auth-epoch')
  try {
    writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd)
    if (!st.isFile() || st.nlink !== 1 || st.size !== 64 || (st.mode & 0o077) || st.uid !== process.geteuid?.()) {
      throw Error('授权代次文件不安全，拒绝启动')
    }
    const epoch = readFileSync(fd, 'utf8')
    if (!/^[a-f0-9]{64}$/.test(epoch)) throw Error('授权代次文件损坏，拒绝启动')
    return createHmac('sha256', master).update('shanwai:site:1:' + epoch).digest('hex')
  } finally { closeSync(fd) }
}
