'use client'

import { useRouter } from 'next/navigation'
import { type ReactNode, useRef, useTransition } from 'react'
import { Glyph } from './StudioIcons'
import { categories, editions, listPath, lists, privacy, reviews, type ListQuery, type ListSlug } from './studioLists'

type Props = {
  slug: ListSlug
  query: ListQuery
  navigation: ReactNode
  children: ReactNode
  pages: number
  total: number
  pending?: number
}

export function StudioFilters({ slug, query: q, navigation, children, pages, total, pending }: Props) {
  const router = useRouter()
  const results = useRef<HTMLDivElement>(null)
  const [busy, start] = useTransition()
  const title = lists[slug][0]
  const sortKey = q.inbox ? 'createdAt' : 'updatedAt'
  function change(patch: Partial<ListQuery>, scroll = false) {
    const next = { ...q, page: 1, ...patch }
    const params = new URLSearchParams()
    for (const key of ['state', 'category', 'visibility', 'owner', 'search'] as const) {
      if (next[key]) params.set(key, next[key])
    }
    if (next.page > 1) params.set('page', String(next.page))
    if (next.sort === 'asc') params.set('sort', sortKey)
    params.set('layout', next.grid ? 'grid' : 'list')
    if (scroll) {
      results.current?.focus({ preventScroll: true })
      results.current?.scrollIntoView({ block: 'start' })
    }
    start(() => router.push(listPath(slug) + '?' + params, { scroll: false }))
  }
  const tabs = q.inbox ? reviews : editions
  const filtered = q.search || q.state || q.category || q.visibility || q.owner
  const hint = q.inbox ? '昵称或内容' : slug === 'media' ? '图片说明' : slug === 'music' ? '曲名或作者' : title + '标题'
  return (
    <div aria-busy={busy}>
      {slug !== 'media' && navigation}
      <div className="sw-tabs">
        {slug === 'media' ? (
          navigation
        ) : (
          <div className="sw-states" role="group" aria-label={q.inbox ? '审核状态' : '发布状态'}>
            {Object.entries({ '': '全部', ...tabs }).map(([value, label]) => (
              <button key={value} aria-pressed={q.state === value} onClick={() => change({ state: value })}>
                {label}
                {value === 'pending' && ` ${pending ?? '–'}`}
              </button>
            ))}
          </div>
        )}
        <div className="sw-layout" role="group" aria-label="切换布局">
          <button aria-label="列表" aria-pressed={!q.grid} onClick={() => change({ grid: false, page: q.page })}>
            <Glyph name="list" />
          </button>
          <button aria-label="卡片" aria-pressed={q.grid} onClick={() => change({ grid: true, page: q.page })}>
            <Glyph name="grid" />
          </button>
        </div>
      </div>
      <form
        role="search"
        className="sw-tools"
        onSubmit={(e) => {
          e.preventDefault()
          change({ search: String(new FormData(e.currentTarget).get('search') ?? '').trim() })
        }}
      >
        <div className="sw-search">
          <button aria-label="搜索">
            <Glyph name="search" />
          </button>
          <input
            key={slug + ':' + q.search}
            name="search"
            type="search"
            maxLength={100}
            aria-label={'搜索' + title}
            placeholder={'搜索' + hint + '…'}
            defaultValue={q.search}
          />
        </div>
        {slug === 'posts' && (
          <select aria-label="栏目" value={q.category} onChange={(e) => change({ category: e.target.value })}>
            <option value="">全部栏目</option>
            {Object.entries(categories).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        {q.work && (
          <select aria-label="阅读权限" value={q.visibility} onChange={(e) => change({ visibility: e.target.value })}>
            <option value="">全部权限</option>
            {Object.entries(privacy).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        <select aria-label="时间排序" value={q.sort} onChange={(e) => change({ sort: e.target.value })}>
          <option value="desc">{q.inbox ? '最新收到' : '最近更新'}</option>
          <option value="asc">{q.inbox ? '最早收到' : '最早更新'}</option>
        </select>
      </form>
      <div className="sw-results" role="status" ref={results} tabIndex={-1}>
        {busy ? '正在加载…' : `共 ${total} 项`}
        {q.owner && ' · 作者 #' + q.owner}
        {filtered && (
          <button onClick={() => change({ search: '', category: '', visibility: '', owner: '', state: '' })}>
            清除筛选
          </button>
        )}
      </div>
      {total && q.page <= pages ? (
        children
      ) : (
        <div className="sw-blank">
          <Glyph name={lists[slug][2]} size={32} />
          <p>
            {q.page > pages && q.page > 1 ? '这一页没有内容' : filtered ? '没有匹配的内容，试试其他条件。' : '暂无内容'}
          </p>
          {q.page > 1 && <button onClick={() => change({}, true)}>回到第一页</button>}
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="分页" className="sw-pages">
          <button disabled={q.page <= 1} onClick={() => change({ page: q.page - 1 }, true)}>
            上一页
          </button>
          {q.page} / {pages}
          <button disabled={q.page >= pages} onClick={() => change({ page: q.page + 1 }, true)}>
            下一页
          </button>
        </nav>
      )}
    </div>
  )
}
