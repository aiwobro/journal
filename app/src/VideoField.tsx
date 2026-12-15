'use client'

import {useAuth,useDocumentInfo,useField} from '@payloadcms/ui'
import {useEffect,useRef,useState} from 'react'
import {relationshipID} from './access'
import {usePage} from './AudioField'
import type {Clip} from './videoLibrary'

type Props={path:string; readOnly?:boolean}
const chunk=2*1024**2
const label=(c:Clip)=>c.width+' × '+c.height+' · '+Math.ceil(c.seconds)+' 秒 · '+c.key.slice(0,6)
async function sha(data:ArrayBuffer){
  const result=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('')
}

export function VideoPick({path,readOnly}:Props){
  const {user}=useAuth()
  const {data}=useDocumentInfo()
  const {value,setValue}=useField<number|null>({path})
  const owner=relationshipID(data?.owner)??user?.id
  const url='/api/videos?draft=false&depth=0&limit=10&where[owner][equals]='+owner+'&where[_status][equals]=published&where[visibility][equals]=public'
  const {page,show,list,controls}=usePage<{id:number;title:string}>(url,'视频')
  const [title,set]=useState('')
  useEffect(()=>{
    set('')
    if(!value)return
    const control=new AbortController()
    fetch(url+'&where[id][equals]='+value,{signal:control.signal,cache:'no-store'}).then(r=>r.json()).then(r=>{
      if(!control.signal.aborted)set(r.docs?.[0]?.title||'已失效，请重新选择')
    }).catch(()=>{})
    return ()=>control.abort()
  },[value,url])
  return <fieldset className="soundtrackEdit" disabled={readOnly}>
    <legend>插入视频</legend><p>仅限本人已公开的作品。移除本块不会删除视频或改变它的权限。</p>
    {!!value&&<p>{title||'#'+value}</p>}
    <button type="button" onClick={()=>show(page?0:1)}>{page?'收起':'选择公开视频'}</button>
    {!!page&&list?.docs.map(v=><div key={v.id}><button type="button" onClick={()=>{setValue(v.id);show(0)}}>选用 · {v.title}</button></div>)}
    {controls}
  </fieldset>
}

export function VideoField({path,readOnly}:Props){
  const {user}=useAuth()
  const {data,hasSavePermission}=useDocumentInfo()
  const {value,setValue}=useField<string|null>({path})
  const owner=relationshipID(data?.owner)??user?.id
  const url='/studio-video?owner='+owner
  const {page,show,list,controls}=usePage<Clip>(url,'视频')
  const [clip,set]=useState<Clip>()
  const [status,tell]=useState('')
  const [error,fail]=useState('')
  const [busy,working]=useState(false)
  const selected=useRef<File|null>(null)
  const job=useRef<AbortController|null>(null)
  const source=url+'&key='+value
  useEffect(()=>{
    set(undefined)
    if(!value)return
    const c=new AbortController()
    fetch(source,{signal:c.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error()
      const item=await r.json()
      if(!c.signal.aborted)set(item)
    }).catch(()=>{if(!c.signal.aborted)fail('无法读取视频，请重新选择。')})
    return ()=>c.abort()
  },[value,source])
  useEffect(()=>{
    const warn=(e:BeforeUnloadEvent)=>{if(job.current){e.preventDefault();e.returnValue=true}}
    window.addEventListener('beforeunload',warn)
    return ()=>{window.removeEventListener('beforeunload',warn);job.current?.abort()}
  },[])
  async function upload(){
    const file=selected.current
    if(!file||job.current)return
    fail('');tell('')
    if(!file.size||file.size>300*1024**2||!/[.](mp4|mov)$/i.test(file.name))return fail('请选择 300 MiB 以内的 MP4 或 MOV。')
    if(!crypto.subtle)return fail('完整性校验需要 HTTPS 或本机安全环境。')
    const controller=job.current=new AbortController()
    const {signal}=controller
    working(true)
    try{
      let plan=''
      for(let i=0;i<file.size;i+=chunk){
        signal.throwIfAborted()
        tell('核对分片 · '+Math.floor(i/file.size*100)+'%')
        plan+=await sha(await file.slice(i,i+chunk).arrayBuffer())
      }
      const key=await sha(new TextEncoder().encode(file.size+':'+plan).buffer)
      async function send(action:string,body:BodyInit){
        const response=await fetch('/studio-video?action='+action,{method:'POST',signal,body,headers:{
          'content-type':'application/octet-stream','x-writer':String(user?.id),'x-video-size':String(file!.size),'x-video-key':key}})
        if(!response.ok)throw Error(response.status===507?'视频空间不足，请联系管理员。':
          response.status===503?'其他媒体正在处理，请稍后继续。':response.status===422?'校验失败。请检查格式、画质、时长和文件完整性。':
          response.status===403?'请检查登录状态。':'未确认完成，请重试续传。')
        return response.json()
      }
      let result=await send('start',plan)
      if(!result.key){
        let n=result.next
        const from=n*chunk, at=performance.now()
        while(n*chunk<file.size){
          tell('已上传 '+Math.floor(n*chunk/file.size*100)+'% · '+((n*chunk-from)/1048576/Math.max(.1,(performance.now()-at)/1000)).toFixed(1)+' MiB/s')
          const part=await send('chunk&index='+n,file.slice(n*chunk,(n+1)*chunk))
          if(part.key){result=part;break}
          n=part.next
        }
        if(!result.key){
          tell('上传完成 · 校验、生成封面和处理视频中，请勿关闭页面…')
          result=await send('finish',new Uint8Array(0))
        }
      }
      signal.throwIfAborted()
      setValue(result.key);show(0);tell('已存入私有视频库，请确认草稿保存状态。')
      selected.current=null
    }catch(e){
      tell('')
      fail(signal.aborted?'已停止。选择相同文件可继续，已收到的分片保留。':e instanceof Error&&e.name!=='TypeError'?e.message:'网络中断，恢复后可继续。')
    }finally{job.current=null;working(false)}
  }
  return <fieldset className="albumEdit" disabled={readOnly||!hasSavePermission}>
    <legend>视频 · 300 MiB / 5 分钟 · 每人 5 GiB</legend>
    <p>MP4、MOV，最高 1080p SDR，H.264 或 HEVC，AAC 或无声。HEVC 转为最高 720p。原片含定位等元数据仅本人及管理员可下载。请仅上传有权使用的作品。</p>
    {owner===user?.id&&<>
      <input type="file" aria-label="上传视频" accept=".mov,.mp4,video/mp4,video/quicktime" disabled={busy} onChange={e=>{
        const file=e.currentTarget.files?.[0]
        e.currentTarget.value=''
        if(file){selected.current=file;void upload()}
      }}/>
      <p>每片 2 MiB，断网或刷新后请重新选择同一文件续传。取消不清除已上传分片。</p>
      {busy&&<button type="button" onClick={()=>job.current?.abort()}>暂停 / 取消上传</button>}
    </>}
    {status&&<p role="status">{status}</p>}
    {error&&<p role="alert">{error} {!!selected.current&&<button type="button" onClick={upload}>重试 / 继续上传</button>}</p>}
    {clip&&clip.key===value&&<div>
      <p>{label(clip)} · {clip.sourceCodec.toUpperCase()} {clip.converted?'已转码':'原画质'} · {clip.audio?'有声':'无声'}</p>
      <video playsInline controls preload="none" style={{maxWidth:'100%',maxHeight:'45vh'}} src={source+'&play=1'} poster={source+'&poster=1'}/>
      <p><a download href={source+'&original=1'}>下载私有原片（含原始元数据）</a></p>
      <button type="button" disabled={busy} onClick={()=>{setValue(null);tell('')}}>移除引用（保留文件）</button>
    </div>}
    <button type="button" disabled={busy} onClick={()=>show(page?0:1)}>{page?'收起视频库':'从视频库选择'}</button>
    {!!page&&list?.docs.map(c=><div key={c.key}><button type="button" disabled={busy} onClick={()=>{fail('');tell('');setValue(c.key);show(0)}}>
      <img loading="lazy" src={url+'&key='+c.key+'&poster=1'} width="60" alt=""/> 选用 · {label(c)}</button></div>)}{controls}
  </fieldset>
}
