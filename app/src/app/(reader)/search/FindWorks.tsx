'use client'

import { useEffect, useState } from 'react'
import { kinds, terms, type Matches, type Scope } from '../../../searchText'
import { Icon } from '../Browse'

const filters={all:'全部',...kinds}
type Query={q:string; scope:Scope; pages:number[]}
// Only keep the form in this tab's runtime for the trip to a result and back.
// Re-fetch matches on return, never cache a previous edition or the result list.
let back:{query:Query;until:number}|undefined

function Mark({value,words}:{value:string;words:string[]}) {
  const pattern=words.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')
  return value.split(new RegExp('('+pattern+')','giu')).map((part,i)=>i%2?<mark key={i}>{part}</mark>:part)
}

export function FindWorks(){
  const [input,setInput]=useState('')
  const [scope,setScope]=useState<Scope>('all')
  const [query,setQuery]=useState<Query>()
  const [result,setResult]=useState<Matches>()
  const [error,setError]=useState('')
  useEffect(()=>{
    if(back && back.until>Date.now()){
      setInput(back.query.q);setScope(back.query.scope);setQuery(back.query)
    }
    back=undefined
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)setQuery(old=>old?{...old}:undefined)}
    const hide=()=>setResult(undefined)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pageshow',restore)
    return ()=>{
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pageshow',restore)
    }
  },[])
  useEffect(()=>{
    if(!query)return
    const task=new AbortController()
    const timeout=window.setTimeout(()=>task.abort('timeout'),15000)
    setResult(undefined);setError('')
    fetch('/search/results',{method:'POST',cache:'no-store',credentials:'same-origin',signal:task.signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({q:query.q,scope:query.scope,offset:query.pages.at(-1)})
    }).then(async response=>{
      if(task.signal.aborted)return
      if(!response.ok){
        setError(response.status===429?'搜索较频繁，请稍后再试。':response.status===409?'作品刚刚更新，请重新搜索。':'搜索暂不可用，请重试。')
        return
      }
      const data=await response.json()
      if(!task.signal.aborted)setResult(data)
    }).catch(()=>{
      if(task.signal.reason==='timeout')setError('搜索超时，请重试。')
      else if(!task.signal.aborted)setError('网络异常，请重试。')
    }).finally(()=>clearTimeout(timeout))
    return ()=>{clearTimeout(timeout);task.abort()}
  },[query])
  function search(q:string,kind:Scope){
    setScope(kind);setResult(undefined);setError('');setQuery(undefined)
    if(!terms(q).length){setError('请输入 1～60 个字符，最多 5 个关键词。');return}
    setQuery({q,scope:kind,pages:[0]})
  }
  function page(pages:number[]){
    if(!query)return
    setQuery({...query,pages});setResult(undefined)
    window.scrollTo({top:0,behavior:'instant'})
  }
  const words=terms(query?.q)
  return <>
    <form role="search" autoComplete="off" onSubmit={event=>{event.preventDefault();search(input,scope)}}>
      <Icon name="search"/>
      <input type="search" aria-label="搜索关键词" maxLength={60} value={input} enterKeyHint="search"
        placeholder="搜索标题、正文或分类" onChange={e=>setInput(e.target.value)}/>
      <button type="submit">搜索</button>
    </form>
    <div role="group" aria-label="作品类型" className="searchFilters">
      {Object.entries(filters).map(([key,name])=><button type="button" aria-pressed={key===scope} key={key}
        onClick={()=>{if(input.trim())search(input,key as Scope);else{setScope(key as Scope);setQuery(undefined);setResult(undefined);setError('')}}}>{name}</button>)}
    </div>
    <p className="searchInfo" role="status">{error||(!query?'只搜索公开列出的作品。用空格分开关键词，结果需同时匹配。':
      !result?'正在搜索…':result.hits.length?`“${query.q}” · 本页 ${result.hits.length} 项，按最近更新排列`:
      result.next!==null||query.pages.length>1?'本页没有匹配的作品。':'没有匹配的公开作品，试试更短的关键词。')}</p>
    {!query&&!error&&<div className="searchIdeas"><h2>按栏目查找</h2>
      {['旅行手记','生活手记','技术笔记'].map(q=><button type="button" key={q} onClick={()=>{setInput(q);search(q,'posts')}}>{q} <Icon name="next"/></button>)}
    </div>}
    {query&&result&&<>
      <section aria-label="搜索结果">{result.hits.map(item=><a className="searchHit" key={item.url} href={item.url}
        onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey)back={query,until:Date.now()+600_000}}}>
        <small><Mark value={item.label} words={words}/></small>
        <h2><Mark value={item.title} words={words}/></h2>
        {item.excerpt&&<p><Mark value={item.excerpt} words={words}/></p>}
        <Icon name="next"/>
      </a>)}</section>
      <nav aria-label="搜索分页" className="searchPaging">
        {query.pages.length>1&&<button type="button" onClick={()=>page(query.pages.slice(0,-1))}>← 上一页</button>}
        {result.next!==null&&<button type="button" onClick={()=>page([...query.pages,result.next!])}>
          {result.moreMatches?'下一页':'继续搜索更早的作品'} →</button>}
      </nav>
    </>}
  </>
}
