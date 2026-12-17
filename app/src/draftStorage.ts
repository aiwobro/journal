import { draftContent, draftLimit, lifetime, type Content } from './localDraft'

export type LocalDraft = {
  key: string; account: string; post: number | null; revision: string | null
  saved: number; expires: number; content: Content
}
type Preference = { key: string; generation: string }
const storeName = 'entries'

let connection: Promise<IDBDatabase> | undefined
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('shanwai-writing', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(storeName, { keyPath: 'key' })
        store.createIndex('account', 'account')
        store.createIndex('expires', 'expires')
      }
      request.onerror = request.onblocked = () => reject(Error())
      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => { db.close(); connection = undefined }
        db.onclose = () => { connection = undefined }
        resolve(db)
      }
    }).catch(error => { connection = undefined; throw error })
  }
  return connection
}

// A preference and its writes share a transaction. Turning off invalidates
// pending writes, including those from a different tab after a later opt-in.
async function transaction<T>(account: string, run: (store: IDBObjectStore, pref?: Preference) => T) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(Error())
    const store = tx.objectStore(storeName)
    const request = store.get(account)
    request.onsuccess = () => {
      try { result = run(store, request.result) } catch { tx.abort() }
    }
  })
}

export async function loadDrafts(account: string) {
  const now = Date.now()
  const result = await transaction(account, (store, pref) => {
    const expired = store.index('expires').openKeyCursor(IDBKeyRange.upperBound(now))
    expired.onsuccess = () => {
      const cursor = expired.result
      if (cursor) { store.delete(cursor.primaryKey); cursor.continue() }
    }
    return { generation: pref?.generation, list: pref && store.index('account').getAll(account) }
  })
  const drafts: LocalDraft[] = []
  for (const row of result.list?.result ?? []) {
    if (row.account !== account || typeof row.key !== 'string' || !row.key.startsWith(account + '/') ||
        !Number.isSafeInteger(row.saved) || row.saved > now || row.expires !== row.saved + lifetime || row.expires <= now ||
        !(row.post === null || (Number.isSafeInteger(row.post) && row.post > 0))) continue
    try { drafts.push({ ...row, content: draftContent(row.content) }) } catch { /* Ignore damaged entries. */ }
  }
  return { generation: result.generation, drafts: drafts.sort((a,b) => b.saved - a.saved) }
}

export function setDrafts(account: string, enabled: boolean) {
  return transaction(account, (store, pref) => {
    if (enabled) {
      const generation = pref?.generation ?? crypto.randomUUID()
      store.put({ key: account, generation })
      return generation
    }
    store.delete(account)
    const keys = store.index('account').getAllKeys(account)
    keys.onsuccess = () => { for (const key of keys.result) store.delete(key) }
    return undefined
  })
}

export function storeDraft(row: LocalDraft, generation: string) {
  if (new TextEncoder().encode(JSON.stringify(row.content)).length > 1024 ** 2) throw Error()
  return transaction(row.account, (store, pref) => {
    if (pref?.generation !== generation || !row.key.startsWith(row.account + '/')) throw Error()
    const keys = store.index('account').getAllKeys(row.account)
    keys.onsuccess = () => {
      if (keys.result.length >= draftLimit && !keys.result.includes(row.key)) store.transaction.abort()
      else store.put(row)
    }
  })
}

export function removeDraft(account: string, generation: string, key: string, saved: number) {
  return transaction(account, (store, pref) => {
    if (pref?.generation !== generation || !key.startsWith(account + '/')) throw Error()
    const request = store.get(key)
    request.onsuccess = () => {
      if (request.result?.account === account && request.result.saved === saved) store.delete(key)
    }
  })
}
