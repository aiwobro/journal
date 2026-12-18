'use client'

import { useAuth } from '@payloadcms/ui'
import { useRef, useState } from 'react'
import { categories, kinds, ownerSize, pageSize, reasons, states, trend, type Count, type Report } from './storageReport'

function size(bytes: number): string {
  if (bytes < 0) return '−' + size(-bytes)
  const n = bytes < 1024 ? 0 : Math.min(4, Math.floor(Math.log2(bytes) / 10))
  return Number((bytes / 1024 ** n).toFixed(n ? 2 : 0)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][n]
}
const change = (n: number) => (n > 0 ? '+' : '') + size(n)
const when = (ms: number) => new Date(ms).toLocaleString('zh-CN', { hour12: false })
const author = (id: number) => id ? '作者 #' + id : '归属不明'
const amount = (bucket: Count) => bucket.count + ' 项 · ' + size(bucket.bytes)
function keys<T extends object>(obj: T) { return Object.keys(obj) as (keyof T)[] }

function Overview({ report }: { report: Report }) {
  const { at, total, disk, previous, problems } = report
  const growth = trend(report, previous)
  const days = growth && growth.daily > 0 && disk ? Math.max(0, Math.floor((disk.available - disk.reserve) / growth.daily)) : null
  return <>
    <p>统计于 {when(at)} · 快照不随编辑更新。1 分钟内复用，翻页有效期 15 分钟。</p>
    {!!(problems.unsafe || problems.references) && <p className="storage-warning">扫描不完整：跳过 {problems.unsafe || 0} 个不安全文件或目录，{problems.references || 0} 处引用无法解析。统计仅供排查，不能据此清理。</p>}
    {!!problems.links && <p className="storage-warning">有 {problems.links} 处作品关联无法核实，未沿这些关联推算使用情况。</p>}
    <div className="storage-grid storage-overview">
      <div>网站数据（已计入）<strong>{size(total)}</strong>数据库及媒体文件大小，不含程序、日志、备份及内存缓存。</div>
      <div>所在磁盘可用（全机共享）<strong>{disk ? size(disk.available) : '未知'}</strong>
        {disk ? <>需保留 {size(disk.reserve)}，超出余量 {size(Math.max(0, disk.available - disk.reserve))}</> : '无法读取磁盘余量。'}</div>
    </div>
    {disk && <p className={disk.video ? '' : 'storage-warning'}>{disk.video ? '空间正常' : '低空间预警'} · 按上传前空间门槛，图片{disk.photo ? '充足' : '不足'}、音频{disk.audio ? '充足' : '不足'}、视频{disk.video ? '充足' : '不足'}（分别需高于余量 64 / 128 / 300 MiB，仍受文件和配额限制）。</p>}
    <p>{growth && previous ? <>较 {when(previous.at)} 变化 {change(growth.delta)}，平均每天 {change(growth.daily)}。
      {days !== null && <>若保持该增速，约 {days} 天到安全余量（不含其他业务变化）。</>}</> : '趋势数据不足：需本次运行期间至少两次间隔满 24 小时的完整统计。'}</p>
    <details><summary>容量构成与变化</summary>
      {keys(categories).map(k => {
        const bucket = report.categories[k] ?? { bytes: 0, count: 0 }
        if (!bucket.count && !previous?.categories[k]) return null
        return <p key={k}>{categories[k]} · {bucket.count} 个文件 · {size(bucket.bytes)} · {total ? (100 * bucket.bytes / total).toFixed(1) : 0}%
          {previous && ' · ' + change(bucket.bytes - (previous.categories[k]?.bytes ?? 0))}
          <progress aria-label={categories[k] + '占比'} value={bucket.bytes} max={total || 1} /></p>
      })}
    </details>
  </>
}

const initial = { page: 1, authors: 1, state: '', kind: '', owner: '' }
type Filter = typeof initial
export function StoragePanel() {
  const { user } = useAuth()
  const [report, setReport] = useState<Report>()
  const [filter, setFilter] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const results = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLDivElement>(null)
  if (user?.role !== 'admin') return null

  async function load(next: Filter, start = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const query = new URLSearchParams({ ...next, at: String(report?.at || 0), page: String(next.page), authors: String(next.authors) })
      const res = await fetch('/studio-storage?' + query, { cache: 'no-store', ...(start ? {
        method: 'POST', headers: { 'X-Storage-Scan': '1' },
      } : {}) })
      if (!res.ok) throw res.status
      setReport(await res.json())
      setFilter(next)
      if (!start && next.authors === filter.authors) {
        requestAnimationFrame(() => results.current?.scrollIntoView({ block: 'start' }))
      }
    } catch (status) {
      if (status instanceof TypeError && report && !start) {
        setError('网络连接失败，仍显示上次结果，筛选未更新。请联网后重试。')
      } else {
        setReport(undefined)
        setError(status === 409 ? '快照已过期，请重新统计。' : '数据可能正在变化或暂时无法完整读取，请一分钟后再试。')
      }
      requestAnimationFrame(() => message.current?.scrollIntoView({ block: 'center' }))
    } finally { setBusy(false) }
  }
  function select(update: Partial<Filter>) { void load({ ...filter, page: 1, ...update }) }
  function pages(key: 'authors' | 'page', count: number, limit: number) {
    if (count <= limit) return null
    const page = filter[key]
    return <div className="storage-tools">
      <button disabled={busy || page <= 1} onClick={() => load({ ...filter, [key]: page - 1 })}>上一页</button>
      第 {page} / {Math.ceil(count / limit)} 页
      <button disabled={busy || page * limit >= count} onClick={() => load({ ...filter, [key]: page + 1 })}>下一页</button>
    </div>
  }
  return <details className="storage-panel">
    <summary>媒体与存储 · 管理员</summary>
    <p>只读统计，不修改文件或作品。仅点击按钮时扫描。</p>
    <button disabled={busy} onClick={() => load(initial, true)}>{busy ? '正在读取…' : report ? '重新统计' : '开始统计'}</button>
    <div ref={message}>{error && <p role="alert">{error}</p>}</div>
    {report && <>
      <Overview report={report} />
      <details><summary>按作者查看 · {report.ownerCount} 组</summary>
        <div className="storage-grid">{report.owners.map(o => <div key={o.id}>
          <strong>{author(o.id)} · {size(o.total)}</strong>
          {keys(o.groups).map(k => <div key={k}>{kinds[k]} {amount(o.groups[k]!)}</div>)}
          <p>其中原片 {size(o.original)}，处理中 {size(o.pending)}</p>
          <button disabled={busy} onClick={() => select({ owner: String(o.id) })}>筛选此组</button>
        </div>)}</div>
        {pages('authors', report.ownerCount, ownerSize)}
      </details>
      <h3>引用与清理候选 · 只读报告</h3>
      <p>音视频按整组计，含衍生文件。容量不代表可释放空间。本机草稿、未保存编辑或续传可能仍在使用；请勿据此删除。</p>
      {keys(states).map(s => <p key={s}>{states[s]} · {amount(report.states[s] ?? { count: 0, bytes: 0 })}</p>)}
      {keys(report.reasons).map(r => <div key={r}>{reasons[r]} · {amount(report.reasons[r]!)}</div>)}
      <div className="storage-tools" ref={results} style={{ scrollMarginTop: '5rem' }}>
        <select disabled={busy} aria-label="媒体类型" value={filter.kind} onChange={e => select({ kind: e.target.value })}>
          <option value="">全部类型</option>{keys(kinds).map(k => <option key={k} value={k}>{kinds[k]}</option>)}
        </select>
        <select disabled={busy} aria-label="引用状态" value={filter.state} onChange={e => select({ state: e.target.value })}>
          <option value="">全部状态</option>{keys(states).map(s => <option key={s} value={s}>{states[s]}</option>)}
        </select>
        {filter.owner && <button disabled={busy} onClick={() => select({ owner: '' })}>{author(Number(filter.owner))} · 取消筛选</button>}
      </div>
      <p>共 {report.matches} 项，按容量从大到小。编号为图片登记号或脱敏标识。</p>
      {report.rows.map(row => <div className="storage-item" key={row.kind + row.label}>
        <b>{kinds[row.kind]} #{row.label} · {size(row.bytes)}</b> · {author(row.owner)}
        <div>{states[row.state]}{row.reason && ' · ' + reasons[row.reason]}</div>
        {!!row.flags && <div>{[row.flags & 1 && '发布', row.flags & 2 && '草稿', row.flags & 4 && '历史'].filter(Boolean).join(' / ')}
          {row.works > 1 && ' · ' + row.works + ' 个当前作品共享（含关联）'}</div>}
        {!!row.updated && <small>文件更新 {when(row.updated)}</small>}
      </div>)}
      {pages('page', report.matches, pageSize)}
    </>}
  </details>
}
