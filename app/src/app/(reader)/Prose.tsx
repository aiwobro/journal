import {FilmPlayer, type Film} from './Videos'
import { Fragment, type ReactNode } from 'react'
import { language, publicLink, type StoryNode } from '../../structure'
import { CopyCode, ReadingTools, type Photo, type Section } from './ReadingTools'

const string = (v:unknown) => typeof v === 'string' ? v : ''
const contents = (node:StoryNode):string => string(node.text) + string(node.fields?.code) + string(node.fields?.message) +
  (node.children?.map(contents).join('') ?? '')
export function minutes(nodes:StoryNode[]) {
  const words=nodes.map(contents).join(' ').match(/[\u3400-\u9fff]|[\w-]+/g)
  return Math.max(1,Math.ceil((words?.length ?? 0)/350))
}

// Small, bounded lexer for display only. Code remains literal React text, never HTML.
const keywords=/^(const|let|var|if|else|elif|class|return|async|await|true|false|null|None|function|import|export|from|def|in|for|while|new|interface|type|try|catch|except|with|select|where|join|as|on|and|or|order|group|by|limit|insert|into|update|set|echo|fi|then|do|done|print)$/i
function highlight(line:string,lang:string) {
  if(lang==='text' || line.length>1000) return line
  const comment=lang==='python'||lang==='bash'?'#':lang==='sql'?'--':'//'
  const tokens=/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`|\b\d+(?:\.\d+)?\b|\b\w+\b|\/\/|--|#)/g
  const parts:ReactNode[]=[]
  let offset=0
  for(const match of line.matchAll(tokens)) {
    const token=match[0]
    const pos=match.index
    if(token===comment) return [...parts,line.slice(offset,pos),<span className="comment" key={pos}>{line.slice(pos)}</span>]
    const cls=keywords.test(token)?'keyword':/^["'`]/.test(token)?'string':/^\d/.test(token)?'number':''
    if(cls) {
      parts.push(line.slice(offset,pos),<span className={cls} key={pos}>{token}</span>)
      offset=pos+token.length
    }
  }
  return [...parts,line.slice(offset)]
}

function Block({fields:f}:{fields:Record<string,unknown>}) {
  if (f.blockType==='snippet') {
    const code=string(f.code), lang=language(f.language)
    return <div className="snippet"><div><span>{lang}</span><CopyCode code={code}/></div>
      <pre tabIndex={0} aria-label="代码内容"><code>{code.split('\n').map((line,i)=><span key={i} className="codeLine">{highlight(line,lang)}</span>)}</code></pre>
    </div>
  }
  if(f.blockType==='fold') return <details className="fold"><summary>{string(f.summary)}</summary><p>{string(f.message)}</p></details>
  if(f.blockType==='callout') {
    const tone=f.tone==='警告'||f.tone==='注意'?f.tone:'提示'
    return <aside className="callout" data-tone={tone}><strong>{tone}</strong><p>{string(f.message)}</p></aside>
  }
  return null
}

export function Prose({nodes,resolve,films=[],preview=false,bookmark}:{bookmark?:string;preview?:boolean;films?:Film[];nodes:StoryNode[];resolve:(node:StoryNode)=>Photo|undefined}) {
  const sections:Section[]=[]
  const photos:Photo[]=[]
  // Long essays without semantic headings still get jump points. Derive them
  // from visible paragraph text only; never mutate or reserialize Lexical.
  const breaks=new Map<StoryNode,string>()
  if(!preview&&!nodes.some(n=>n.type==='heading')){
    let distance=0
    const candidates:{node:StoryNode;text:string}[]=[]
    for(const node of nodes){
      if(node.type!=='paragraph')continue
      const text=node.children?.filter(c=>c.type==='text').map(c=>string(c.text)).join('').trim()
      if(!text)continue
      if(!candidates.length||distance>=600){candidates.push({node,text});distance=0}
      distance+=text.length
    }
    if(candidates.length>=3)for(const {node,text} of candidates){
      const id='section-'+(sections.length+1)
      breaks.set(node,id)
      sections.push({id,level:2,text:Array.from(text.slice(0,40)).slice(0,18).join('')+(text.length>18?'…':'')})
    }
  }
  const children=(node:StoryNode):ReactNode=>node.children?.map((n,i)=><Fragment key={i}>{render(n)}</Fragment>)
  function render(n:StoryNode):ReactNode {
    switch(n.type){
      case 'text': {
        const format=Number(n.format)
        let result:ReactNode=string(n.text)
        if(format&16) result=<code>{result}</code>
        if(format&1) result=<strong>{result}</strong>
        if(format&2) result=<em>{result}</em>
        return result
      }
      case 'linebreak':return <br/>
      case 'horizontalrule':return <hr/>
      case 'paragraph':return <p id={breaks.get(n)}>{children(n)}</p>
      case 'heading': {
        const Tag=n.tag==='h3'||n.tag==='h4'?n.tag:'h2'
        const id='section-'+(sections.length+1)
        const text=contents(n).trim()
        if(!text)return null
        sections.push({id,level:Number(Tag[1]),text})
        return <Tag id={id} tabIndex={-1}>{children(n)}</Tag>
      }
      case 'quote': return <blockquote>{children(n)}</blockquote>
      case 'link': case 'autolink': {
        if(preview)return <u>{children(n)}</u>
        const url=n.fields?.linkType==='custom' && publicLink(n.fields.url)
        return url?<a href={url} rel="noopener noreferrer" target={n.fields?.newTab?'_blank':undefined}>{children(n)}</a>:children(n)
      }
      case 'list':return n.listType==='number'?<ol start={n.start}>{children(n)}</ol>:<ul className={n.listType==='check'?'tasks':''}>{children(n)}</ul>
      case 'listitem':return <li>{typeof n.checked==='boolean' && <input aria-label={n.checked?'已完成':'未完成'} type="checkbox" checked={n.checked} disabled/>}{children(n)}</li>
      case 'table':return <div className="tableFrame" tabIndex={0} role="region" aria-label="正文表格，可左右滚动"><table><tbody>{children(n)}</tbody></table></div>
      case 'tablerow':return <tr>{children(n)}</tr>
      case 'tablecell': {
        const Tag=n.headerState?'th':'td'
        return <Tag colSpan={n.colSpan} rowSpan={n.rowSpan} scope={n.headerState===1?'col':n.headerState===2?'row':undefined}>{children(n)}</Tag>
      }
      case 'block':
        if(n.fields?.blockType==='film'){
          const film=films.find(f=>f.id===n.fields?.video)
          return film?<FilmPlayer film={film} inline/>:null
        }
        return <Block fields={n.fields ?? {}}/>
      case 'upload': {
        const photo=resolve(n)
        if(!photo)return null
        if(preview)return <figure><img loading="lazy" src={photo.src} alt={photo.alt}/>
          {photo.caption && <figcaption>{photo.caption}</figcaption>}</figure>
        const index=photos.push(photo)-1
        return <figure><a href={photo.src} data-photo={index} aria-label={photo.alt||'查看大图'}>
          <img src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} loading="lazy"/>
        </a>{(photo.place||photo.caption) && <figcaption>{photo.place && <span>{photo.place}</span>}{photo.caption}</figcaption>}</figure>
      }
      default:return null
    }
  }
  // Batch inserts separate uploads with an empty paragraph. A real paragraph ends a series.
  const body:ReactNode[]=[]
  for(let i=0;i<nodes.length;i++) {
    const n=nodes[i]
    if(n.type!=='upload'){body.push(<Fragment key={i}>{render(n)}</Fragment>);continue}
    const run:ReactNode[]=[]
    for(;;){
      const picture=render(nodes[i])
      if(picture)run.push(<Fragment key={i}>{picture}</Fragment>)
      if(nodes[i+1]?.type==='paragraph'&&!nodes[i+1].children?.length&&nodes[i+2]?.type==='upload')i++
      if(nodes[i+1]?.type!=='upload')break
      i++
    }
    body.push(run.length>1?<div key={i} className="gallery" data-count={run.length}>{run}</div>:run[0])
  }
  return <>{!preview && <ReadingTools bookmark={bookmark} sections={sections} photos={photos}/>}{body}</>
}
