// Loaded only by the isolated storage test's child process. Do not fill the real disk.
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import path from 'node:path'

const root = process.env.SITE_DATA_DIR
if (!root || path.dirname(root) !== path.resolve('.runs') || !/^session-\w+$/.test(path.basename(root))) {
  throw Error('Expected an isolated test session')
}
const real = fs.statfs
fs.statfs = async (dir,options) => {
  const state = await real(dir,options)
  if (dir===root && options?.bigint) state.bavail = 0n
  return state
}
syncBuiltinESMExports()
