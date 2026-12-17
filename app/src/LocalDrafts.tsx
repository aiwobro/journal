'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { draftContent, draftText, lifetime, restoreFields } from './localDraft'
import { loadDrafts, removeDraft, setDrafts, storeDraft, type LocalDraft } from './draftStorage'

type Props = {
  account: string; writer: number; post: number | null; server?: Record<string, unknown>
  title: unknown; body: unknown; category: unknown; cover: unknown; soundtrack: unknown
  dirty: boolean; busy: boolean; conflict: boolean; offline: boolean
}

const format = (time: number) => new Date(time).toLocaleString('zh-CN', { month: 'numeric',
  day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const warning = '本机保存失败，请勿关闭页面。请检查浏览器存储权限、剩余空间或草稿数量。'

export function LocalDrafts(props: Props) {
  const { account, post, dirty, busy, conflict, offline, server, title, category, body, cover, soundtrack } = props
  const revision = typeof server?.updatedAt === 'string' ? server.updatedAt : null
  const [generation, setGeneration] = useState<string>()
  const [entries, setEntries] = useState<LocalDraft[]>([])
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState(false)
  const [pending, setPending] = useState(false)
  const [changing, setChanging] = useState(false)
  const [retry, setRetry] = useState(0)
  const active = useRef<LocalDraft | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const key = useRef('')
  const version = useRef(0)
  const sequence = useRef(0)
  const queued = useRef<(() => void) | null>(null)
  const deadline = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++sequence.current
    try {
      const result = await loadDrafts(account)
      if (turn !== sequence.current) return
      if (!result.generation) setFailure(false)
      setEntries(result.drafts)
      setGeneration(result.generation)
      setReady(true)
    } catch { setFailure(true) }
  }, [account])

  useEffect(() => {
    void refresh()
    try {
      channel.current = new BroadcastChannel('shanwai-draft-preference')
      channel.current.onmessage = () => void refresh()
    } catch { /* Foreground refresh and transactional checks still apply. */ }
    const flush = () => queued.current?.()
    const visibility = () => {
      if (document.hidden) flush()
      else void refresh()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', flush)
    return () => {
      channel.current?.close()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', visibility)
      flush()
      sequence.current++
    }
  }, [refresh])

  useEffect(() => {
    if (!entries.length) return
    const expires = Math.min(...entries.map(row => row.expires))
    const timer = window.setTimeout(() => {
      setEntries(list => list.filter(row => row.expires > Date.now()))
      void refresh()
    }, Math.max(0, expires - Date.now()))
    return () => window.clearTimeout(timer)
  }, [entries, refresh])

  // One slot per editing session, not per post: two tabs must not overwrite
  // one another, and multiple never-created posts have no server ID yet.
  useEffect(() => {
    if (!generation) {
      queued.current = null
      active.current = null
      deadline.current = 0
      version.current++
      setPending(false)
      return
    }
    if (!dirty && !conflict) {
      queued.current?.()
      const row = active.current
      if (!row || !revision || revision === row.revision || busy) return
      // A form can clear "modified" before parsing a failed response. Only
      // retire this session's exact snapshot after a matching server echo.
      try {
        if (JSON.stringify(draftContent(server ?? {})) !== JSON.stringify(row.content)) return
      } catch { return }
      active.current = null
      const ticket = ++version.current
      setPending(false)
      void removeDraft(account, generation, row.key, row.saved).then(() => {
        if (ticket === version.current) void refresh()
      }, () => setFailure(true))
      return
    }
    const ticket = ++version.current
    setPending(true)
    if (!deadline.current) deadline.current = Date.now() + 1800
    const save = async () => {
      try {
        if (!key.current) key.current = account + '/' + crypto.randomUUID()
        const saved = Date.now()
        const row = { key: key.current, account, post, revision, saved, expires: saved + lifetime,
          content: draftContent({ title, category, body, cover, soundtrack }) }
        active.current = row
        await storeDraft(row, generation)
        if (version.current !== ticket) return
        sequence.current++
        setEntries(list => [row, ...list.filter(item => item.key !== row.key)])
        setFailure(false)
      } catch {
        if (version.current === ticket) setFailure(true)
      } finally {
        if (version.current === ticket) setPending(false)
      }
    }
    const flush = () => {
      if (queued.current !== flush) return
      queued.current = null
      deadline.current = 0
      void save()
    }
    queued.current = flush
    const timer = window.setTimeout(flush, Math.min(400, Math.max(0, deadline.current - Date.now())))
    return () => window.clearTimeout(timer)
  }, [account, post, generation, dirty, conflict, title, category, body, cover, soundtrack, revision, busy, server, refresh, retry])

  async function toggle() {
    if (changing) return
    if (generation && !window.confirm('关闭并清除此账号在本浏览器的全部本机草稿？未同步的内容将无法从本机找回。服务器内容不受影响。')) return
    setChanging(true)
    try {
      const enabled = await setDrafts(account, !generation)
      if (!enabled) {
        sequence.current++
        version.current++
        queued.current = null
        active.current = null
        setEntries([])
        setGeneration(undefined)
        setOpen(false)
      }
      channel.current?.postMessage('refresh')
      setFailure(false)
      await refresh()
    } catch { setFailure(true) }
    finally { setChanging(false) }
  }

  const current = entries.find(row => row.key === key.current)
  const saved = !pending && !failure && current && current.expires > Date.now()
  const state = conflict ? '版本冲突' : !post ? '新手记请先保存草稿' :
    dirty || pending || current ? '尚未确认同步' : busy ? '正在保存' :
      revision ? '已同步服务器' : '尚未保存'
  return <div className="local-drafts">
    <div className="draft-status">
      <span role="status">{state}{saved ? ' · 已存本机 ' + format(current.saved) :
        pending ? ' · 正在保存到本机' : ''}</span>
      <button type="button" aria-expanded={open} onClick={() => {
        setOpen(!open)
        if (!open) void refresh()
      }}>本机草稿{generation ? '（' + entries.length + '）' : ' · 未开启'}</button>
    </div>
    {failure && <div role="alert">{generation ? warning : '无法访问本机草稿，请检查浏览器存储权限。'}
      {generation && (dirty || conflict) && <button type="button" disabled={pending}
        onClick={() => setRetry(n => n + 1)}>重试本机保存</button>}
    </div>}
    {open && <div className="draft-panel">
      <p>仅限本人手记，在本浏览器明文保存，7 天后过期，重新打开编辑页时清理。共用设备请勿开启，清理浏览器或系统回收空间可能导致丢失。</p>
      <p>保存标题、正文、栏目和已上传的媒体编号，不含阅读密码、链接目标和原文件。分享密钥等会被隐藏，请勿在正文填写凭据。每份最多 1 MiB，最多 20 份。</p>
      <button type="button" disabled={!ready || changing} onClick={toggle}>
        {generation ? '关闭并清空本机草稿' : '在此设备开启'}</button>
      {generation && <>
        <p>恢复只会新建私密草稿，不会改动当前手记。可在任一手记编辑页查看此账号的本机草稿。</p>
        {entries.map(row => <Recovery key={row.key + ':' + row.saved} row={row} generation={generation}
          writer={props.writer} offline={offline} refresh={refresh} editing={row.key === key.current && (dirty || pending)}
          newer={!!row.post && row.post === post && row.revision !== revision} />)}
      </>}
    </div>}
  </div>
}

function Recovery({ row, generation, writer, offline, refresh, editing, newer }: {
  row: LocalDraft; generation: string; writer: number; offline: boolean
  refresh: () => Promise<void>; editing: boolean; newer: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [copy, setCopy] = useState<number>()
  const { key, saved, content } = row
  async function act(restore: boolean) {
    if (working || (!restore && !window.confirm('仅丢弃这份本机草稿？服务器上的手记不受影响。'))) return
    setWorking(true)
    try {
      if (!restore) {
        await removeDraft(row.account, generation, key, saved)
        await refresh()
        return
      }
      const latest = await loadDrafts(row.account)
      const local = latest.drafts.find(d => d.key === key && d.saved === saved)
      if (!local || latest.generation !== generation) {
        setMessage('本机草稿已变更或过期，请重新查看。')
        await refresh()
        return
      }
      const res = await fetch('/api/posts?draft=true&depth=0', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Writer': String(writer),
          ...(local.post ? { 'X-Copy-Post': String(local.post) } : {}) },
        body: JSON.stringify(restoreFields(local.content)), signal: AbortSignal.timeout(30000),
      })
      if (!res.ok) throw Error()
      const { doc } = await res.json()
      if (!Number.isSafeInteger(doc.id) || doc._status !== 'draft' || doc.visibility !== 'private' || doc.owner !== writer) throw Error()
      setCopy(doc.id)
      setMessage(local.content.soundtrack && !doc.soundtrack ? '配乐已失效，正文已恢复。' : '已另存，确认后可丢弃本机草稿。')
    } catch {
      setMessage(restore ? '恢复未确认，请先检查手记列表和登录账号。也可复制下方文字。' : '清除未确认，请重新查看。')
    } finally { setWorking(false) }
  }
  return <div className="draft-row">
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {content.title || '未命名手记'} · {format(saved)}{newer ? ' · 服务器版本已变化' : ''}
    </button>
    {expanded && <>
      <textarea readOnly aria-label="本机草稿文字预览" rows={5} value={draftText(content)} onFocus={e => e.target.select()} />
      {!copy && <button type="button" disabled={working || offline} onClick={() => act(true)}>恢复为私密新草稿</button>}
      {copy && <a href={'/admin/collections/posts/' + copy} target="_blank" rel="noopener">打开恢复的草稿</a>}
      {!editing && <button type="button" disabled={working} onClick={() => act(false)}>丢弃这份本机草稿</button>}
      <span role="status">{message}</span>
    </>}
  </div>
}
