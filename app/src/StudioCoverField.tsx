'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth, useDocumentInfo, useField, useForm } from '@payloadcms/ui'
import { inlineImageIDs, postPhotoLimit, relationshipID } from './access'
import { PhotoQueue } from './PhotoQueue'
import { Glyph } from './StudioIcons'

type Photo = { id: number; filename: string; alt?: string }
export const thumb = (photo: Photo) => '/api/media/file/' + encodeURIComponent(photo.filename) + '?studio=thumb'

// Never use a URL or a populated media object supplied inside the document.
export function usePictures(owner: number | null, ids = '', page = 0) {
  const query = owner && (ids || page) ? '/api/media?depth=0&sort=-createdAt&select[filename]=true&select[alt]=true' +
    '&where[owner][equals]=' + owner + (ids ? '&limit=' + postPhotoLimit + '&where[id][in]=' + ids : '&limit=9&page=' + page) : ''
  const [result, setResult] = useState<{query: string; docs: Photo[]; hasNextPage?: boolean; error?: boolean}>()
  useEffect(() => {
    if (!query) return
    const task = new AbortController()
    fetch(query, { signal: task.signal, cache: 'no-store' }).then(async res => {
      if (!res.ok) throw Error()
      const { docs, hasNextPage } = await res.json()
      if (!task.signal.aborted) setResult({ query, docs: docs.filter((p: Photo) => p.filename), hasNextPage })
    }).catch(() => { if (!task.signal.aborted) setResult({ query, docs: [], error: true }) })
    return () => task.abort()
  }, [query])
  return result?.query === query ? result : undefined
}

function Library({ owner, pick }: { owner: number; pick: (id: number) => void }) {
  const [page, setPage] = useState(1)
  const result = usePictures(owner, '', page)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (result && list.current?.contains(document.activeElement)) {
      list.current.querySelector('button')?.focus()
    }
  }, [result])
  const { uploadStatus } = useDocumentInfo()
  return <div className="sw-picker" ref={list} tabIndex={-1}>
    {!result ? <p role="status">正在读取图片库…</p> : <><div>{result.docs.map((photo, i) => <button type="button" key={photo.id} onClick={() => pick(photo.id)}
      disabled={uploadStatus === 'uploading'}><img src={thumb(photo)} alt={photo.alt || `选用图片 ${i+1}`}/></button>)}</div>
    {result.error ? '图片库暂不可用，请重新打开。' : !result.docs.length && '还没有图片，可直接上传。'}
    {page > 1 && <button type="button" onClick={() => { list.current?.focus(); setPage(page-1) }}>上一页</button>}
    {result.hasNextPage && <button type="button" onClick={() => { list.current?.focus(); setPage(page+1) }}>下一页</button>}</>}
  </div>
}

export function StudioCoverField({path, readOnly}: {path: string; readOnly?: boolean}) {
  const { value, setValue, showError, errorMessage } = useField<number | null>({ path })
  const { data, hasSavePermission, uploadStatus } = useDocumentInfo()
  const { getDataByPath } = useForm()
  const { user } = useAuth()
  const owner = relationshipID(data?.owner ?? user?.id)
  const id = relationshipID(value)
  const [open, setOpen] = useState(false)
  const result = usePictures(owner, id ? String(id) : '')
  const picture = result?.docs.find(p => p.id === id)
  const room = () => postPhotoLimit - (inlineImageIDs(getDataByPath('body'))?.size ?? postPhotoLimit)
  const pick = (next: number | null) => { setValue(next); setOpen(false) }
  return <section className="sw-write-cover" aria-label="封面图片">
    {picture ? <img src={thumb(picture)} alt={picture.alt || '手记封面'}/> : id && <small>{result ? '封面暂不可用' : '读取封面…'}</small>}
    {owner && !readOnly && hasSavePermission && <div className="sw-cover-actions">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Glyph name="image" size={17}/>
        {open ? '收起图片库' : id ? '更换封面' : '添加封面'}</button>
      <PhotoQueue scope="封面" limit={1} left={1} available={room} insert={pick}/>
      {id && <button type="button" disabled={uploadStatus === 'uploading'} title="仅移除本篇关联，不删除图片" onClick={() => pick(null)}>移除封面</button>}
    </div>}
    {open && owner && <Library owner={owner} pick={pick}/>}
    {showError && <div role="alert">{errorMessage}</div>}
  </section>
}
