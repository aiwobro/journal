'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'

// Explicit opt-in per public edition. Store no titles, excerpts, URLs,
// search queries, reader identities or credentials. Never transmit progress.
const store='shanwai:positions:1'
type Position={key:string;percent:number;time:number}
function read():Position[]{
  const rows=JSON.parse(localStorage.getItem(store)||'[]')
  if(!Array.isArray(rows))return []
  const recent=rows.slice(0,16).filter(row=>row && typeof row.key==='string' && /^\d+:\d+$/.test(row.key) &&
    Number.isInteger(row.percent) && row.percent>=0 && row.percent<=100 &&
    Number.isFinite(row.time) && row.time>Date.now()-30*86400000 && row.time<=Date.now())
  if(recent.length!==rows.length)localStorage.setItem(store,JSON.stringify(recent))
  return recent
}

export function ReadingPosition({edition,meter}:{edition:string;meter:RefObject<HTMLProgressElement|null>}){
  const [saved,setSaved]=useState<number|null>(null)
  const [failed,setFailed]=useState(false)
  const enabled=useRef(false)
  useEffect(()=>{
    try{
      const current=read().find(row=>row.key===edition)
      enabled.current=!!current
      setSaved(current?.percent??null)
    }catch {return}
    const bar=meter.current
    let dirty=false
    const changed=()=>{if(enabled.current)dirty=true}
    const flush=()=>{
      if(!dirty||!enabled.current||!bar||bar.value<.02)return
      try{
        const rows=read()
        // A different tab may have cleared the record.
        if(!rows.some(r=>r.key===edition))return
        const percent=Math.round(bar.value*100)
        localStorage.setItem(store,JSON.stringify([{key:edition,percent,time:Date.now()},...rows.filter(r=>r.key!==edition)].slice(0,16)))
        dirty=false
      }catch{setFailed(true)}
    }
    const hide=()=>{if(document.hidden)flush()}
    window.addEventListener('scroll',changed,{passive:true})
    window.addEventListener('pagehide',flush)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      window.removeEventListener('scroll',changed)
      window.removeEventListener('pagehide',flush)
      document.removeEventListener('visibilitychange',hide)
      flush()
    }
  },[edition,meter])
  function toggle(){
    try{
      const rows=read().filter(r=>r.key!==edition)
      const next=saved===null?Math.round((meter.current?.value??0)*100):null
      if(next!==null)rows.unshift({key:edition,percent:next,time:Date.now()})
      localStorage.setItem(store,JSON.stringify(rows.slice(0,16)))
      enabled.current=next!==null
      setSaved(next);setFailed(false)
    }catch{setFailed(true)}
  }
  function resume(){
    const article=meter.current?.closest('article')
    if(!article||!saved)return
    const end=article.getBoundingClientRect().bottom+scrollY-innerHeight
    window.scrollTo({top:Math.max(0,end*saved/100),behavior:'instant'})
    const target=[...article.querySelectorAll<HTMLElement>('.prose > :is(p,blockquote,h2,h3,h4,ul,ol,figure,details)')]
      .find(el=>el.getBoundingClientRect().bottom>Math.min(180,innerHeight/2))
    if(target){
      target.tabIndex=-1
      target.focus({preventScroll:true})
    }
  }
  return <div className="positionTools">
    {!!saved&&<button type="button" onClick={resume}>继续阅读 · {saved}% ↓</button>}
    <button type="button" aria-pressed={saved!==null} onClick={toggle}>{saved===null?'记住阅读位置':'停止并清除位置'}</button>
    <small role="status">{failed?'无法更新，请检查浏览器存储权限。':saved===null?'本机可见，共用设备请勿开启':'离开时保存本版进度 · 本机保留 30 天'}</small>
  </div>
}
