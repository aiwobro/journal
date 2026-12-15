'use client'

import { useAuth, useDocumentInfo, useField } from '@payloadcms/ui'
import { useEffect, useRef, useState } from 'react'
import { relationshipID } from './access'
import type { Sound } from './soundLibrary'

type Props = {path:string; readOnly?:boolean}
const lengthLabel=(n:number)=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0')
const label=(c:Sound)=>(c.label || c.format.toUpperCase()+' · '+c.key.slice(0,6))+' / '+lengthLabel(c.seconds)
export function usePage<T>(url:string,kind='音乐') {
  const [page,show]=useState(0)
  const [list,set]=useState<{docs:T[];hasNextPage:boolean}>()
  const [error,fail]=useState(false)
  useEffect(()=>{
    if(!page) return
    const controller=new AbortController()
    set(undefined); fail(false)
    fetch(url+'&page='+page,{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok) throw Error()
      const data=await r.json()
      if(!controller.signal.aborted) set(data)
    }).catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[url,page])
  return {page,show,list,controls:page>0 && <div className="albumActions">
    {error?'读取失败，请收起后重试。':list && !list.docs.length?'暂无可选'+kind:null}
    <button type="button" disabled={page===1} onClick={()=>show(page-1)}>上一页</button> {page}
    <button type="button" disabled={!list?.hasNextPage} onClick={()=>show(page+1)}>下一页</button>
  </div>}
}

export function SoundtrackField({path,readOnly}:Props) {
  const {value,setValue}=useField<number|null>({path})
  const {user}=useAuth()
  const {data,hasSavePermission}=useDocumentInfo()
  const owner=relationshipID(data?.owner)??user?.id
  const url='/api/music?depth=0&draft=false&limit=10&where[_status][equals]=published&where[visibility][equals]=public&where[owner][equals]='+owner
  const {page,show,list,controls}=usePage<{id:number;title:string}>(url)
  const [title,setTitle]=useState('')
  useEffect(()=>{
    setTitle('')
    if (!value) return
    const controller=new AbortController()
    fetch(url+'&where[id][equals]='+value,{signal:controller.signal}).then(r=>r.json()).then(r=>{
      if(!controller.signal.aborted) setTitle(r.docs?.[0]?.title || '已失效，请移除')
    }).catch(()=>{})
    return ()=>controller.abort()
  },[value,url])
  return <fieldset className="soundtrackEdit" disabled={readOnly||!hasSavePermission}>
    <legend>配乐（可选）</legend>
    <p>仅可选择本作者公开发布的音乐。配乐仍然独立公开，移除不会删除音频。</p>
    {!!value && <p>{title || '音乐 #'+value} <button type="button" onClick={()=>setValue(null)}>移除配乐</button></p>}
    <button type="button" onClick={()=>show(page?0:1)}>{page?'收起音乐':'选择配乐'}</button>
    {!!page && list?.docs.map(track=><div key={track.id}><button type="button" onClick={()=>{
      setValue(track.id);show(0)
    }}>选用 · {track.title}</button></div>)}{controls}
  </fieldset>
}

export function AudioField({path,readOnly}:Props) {
  const {value,setValue}=useField<string|null>({path})
  const {user}=useAuth()
  const {data,hasSavePermission}=useDocumentInfo()
  const owner=relationshipID(data?.owner)??user?.id
  const url='/studio-audio?owner='+owner
  const {page,show,list,controls}=usePage<Sound>(url)
  const [clip,setClip]=useState<Sound>()
  const [progress,update]=useState<number|null>(null)
  const [error,fail]=useState('')
  const input=useRef<HTMLInputElement>(null)
  const xhr=useRef<XMLHttpRequest|null>(null)
  const source=url+'&key='+value
  useEffect(()=>{
    setClip(undefined)
    if (!value) return
    const controller=new AbortController()
    fetch(source,{signal:controller.signal}).then(async r=>{
      if (!r.ok) throw Error()
      const c=await r.json()
      if(!controller.signal.aborted) setClip(c)
    }).catch(()=>{if(!controller.signal.aborted)fail('音频读取失败，请重新选择。')})
    return ()=>controller.abort()
  },[value,source])
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(xhr.current){e.preventDefault();e.returnValue=true}}
    window.addEventListener('beforeunload',warn)
    return ()=>{window.removeEventListener('beforeunload',warn);xhr.current?.abort()}
  },[])
  function upload(){
    const file=input.current?.files?.[0]
    if (!file || xhr.current) return
    const format=file.name.split('.').pop()?.toLowerCase()
    if(!format || !['mp3','m4a','aac'].includes(format) || !file.size || file.size>30*1024**2)
      return fail('请选择不超过 30 MiB 的 MP3、M4A 或 AAC。')
    fail('');update(0)
    const req=xhr.current=new XMLHttpRequest()
    req.open('POST','/studio-audio')
    req.setRequestHeader('Content-Type','application/octet-stream')
    req.setRequestHeader('X-Writer',String(user?.id))
    req.setRequestHeader('X-Audio-Format',format)
    req.timeout=135000
    req.responseType='json'
    req.upload.onprogress=e=>update(Math.round(e.loaded/file.size*100))
    req.onloadend=()=>{
      update(null);xhr.current=null
      if(req.status===201 && req.response?.key){
        setValue(req.response.key);show(0)
        if(input.current)input.current.value=''
      } else fail(req.status===507?'音乐空间不足。':req.status===503?'正在处理其他音视频，请稍后重试。':
        req.status===422?'文件损坏、格式不符或超过时长限制。':'未确认上传，请先查看音频库，再重试。')
    }
    req.send(file)
  }
  return <fieldset className="albumEdit" disabled={readOnly||!hasSavePermission}>
    <legend>音频 · 每首最多 30 MiB / 30 分钟</legend>
    <p>MP3、M4A（AAC）、AAC。原始标签和内嵌封面仅私有留存，不另存原件。公开信息请自行填写；仅上传有权使用的作品。</p>
    {user?.id===owner && <>
      <input ref={input} type="file" aria-label="上传音乐" accept=".mp3,.m4a,.aac,audio/mpeg,audio/mp4,audio/aac"
        disabled={progress!==null} onChange={upload}/>
      {progress!==null && <p role="status">{progress<100?'已上传 '+progress+'%':'正在校验音频…'}
        <button type="button" onClick={()=>xhr.current?.abort()}>取消上传</button></p>}
    </>}
    {error && <p role="alert">{error} {input.current?.files?.length ? <button type="button" onClick={upload}>重试上传</button>:null}</p>}
    {clip && <div><p>{label(clip)}　<a href={source+'&tags=1'} download>下载私有元数据</a></p>
      <audio style={{maxWidth:'100%'}} controls src={source+'&listen=1'} preload="none"/>
      <p><button type="button" disabled={progress!==null} onClick={()=>setValue(null)}>移除引用（保留文件）</button></p></div>}
    <button type="button" disabled={progress!==null} onClick={()=>show(page?0:1)}>{page?'收起音频库':'从音频库选择'}</button>
    {!!page && list?.docs.map(c=><div key={c.key}><button type="button" disabled={progress!==null} onClick={()=>{
      fail('');setValue(c.key);show(0)
    }}>选用 · {label(c)}</button></div>)}{controls}
  </fieldset>
}
