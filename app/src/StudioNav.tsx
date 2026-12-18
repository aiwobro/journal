'use client'

import { Link, Logout, useAuth, useNav, useTheme } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import type { VisibleEntities } from 'payload'
import { Brand, Glyph, type StudioSymbol } from './StudioIcons'

type Entry = [VisibleEntities['collections'][number], string, StudioSymbol]
const groups: [string, Entry[]][] = [
  [
    '内容创作',
    [
      ['posts', '手记', 'book'],
      ['albums', '摄影相册', 'image'],
      ['music', '音乐', 'music'],
      ['videos', '视频', 'video'],
    ],
  ],
  [
    '生活记录',
    [
      ['moments', '时光', 'clock'],
      ['places', '地点', 'place'],
      ['trips', '旅程', 'map'],
    ],
  ],
  [
    '互动管理',
    [
      ['comments', '评论审核', 'chat'],
      ['letters', '留言审核', 'mail'],
    ],
  ],
  [
    '资源管理',
    [
      ['media', '图片库', 'folder'],
      ['users', '成员管理', 'user'],
    ],
  ],
]

function Appearance() {
  const { theme, setTheme } = useTheme()
  const light = theme === 'light'
  const label = light ? '切换深色外观' : '切换浅色外观'
  return (
    <button type="button" aria-label={label} title={label} onClick={() => setTheme(light ? 'dark' : 'light')}>
      <Glyph name={light ? 'moon' : 'sun'} />
    </button>
  )
}

export function StudioAvatar() {
  const { user } = useAuth()
  const name = typeof user?.name === 'string' ? user.name.trim() : ''
  return (
    <span className="sw-avatar" aria-hidden="true">
      {Array.from(name)[0] || <Glyph name="user" />}
    </span>
  )
}

export function StudioActions() {
  const path = usePathname()
  if (/^\/admin\/collections\/[^/]+$/.test(path)) return <div className="sw-actions"><Appearance /></div>
  if (path !== '/admin') return null
  return (
    <div className="sw-actions">
      <Link prefetch={false} href="/admin/collections/posts" aria-label="前往手记列表搜索">
        <Glyph name="search" size={17} />
        <span>查找手记</span>
      </Link>
      <Appearance />
      <a href="#studio-inbox" aria-label="待处理">
        <Glyph name="chat" />
      </a>
    </div>
  )
}

// Preserve Payload's nav state, responsive grid, keyboard isolation and normal logout route.
export function StudioNav({ visibleEntities }: { visibleEntities: VisibleEntities }) {
  const { hydrated, navOpen, navRef, shouldAnimate, setNavOpen } = useNav()
  const { user } = useAuth()
  const path = usePathname()
  const admin = user?.role === 'admin'
  // Payload initially hides the rail even at laptop widths. Show it on the desk,
  // not in the editor, and don't reopen it when the user toggles it closed.
  useEffect(() => {
    if (hydrated && path === '/admin' && window.matchMedia('(min-width: 1100px) and (max-width: 1440px)').matches) {
      setNavOpen(true)
    }
  }, [hydrated, path, setNavOpen])
  const cls = [
    'nav',
    'sw-nav',
    navOpen && 'nav--nav-open',
    hydrated && 'nav--nav-hydrated',
    shouldAnimate && 'nav--nav-animate',
  ]
    .filter(Boolean)
    .join(' ')
  function closeMobile() {
    if (window.matchMedia('(max-width: 768px)').matches) setNavOpen(false)
  }
  function item(url: string, title: string, symbol: StudioSymbol) {
    const active = path === url || (url !== '/admin' && path.startsWith(url + '/'))
    return (
      <Link key={url} href={url} prefetch={false} aria-current={active ? 'page' : undefined} onClick={closeMobile}>
        <Glyph name={symbol} />
        {title}
      </Link>
    )
  }
  return (
    <aside className={cls} inert={!navOpen}>
      <div className="nav__scroll" ref={navRef}>
        <div className="sw-nav-head">
          <Link href="/admin" prefetch={false} onClick={closeMobile}>
            <Brand />
          </Link>
          <button type="button" aria-label="关闭导航" onClick={() => setNavOpen(false)}>
            ×
          </button>
        </div>
        <nav aria-label="创作导航">
          {item('/admin', '工作台', 'home')}
          {groups.map(([heading, entries]) => {
            const allowed = entries.filter(
              ([slug]) =>
                visibleEntities.collections.includes(slug) && (admin || (slug !== 'users' && slug !== 'letters')),
            )
            if (!allowed.length) return null
            return (
              <section key={heading}>
                <h2>{heading}</h2>
                {allowed.map(([slug, label, symbol]) => item('/admin/collections/' + slug, label, symbol))}
                {admin && heading === '资源管理' && item('/admin#studio-storage', '存储空间', 'disk')}
              </section>
            )
          })}
        </nav>
        <footer>
          <a href="/" target="_blank" rel="noreferrer">
            <Glyph name="globe" size={17} />
            访问网站
          </a>
          <Appearance />
          <Logout />
        </footer>
      </div>
    </aside>
  )
}

export function StudioCover({ filename, poster, icon = 'book' }: { filename?: string; poster?: string; icon?: StudioSymbol }) {
  const src = filename ? '/api/media/file/' + encodeURIComponent(filename) + '?studio=thumb' : poster
  return (
    <span className="sw-cover">
      <Glyph name={icon} size={24} />
      {src && (
        <img
          alt=""
          loading="lazy"
          decoding="async"
          src={src}
          key={src}
          onError={(event) => {
            event.currentTarget.hidden = true
            event.currentTarget.parentElement?.setAttribute('aria-label', '预览不可用')
          }}
        />
      )}
    </span>
  )
}
