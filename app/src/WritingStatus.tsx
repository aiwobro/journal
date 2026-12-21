'use client'

import { LeaveWithoutSaving, useAuth, useDocumentInfo, useForm, useFormBackgroundProcessing, useFormFields,
  useFormModified, useFormProcessing, toast } from '@payloadcms/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { relationshipID } from './access'
import { conflictMessage } from './writing'
import { draftAccount } from './localDraft'
import { LocalDrafts } from './LocalDrafts'

function copyFields(values: Record<string, unknown>) {
  return {
    title: values.title, body: values.body, category: values.category,
    cover: relationshipID(values.cover), soundtrack: relationshipID(values.soundtrack),
  }
}

export function WritingStatus() {
  const { id } = useDocumentInfo()
  return <><LeaveWithoutSaving /><SaveNotice key={id} /></>
}

function SaveNotice() {
  const { id, data, uploadStatus, collectionSlug, hasSavePermission, mostRecentVersionIsAutosaved, hasPublishedDoc, unpublishedVersionCount } = useDocumentInfo()
  const { user } = useAuth()
  const { submit, getData } = useForm()
  const modified = useFormModified()
  const foreground = useFormProcessing()
  const background = useFormBackgroundProcessing()
  const issue = useFormFields(([fields]) => fields.updatedAt?.errorMessage)
  const title = useFormFields(([fields]) => fields.title?.value)
  const album = collectionSlug === 'albums'
  const body = useFormFields(([fields]) => fields[album ? 'photos' : 'body']?.value)
  const [conflict, setConflict] = useState(false)
  const [offline, setOffline] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [failed, setFailed] = useState(false)
  // The existing reconnect/idle retry uses Form.submit directly. Payload's Autosave
  // component only updates its own version flag for requests it submits itself.
  const [autoResult, setAutoResult] = useState<boolean>()
  useEffect(() => {
    if (background) setAutoResult(undefined)
    else if (foreground && !retrying) setAutoResult(false)
  }, [foreground, background, retrying])
  const category = useFormFields(([fields]) => fields.category?.value)
  const cover = useFormFields(([fields]) => fields.cover?.value)
  const soundtrack = useFormFields(([fields]) => fields.soundtrack?.value)
  const [savedCopy, setCopy] = useState<{ id: number; snapshot: string; missingTrack: boolean }>()
  const snapshot = conflict ? JSON.stringify(copyFields({title, body, category, cover, soundtrack})) : ''
  const copy = savedCopy?.snapshot === snapshot
  const isOwner = collectionSlug === 'posts' && relationshipID(data?.owner) === user?.id
  const [copying, setCopying] = useState(false)
  const busy = foreground || background || retrying || uploadStatus === 'uploading'
  const tried = useRef(false)
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine)
    update()
    window.addEventListener('offline', update)
    window.addEventListener('online', update)
    return () => {
      window.removeEventListener('offline', update)
      window.removeEventListener('online', update)
    }
  }, [])
  useEffect(() => {
    if (issue === conflictMessage) setConflict(true)
  }, [issue])
  useEffect(() => {
    if (!modified || offline) {
      tried.current = false
      setFailed(false)
    }
  }, [modified, offline])
  useEffect(() => {
    if (copy || (!modified && !conflict && uploadStatus !== 'uploading')) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [modified, conflict, copy, uploadStatus])

  // Payload normally autosaves after 1.8s. Retry only an idle, still-dirty
  // existing draft, once per outage. Never replay a publish or a creation.
  const retry = useCallback(async () => {
    if (!id || busy || offline || conflict || !modified) return
    tried.current = true
    setRetrying(true)
    try {
      const result = await submit({
        action: '/api/' + collectionSlug + '/' + id + '?draft=true&autosave=true&depth=0',
        method: 'PATCH', overrides: { _status: 'draft' }, skipValidation: true,
        disableSuccessStatus: true, acceptValues: { overrideLocalChanges: false },
      })
      setAutoResult(result?.res?.ok === true)
      setFailed(!result?.res?.ok)
    } catch { setFailed(true) }
    finally { setRetrying(false) }
  }, [id, busy, offline, conflict, modified, submit, collectionSlug])
  useEffect(() => {
    if (!modified || !id || busy || offline || conflict || issue || tried.current) return
    const timer = setTimeout(() => void retry(), 4500)
    return () => clearTimeout(timer)
  }, [modified, id, busy, offline, conflict, issue, title, body, cover, category, soundtrack, retry])

  async function saveCopy() {
    if (copying || copy || offline || busy) return
    setCopying(true)
    try {
      const values = copyFields(getData())
      const submitted = JSON.stringify(values)
      const res = await fetch('/api/posts?draft=true&depth=0', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Writer': String(user?.id), 'X-Copy-Post': String(id) },
        body: JSON.stringify({
          ...values, title: ('副本 · ' + (values.title || '未命名手记')).slice(0,160),
          visibility: 'private', _status: 'draft',
        }),
      })
      if (!res.ok) throw new Error()
      const { doc } = await res.json()
      setCopy({ id: doc.id, snapshot: submitted, missingTrack: !!values.soundtrack && doc.soundtrack !== values.soundtrack })
    } catch { toast.error('副本保存未确认，请保留本页并查看手记列表。') }
    finally { setCopying(false) }
  }

  const account = draftAccount(user)
  const [firstAccount, setFirstAccount] = useState(account)
  useEffect(() => { if (!firstAccount && account) setFirstAccount(account) }, [account, firstAccount])
  const local = account && user && firstAccount === account && hasSavePermission &&
    collectionSlug === 'posts' && (isOwner || (!id && !data?.owner)) ?
    <LocalDrafts key={account} account={account} writer={Number(user.id)} post={relationshipID(id)} server={data}
      title={title} category={category} body={body} cover={cover} soundtrack={soundtrack}
      dirty={modified || failed || !!issue} busy={busy} conflict={conflict} offline={offline} /> : null

  const marker = useRef<HTMLSpanElement>(null)
  const [slot, setSlot] = useState<Element | null>(null)
  useEffect(() => { setSlot(marker.current?.closest('form')?.querySelector('.sw-sync') ?? null) }, [])
  const status = conflict ? '版本冲突' : offline ? '离线' : uploadStatus === 'uploading' ? '上传中' :
    busy ? '正在保存' : issue || (failed && modified) ? '保存未确认' : modified ? '未保存修改' :
      !id ? '尚未保存' : (autoResult ?? mostRecentVersionIsAutosaved) ? '已自动保存' : '已存服务器'
  return <><span ref={marker} hidden/>{slot && createPortal(
    <span data-warn={conflict || offline || !!issue || failed}>{status}
      {hasPublishedDoc && (modified || data?._status === 'draft' || unpublishedVersionCount > 0) && <small> · 另有草稿</small>}
    </span>, slot)}{local}{!local && !id && hasSavePermission && !offline &&
    <div className="writing-notice" role="status">新建内容请先保存草稿，之后会自动保存。</div>}{conflict ? <div role="alert" className="writing-notice">
    <strong>发现更新，未覆盖新版</strong>
    <span>{copy ? (savedCopy.missingTrack ? '正文已另存。' : '修改已另存。请打开副本继续写作。') :
      savedCopy ? '另存后又有修改，尚未保存。请再次另存。' : isOwner ?
      '当前修改仍在本页。请先保留副本，再对照新版。' : '请先复制本页修改，再对照作者的新版。'}</span>
    {savedCopy?.missingTrack && <span>配乐已失效，未写入副本，请打开副本重新选择。</span>}
    {!copy && isOwner &&
      <button type="button" disabled={copying || busy || offline} onClick={saveCopy}>另存为新草稿</button>}
    {savedCopy && <a href={'/admin/collections/posts/' + savedCopy.id} target="_blank" rel="noopener">打开已保存的副本</a>}
    <a href={'/admin/collections/' + collectionSlug + '/' + id} target="_blank" rel="noopener">查看新版</a>
  </div> : (offline || retrying || (failed && modified)) ? <div className="writing-notice" role="status">
    {offline ? '当前离线，请勿关闭页面。' + (id ? '联网后会尝试保存草稿。' : '联网后请先保存新草稿。') :
      retrying ? '正在重新保存草稿…' : <>草稿尚未确认保存，请勿关闭页面。
        <button type="button" disabled={busy} onClick={retry}>重试保存</button></>}
  </div> : null}</>
}

// Payload's default unpublish request sends only _status, without the base revision.
export function Unpublish() {
  const { id, collectionSlug, hasPublishedDoc, hasPublishPermission, data, uploadStatus,
    setHasPublishedDoc, setUnpublishedVersionCount, setMostRecentVersionIsAutosaved } = useDocumentInfo()
  const modified = useFormModified()
  const busy = useFormBackgroundProcessing()
  const { submit } = useForm()
  if (!id || !hasPublishedDoc || !hasPublishPermission) return null
  async function withdraw() {
    if (!window.confirm(collectionSlug === 'moments' ? '撤回后，这段时光、照片和足迹中的关联将停止对访客展示。继续吗？' : collectionSlug === 'places' || collectionSlug === 'trips' ? '撤回后，访客将无法继续读取，相关足迹和路线也会从地图移除。继续吗？' : collectionSlug === 'videos' ? '撤回后，视频和封面将停止接受新请求，引用它的手记不再展示此片。继续吗？' : collectionSlug === 'music' ? '撤回后，访客将不能继续请求音乐，手记和相册也不再展示这首配乐。继续吗？' : collectionSlug === 'albums' ? '撤回后，本相册及其照片链接将停止访问，其他手记和相册不受影响。继续吗？' : '撤稿后，访客将无法阅读这篇手记或访问文中的照片。继续吗？')) return
    const result = await submit({
      method: 'PATCH', action: '/api/' + collectionSlug + '/' + id + '?depth=0',
      overrides: { _status: 'draft', updatedAt: data?.updatedAt }, skipValidation: true,
    })
    if (result?.res?.ok) {
      setHasPublishedDoc(false)
      setUnpublishedVersionCount(1)
      setMostRecentVersionIsAutosaved(false)
    }
  }
  return <button className="withdraw" type="button" onClick={withdraw}
    disabled={modified || busy || uploadStatus === 'uploading'}>撤回发布</button>
}
