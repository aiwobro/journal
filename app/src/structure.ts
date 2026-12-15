export const languages = ['text','javascript','typescript','python','bash','sql','json','css'] as const
export function language(value: unknown) {
  const key = typeof value === 'string' ? value.toLowerCase() : ''
  const alias = new Map([['js','javascript'],['ts','typescript'],['py','python'],['sh','bash'],['shell','bash']])
  return languages.find(item => item === (alias.get(key) ?? key)) ?? 'text'
}

// Links are navigation, never resources to fetch or embed in the author's session.
export function publicLink(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return
  try {
    const url = new URL(value)
    if (!url.username && !url.password && !/^\/(?:api|admin)(?:\/|$)/i.test(decodeURIComponent(url.pathname))) return url.href
  } catch { return }
}

export type StoryNode = {
  type: string; children?: StoryNode[]; text?: string; tag?: string; format?: number | string
  listType?: string; start?: number; checked?: boolean; value?: unknown
  fields?: Record<string, unknown>; headerState?: number; colSpan?: number; rowSpan?: number
}

export function filmIDs(body?: {root?: StoryNode} | null) {
  const ids=new Set<number>()
  const stack=body?.root?[body.root]:[]
  while(stack.length){
    const node=stack.pop()!
    if(node.type==='block' && node.fields?.blockType==='film'){
      const id=node.fields.video
      if(id==null || id==='')continue
      if(typeof id!=='number'||!Number.isSafeInteger(id)||id<=0)return null
      ids.add(id)
      if(ids.size>12)return null
    }
    if(Array.isArray(node.children))for(const child of node.children)stack.push(child)
  }
  return ids
}

export function formatError(body: {root?: StoryNode} | undefined) {
  if (!body?.root) return
  const stack = [{ node: body.root, depth: 0 }]
  let cells = 0, codeSize = 0, lines = 0
  while (stack.length) {
    const {node,depth} = stack.pop()!
    if (!node || depth > 32) return '正文嵌套层级过多或格式无效。'
    if (node.type === 'link' || node.type === 'autolink') {
      if (node.fields?.linkType !== 'custom' || !publicLink(node.fields.url)) return '请使用完整的 http 或 https 网页链接。'
    }
    if (node.type === 'tablecell') {
      const spans = [node.colSpan ?? 1, node.rowSpan ?? 1]
      if (++cells > 2000 || spans.some(n => !Number.isInteger(n) || n < 1 || n > 100)) return '表格过大或合并范围无效。'
    }
    if (node.type === 'block') {
      const fields = node.fields
      if (!fields || !['snippet','callout','fold','film'].includes(String(fields.blockType))) return '不支持的内容块。'
      if (fields.blockType === 'snippet' && typeof fields.code === 'string') {
        if (fields.code.length > 24000) return '代码块最多 24000 字符。'
        codeSize += fields.code.length
        lines += fields.code.split('\n').length
        if (codeSize > 48000 || lines > 1500) return '单篇代码块合计最多 48000 字符、1500 行。'
      }
    }
    if (Array.isArray(node.children)) for (const child of node.children) stack.push({node:child,depth:depth+1})
  }
}
