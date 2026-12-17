import { relationshipID } from './access.ts'

export const lifetime = 7 * 24 * 60 * 60 * 1000
export const draftLimit = 20
type Fields = Record<string, unknown>
type Node = Fields & { type: string; children?: Node[] }

export function draftAccount(user: { id?: unknown; createdAt?: unknown } | null | undefined) {
  const id = relationshipID(user?.id)
  const created = user?.createdAt
  return id && typeof created === 'string' && Number.isFinite(Date.parse(created))
    ? 'posts:' + id + ':' + Date.parse(created) : null
}

function object(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error()
  return value as Fields
}

// A pasted share URL can also be the link's visible label. Do not persist
// recognizable site grants, credential parameters or authorization headers.
function writing(value: string) {
  return value.replace(/(\/invite#)[a-z0-9_-]+/gi, '$1[已隐藏]')
    .replace(/(\b(?:access_token|refresh_token|token|password|api_key|shanwai-token|sw-[a-z]+-\d+)=)[^\s&#;]+/gi, '$1[已隐藏]')
    .replace(/(\b(?:Bearer|JWT) +)[a-z0-9._~+/=-]+/gi, '$1[已隐藏]')
}

function nodeID(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value) ? value : undefined
}

// Project only editor content. Never clone a form, populated relation, style,
// link destination (which may carry a grant) or arbitrary Lexical fields.
function project(value: unknown, depth = 0): Node[] {
  const node = object(value)
  const type = node.type
  if (depth > 32 || typeof type !== 'string') throw Error()
  const children = () => {
    if (!Array.isArray(node.children)) throw Error()
    return node.children.flatMap(child => project(child, depth + 1))
  }
  if (type === 'link' || type === 'autolink') return children()
  const out: Node = { type, version: Number.isInteger(node.version) ? node.version : 1 }
  if (type === 'text' || type === 'tab') {
    if (typeof node.text !== 'string') throw Error()
    return [{ ...out, text: writing(node.text), format: Number.isInteger(node.format) ? node.format : 0,
      mode: 'normal', detail: 0, style: '' }]
  }
  if (type === 'linebreak' || type === 'horizontalrule') return [out]
  if (type === 'upload') {
    const id = relationshipID(node.value)
    if (!id || node.relationTo !== 'media') throw Error()
    const { caption, place } = object(node.fields ?? {})
    return [{ ...out, id: nodeID(node.id), relationTo: 'media', value: id, format: '',
      fields: { caption: typeof caption === 'string' ? writing(caption) : undefined,
        place: typeof place === 'string' ? writing(place) : undefined } }]
  }
  if (type === 'block') {
    const fields = object(node.fields)
    const blockType = fields.blockType
    const result: Fields = { blockType, id: nodeID(fields.id) }
    if (blockType === 'film') result.video = relationshipID(fields.video)
    else {
      const names = blockType === 'snippet' ? ['language','code'] :
        blockType === 'callout' ? ['tone','message'] : blockType === 'fold' ? ['summary','message'] : null
      if (!names) throw Error()
      for (const name of names) if (typeof fields[name] === 'string') result[name] = writing(fields[name])
    }
    return [{ ...out, fields: result, format: '' }]
  }
  if (!['root','paragraph','heading','quote','list','listitem','table','tablerow','tablecell'].includes(type)) throw Error()
  out.children = children()
  out.direction = node.direction === 'rtl' || node.direction === 'ltr' ? node.direction : null
  out.format = typeof node.format === 'string' && ['left','right','center','justify','start','end'].includes(node.format) ? node.format : ''
  out.indent = Number.isInteger(node.indent) ? node.indent : 0
  if (typeof node.tag === 'string' && ['h2','h3','h4','ul','ol'].includes(node.tag)) out.tag = node.tag
  if (typeof node.listType === 'string' && ['bullet','number','check'].includes(node.listType)) out.listType = node.listType
  if (typeof node.checked === 'boolean') out.checked = node.checked
  for (const key of ['start','value','headerState','colSpan','rowSpan','height','width']) {
    if (typeof node[key] === 'number' && Number.isFinite(node[key])) out[key] = node[key]
  }
  return [out]
}

export function draftContent(values: Fields) {
  const root = values.body == null ? null : object(values.body).root
  if (root != null && object(root).type !== 'root') throw Error()
  return {
    title: typeof values.title === 'string' ? writing(values.title) : '',
    category: values.category === 'tech' || values.category === 'travel' ? values.category : 'life',
    cover: relationshipID(values.cover), soundtrack: relationshipID(values.soundtrack),
    body: root == null ? null : { root: project(root)[0] },
  }
}

export type Content = ReturnType<typeof draftContent>
export function draftText(content: Content) {
  function text(node: Node): string {
    if (node.type === 'upload') return '[照片] ' + String(object(node.fields).caption ?? '')
    if (node.type === 'block') {
      const fields = object(node.fields)
      return [fields.summary, fields.message, fields.code].filter(Boolean).join('\n') || '[视频]'
    }
    if (node.type === 'linebreak') return '\n'
    if (typeof node.text === 'string') return node.text
    return (node.children ?? []).map(text).join(['paragraph','heading','quote'].includes(node.type) ? '' : '\n')
  }
  return [content.title, content.body && text(content.body.root)].filter(Boolean).join('\n\n')
}

export function restoreFields(content: Content) {
  const fields = draftContent(content) // Revalidate untrusted browser storage on the way out.
  return { ...fields, title: ('本机恢复 · ' + (fields.title || '未命名手记')).slice(0,160),
    visibility: 'private', commentsEnabled: false, likesEnabled: false, _status: 'draft' }
}
