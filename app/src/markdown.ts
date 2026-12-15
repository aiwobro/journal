import { Lexer, type Token, type Tokens } from 'marked'
import { formatError, language, publicLink, type StoryNode } from './structure.ts'

// Translate a bounded, local document to native editable nodes. Never render Markdown HTML,
// resolve references over the network or treat a Markdown image URL as a CMS upload ID.
type Node = StoryNode & { version: number }
const element = (type: string, children: Node[], props = {}): Node => ({
  type, children, format: '', indent: 0, direction: null, version: 1, ...props,
} as Node)
const escapes:Record<string,string> = {'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}
const literal = (text: string, format = 0): Node => ({
  type:'text', version:1, text:text.replace(/&(?:amp|lt|gt|quot|#39);/g, entity=>escapes[entity]),
  format, mode:'normal', detail:0, style:'',
} as Node)
const paragraph = (children: Node[]) => element('paragraph',children)

export function importMarkdown(source: string, newID: () => string) {
  if (!source.trim() || source.length > 65536) throw Error('请输入 1 至 65536 个字符。')
  let simplified = 0
  function inline(tokens: Token[], style = 0): Node[] {
    return tokens.flatMap((t): Node[] => {
      switch (t.type) {
        case 'br': return [{ type:'linebreak', version:1 }]
        case 'em': case 'strong': return inline(t.tokens ?? [], style | (t.type === 'em' ? 2 : 1))
        case 'codespan': return [literal(t.text,style | 16)]
        case 'image': simplified++; return [literal('〔图片待上传：'+t.text+'〕',style)]
        case 'link': {
          const url = publicLink(t.href)
          const label = inline(t.tokens ?? [], style)
          if (!url) { simplified++; return label }
          return [element('link',label,{version:3,id:newID(),fields:{url,linkType:'custom',newTab:true}})]
        }
        case 'text': case 'escape':
          if ('tokens' in t && t.tokens) return inline(t.tokens,style)
          return [literal(t.text,style)]
        default: simplified++; return [literal(t.raw,style)]
      }
    })
  }
  function list(t: Tokens.List): Node {
    const kind = t.ordered ? 'number' : t.items.some(item => item.task) ? 'check' : 'bullet'
    const start = t.start || 1
    const items = t.items.flatMap((item,i) => {
      const main = item.tokens.filter(token => token.type !== 'list')
      const nested = item.tokens.filter((n): n is Tokens.List => n.type === 'list')
      return [element('listitem',inline(main),{value:start+i,checked:item.checked}),
        ...nested.map(child => element('listitem',[list(child)],{value:start+i}))]
    })
    return element('list',items,{tag:t.ordered?'ol':'ul',listType:kind,start})
  }
  function table(t: Tokens.Table): Node {
    if ((t.rows.length+1)*t.header.length > 2000) throw Error('单篇最多 2000 个单元格。')
    return element('table',[t.header,...t.rows].map((row,i)=>element('tablerow',row.map(cell=>
      element('tablecell',[paragraph(inline(cell.tokens))],{colSpan:1,rowSpan:1,headerState:i===0?1:0})))))
  }
  const nodes = Lexer.lex(source,{gfm:true}).flatMap((t): Node[] => {
    switch (t.type) {
      case 'space': case 'def': return []
      case 'hr': return [{type:'horizontalrule',version:1}]
      case 'heading': return [element('heading',inline(t.tokens ?? []),{tag:'h'+Math.min(4,Math.max(2,t.depth))})]
      case 'paragraph': return [paragraph(inline(t.tokens ?? []))]
      case 'table': return [table(t as Tokens.Table)]
      case 'list': return [list(t as Tokens.List)]
      case 'blockquote': return [element('quote',inline(Lexer.lexInline(t.text)))]
      case 'code': return [{type:'block', version:2, fields:{id:newID(),blockType:'snippet',language:language(t.lang),code:t.text}}]
      default: simplified++; return [paragraph([literal(t.raw)])]
    }
  })
  const error = formatError({root:element('root',nodes)})
  if (error || !nodes.length) throw Error(error ?? '没有可导入的内容。')
  return {nodes,simplified}
}
