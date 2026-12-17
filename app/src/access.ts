import type { Access, CollectionBeforeChangeHook, Where } from 'payload'

export function relationshipID(value: unknown): number | null {
  const id = typeof value === 'object' && value && 'id' in value ? value.id : value
  const n = typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

// Walk only real Lexical children, never arbitrary JSON, pasted URLs, or client metadata.
// The result also scopes every public photo request to one published article.
export function inlineImageIDs(body: unknown): Set<number> | null {
  const ids = new Set<number>()
  if (body == null) return ids
  if (typeof body !== 'object' || !('root' in body)) return null
  const nodes: unknown[] = [body.root]
  while (nodes.length) {
    const item = nodes.pop()
    if (!item || typeof item !== 'object' || !('type' in item)) return null
    if (item.type === 'upload') {
      if (!('relationTo' in item) || item.relationTo !== 'media' || !('value' in item)) return null
      const id = relationshipID(item.value)
      if (!id) return null
      ids.add(id)
    } else if ('children' in item && Array.isArray(item.children)) {
      for (const child of item.children) nodes.push(child)
    }
  }
  return ids
}

export const postPhotoLimit = 80

export function postImageIDs(body: unknown, cover: unknown): Set<number> | null {
  const ids = inlineImageIDs(body)
  if (!ids || cover == null) return ids
  const id = relationshipID(cover)
  return id ? ids.add(id) : null
}

export const adminOnly: Access = ({ req }) => req.user?.role === 'admin'
export const signedIn: Access = ({ req }) => Boolean(req.user)
export const own = (field = 'owner'): Access => ({ req }): Where | boolean => {
  if (!req.user) return false
  if (req.user.role === 'admin') return true
  return { [field]: { equals: req.user.id } }
}

// Never trust an owner supplied by the browser, including during autosave.
export const setOwner: CollectionBeforeChangeHook = ({ data, req, operation, originalDoc }) => {
  const owner = operation === 'create' ? req.user?.id : relationshipID(originalDoc?.owner)
  if (!req.user || !owner || (req.user.role !== 'admin' && req.user.id !== owner)) {
    throw new Error('无法确定内容所属作者')
  }
  return { ...data, owner }
}
