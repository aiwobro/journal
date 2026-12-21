import type { StoryNode } from './structure'

export const kinds = { posts:'手记', albums:'相册', music:'音乐', videos:'视频', places:'地点', trips:'旅程', moments:'时光' }
export type Kind = keyof typeof kinds
export type Scope = Kind | 'all'
export type SearchHit = { title:string; label:string; excerpt:string; url:string }
export type Matches = { hits:SearchHit[]; next:number|null; moreMatches:boolean }

// Treat punctuation, operators and wildcard characters as literal text. Both
// matching and marking operate on the same normalized, displayable strings.
export const display = (s:string) => s.normalize('NFKC').replace(/\s+/gu,' ').trim()
export function terms(input:unknown) {
  if(typeof input!=='string'||input.length>80||/[\p{Cc}\p{Cf}]/u.test(input)) return []
  const q=display(input)
  if(!q||q.length>60)return []
  const words=[...new Set(q.toLowerCase().split(' '))]
  return words.length>5?[]:words.sort((a,b)=>b.length-a.length)
}

// Same visible node types as Prose. Never visit arbitrary JSON, linked
// documents, media fields, link destinations or hidden block attributes.
export function proseText(body:{root?:StoryNode}|null) {
  const parts:string[]=[]
  function visit(n:StoryNode,depth:number) {
    if(!n||depth>32)return
    switch(n.type){
      case 'text': if(typeof n.text==='string')parts.push(n.text); return
      case 'link': case 'autolink': break
      case 'root': case 'paragraph': case 'heading': case 'quote': case 'list': case 'listitem':
      case 'table': case 'tablerow': case 'tablecell': parts.push(' ');break
      case 'block': {
        const f=n.fields
        const values=f?.blockType==='snippet'?[f.code]:f?.blockType==='fold'?[f.summary,f.message]:
          f?.blockType==='callout'?[f.message]:[]
        for(const value of values)if(typeof value==='string')parts.push(' ',value,' ')
        return
      }
      default: parts.push(' ');return
    }
    if(Array.isArray(n.children))for(const child of n.children)visit(child,depth+1)
  }
  if(body?.root?.type==='root')visit(body.root,0)
  return display(parts.join(''))
}

export function excerpt(text:string,words:string[]) {
  const lower=text.toLowerCase()
  let first=text.length
  for(const word of words){
    const i=lower.indexOf(word)
    if(i>=0)first=Math.min(first,i)
  }
  const start=first===text.length?0:Math.max(0,first-36)
  const sample=Array.from(text.slice(start,start+280)).slice(0,132).join('').replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g,'')
  return (start?'…':'')+sample+(start+sample.length<text.length?'…':'')
}
