'use client'

import { useAuth, useDocumentInfo, useField, useForm } from '@payloadcms/ui'
import { useEffect, useState } from 'react'
import { relationshipID } from './access'
import { coverOf, type Frame } from './albumRules'
import { PhotoQueue } from './PhotoQueue'

type Picture = { id:number; filename:string; alt?:string }
async function load(owner:number | string, signal:AbortSignal, query:string) {
  const response = await fetch('/api/media?depth=0&where[owner][equals]='+owner+'&'+query, {signal,cache:'no-store'})
  if (!response.ok) throw Error()
  return response.json()
}
const source = (p:Picture) => '/api/media/file/' + encodeURIComponent(p.filename)

function Preview({photo,alt}:{photo:Picture;alt:string}) {
  const [failed,fail] = useState(false)
  return failed ? <button type="button" onClick={()=>fail(false)}>照片加载失败，重试</button> :
    <img loading="lazy" src={source(photo)} alt={alt} onError={()=>fail(true)}/>
}

export function AlbumField({ path, readOnly }: { path:string; readOnly?:boolean }) {
  const { value, setValue } = useField<Frame[]>({ path })
  const { getDataByPath } = useForm()
  const { data, hasSavePermission, uploadStatus, collectionSlug } = useDocumentInfo()
  const moment=collectionSlug==='moments'
  const capacity=moment?12:80
  const { user } = useAuth()
  const owner = relationshipID(data?.owner) ?? user?.id
  const photos = value ?? []
  const ids = photos.map(p => p.id).join(',')
  const [page, setPage] = useState(0)
  const [more, setMore] = useState(false)
  const [library, setLibrary] = useState<Picture[]>([])
  const [images, setImages] = useState<Map<number,Picture>>(new Map())
  const [error, setError] = useState(false)
  const [retry, refresh] = useState(0)
  const [libraryError,setLibraryError] = useState(false)
  useEffect(() => {
    if (!owner) return
    const task = new AbortController()
    setError(false)
    async function update() {
      if (ids) {
        const result = await load(owner!, task.signal, 'limit=80&where[id][in]='+ids)
        if (!task.signal.aborted) setImages(new Map(result.docs.map((p:Picture)=>[p.id,p])))
      }
    }
    update().catch(()=>{if (!task.signal.aborted) setError(true)})
    return () => task.abort()
  },[owner, ids, retry])

  useEffect(() => {
    if (!owner || !page) return
    const task = new AbortController()
    setLibraryError(false)
    setLibrary([])
    setMore(false)
    async function update() {
      const result = await load(owner!, task.signal, 'limit=8&sort=-id&page='+page)
      if (!task.signal.aborted) { setLibrary(result.docs); setMore(result.hasNextPage) }
    }
    update().catch(()=>{if (!task.signal.aborted) setLibraryError(true)})
    return () => task.abort()
  },[owner, page, retry])
  const cover = coverOf(photos)
  // Read live form state for each upload; captions and order can change while a request is in flight.
  function append(id:number) {
    const current = (getDataByPath(path) ?? []) as Frame[]
    if (current.length >= capacity || current.some(p=>p.id===id)) throw Error()
    setValue([...current, {id}])
  }
  function move(index:number, offset:number) {
    const next = photos.slice()
    next.splice(index+offset,0,...next.splice(index,1))
    setValue(next)
  }
  return <fieldset className="albumEdit" disabled={readOnly || !hasSavePermission}>
    <legend>照片 · {photos.length} / {capacity}</legend>
    <p>{moment?'只随时光展示所选图片和图注，不导入日期、地点。移除不删除原图。':'地点和时间仅手填，随相册发布。移除只取消本册引用，不删除文件，也不会收回其他公开页面上的照片。'}</p>
    <PhotoQueue insert={append} scope={moment ? '每条时光' : '每册'} limit={capacity} left={capacity-photos.length}
      available={() => capacity - ((getDataByPath(path) ?? []) as Frame[]).length}/>
    <button type="button" aria-expanded={!!page} onClick={()=>setPage(page ? 0 : 1)}>{page ? '收起图片库' : '从图片库选择'}</button>
    {(error || libraryError) && <button type="button" onClick={()=>refresh(n=>n+1)}>预览读取失败，重试</button>}
    {!!page && <div className="albumLibrary">
      {library.map(p=>{
        const added = photos.some(f=>f.id===p.id)
        return <div key={p.id}><Preview photo={p} alt={p.alt || p.filename}/>
          <button type="button" disabled={added || photos.length>=capacity || uploadStatus==='uploading'} onClick={()=>append(p.id)}>
          {added ? '已添加' : '＋ 添加'}</button></div>
      })}
      <div className="albumActions"><button type="button" disabled={page===1} onClick={()=>setPage(page-1)}>上一页</button> {page} <button type="button" disabled={!more} onClick={()=>setPage(page+1)}>下一页</button></div>
    </div>}
    {photos.map((photo,i)=>{
      const image = images.get(photo.id)
      const change = (patch:Partial<Frame>)=>setValue(photos.map(p=>p===photo ? {...p,...patch} : p))
      return <section key={photo.id} aria-label={'第 '+(i+1)+' 张'}>
        <div>{image && <Preview photo={image} alt={'照片 '+(i+1)}/>}<strong>{i+1} {photo===cover && '· 封面'}</strong></div>
        <div>
          <label>图注<input value={photo.caption ?? ''} maxLength={160} onChange={e=>change({caption:e.target.value})}/></label>
          {!moment&&<><label>地点<input value={photo.place ?? ''} maxLength={80} onChange={e=>change({place:e.target.value})}/></label>
          <label>拍摄时间<input type="datetime-local" value={photo.taken ?? ''} onChange={e=>change({taken:e.target.value})}/></label></>}
        </div>
        <div className="albumActions">
          <button type="button" disabled={!i} onClick={()=>move(i,-1)}>上移</button>
          <button type="button" disabled={i===photos.length-1} onClick={()=>move(i,1)}>下移</button>
          <button type="button" disabled={photo.cover} onClick={()=>setValue(photos.map(p=>({...p,cover:p===photo})))}>设为封面</button>
          <button type="button" onClick={()=>{if(confirm(moment?'仅移除时光配图，保留图片库文件？':'仅从本册移除这张照片和图注？图片库文件会保留。')) setValue(photos.filter(p=>p!==photo))}}>移除</button>
        </div>
      </section>
    })}
  </fieldset>
}
