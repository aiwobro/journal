import { AsyncLocalStorage } from 'node:async_hooks'

// Next can load the same module in several server route bundles. One site, one
// Node isolate, one queue. Never put the request, user, or form in shared state.
function createQueue() {
  return {
    tail: Promise.resolve(),
    active: new AsyncLocalStorage<{ open: boolean; claimed: boolean; readerComment: boolean }>(),
    pending: 0,
  }
}
const runtime = globalThis as typeof globalThis & { __shanwaiWrites?: ReturnType<typeof createQueue> }
export const contentQueue = runtime.__shanwaiWrites ??= createQueue()

export function inContentWrite() {
  return contentQueue.active.getStore()?.open === true
}

// A callback must not put parallel Local API writes into the same queue slot.
export function claimMutation() {
  const lease = contentQueue.active.getStore()
  if (!lease?.open || lease.claimed) return null
  lease.claimed = true
  return { readerComment: lease.readerComment }
}

export function serializePostWrite<T>(write: () => Promise<T>) {
  return enqueue(write, false)
}

// Only the reader route may insert a derived comment without CMS create access.
export function serializeReaderComment<T>(write: () => Promise<T>) {
  return enqueue(write, true)
}

// The caller must await the entire Payload operation, including its version
// insert. Fail fast on re-entry instead of waiting for our own queue slot.
async function enqueue<T>(write: () => Promise<T>, readerComment: boolean): Promise<T> {
  if (inContentWrite()) throw new Error('不能嵌套排队写入')
  const result = contentQueue.tail.then(() => {
    const lease = { open: true, claimed: false, readerComment }
    return contentQueue.active.run(lease, async () => {
      try { return await write() } finally { lease.open = false }
    })
  })
  contentQueue.tail = result.then(() => {}, () => {})
  return result
}
