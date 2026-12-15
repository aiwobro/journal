export const conflictMessage = '另一处已保存新版。当前修改没有覆盖它，请另存草稿或对照新版。'

// One Node process serves the local SQLite file. Serialize post mutations through
// the complete Payload version write, not just the read/check in beforeChange.
let tail: Promise<void> = Promise.resolve()
export function serializePostWrite<T>(write: () => Promise<T>): Promise<T> {
  const result = tail.then(write)
  tail = result.then(() => {}, () => {})
  return result
}

export function checkRevision(base: unknown, latest: unknown) {
  if (typeof base !== 'string' || !base) return 428
  if (base !== latest) return 409
  // Don't allow two revisions with the same millisecond timestamp.
  if (!(Date.parse(base) < Date.now())) return 409
  return 200
}

export function batchError(files: {type: string; size: number}[]) {
  if (files.length > 8) return '一次最多选 8 张照片。'
  if (files.some(f => !['image/jpeg','image/png','image/webp'].includes(f.type)))
    return '请选 JPEG、PNG 或 WebP 照片。'
  if (files.some(f => !f.size || f.size > 12 * 1024 * 1024))
    return '单张照片须大于 0 且不超过 12 MiB。'
  return ''
}
