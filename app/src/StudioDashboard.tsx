import { Link } from '@payloadcms/ui'
import type { AdminViewServerProps, PayloadRequest } from 'payload'
import { relationshipID } from './access'
import { StoragePanel } from './StoragePanel'
import { Glyph, type StudioSymbol } from './StudioIcons'
import { StudioCover } from './StudioNav'

const create: [string, string, StudioSymbol][] = [
  ['posts', '写手记', 'write'],
  ['albums', '建相册', 'image'],
  ['videos', '发视频', 'video'],
  ['moments', '记时光', 'clock'],
]
const category = { life: '生活', travel: '旅行', tech: '技术' }
const zone = 'Asia/Shanghai'
const stamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: zone,
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const today = new Intl.DateTimeFormat('zh-CN', {
  timeZone: zone,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})
const base = '/admin/collections/'
const pending = '?where[or][0][and][0][status][equals]=pending'

// Keep the writing desk personal, even for administrators. Never populate media or send
// complete work/version records to the browser. A single ownership check covers both lists.
async function loadDesk(req: PayloadRequest, id: number, admin: boolean) {
  const access = { req, overrideAccess: false } as const
  const mine = { owner: { equals: id } }
  const posts = (draft: boolean) =>
    req.payload.find({
      ...access,
      collection: 'posts',
      depth: 0,
      draft,
      sort: '-updatedAt',
      limit: 3,
      where: { ...mine, _status: { equals: draft ? 'draft' : 'published' } },
      select: { title: true, cover: true, category: true, updatedAt: true },
    })
  const drafts = await posts(true)
  const published = await posts(false)
  // A live edition can have an unpublished successor outside the three recent drafts.
  const changed = new Set(drafts.docs.map((p) => p.id))
  if (drafts.totalDocs > drafts.docs.length && published.docs.length) {
    const newer = await req.payload.find({
      ...access,
      collection: 'posts',
      draft: true,
      depth: 0,
      limit: 3,
      where: { ...mine, id: { in: published.docs.map((p) => p.id) }, _status: { equals: 'draft' } },
      select: { updatedAt: true },
    })
    for (const p of newer.docs) changed.add(p.id)
  }
  const ids = [...new Set([...drafts.docs, ...published.docs].map((p) => relationshipID(p.cover)).filter(Boolean))]
  const covers = new Map<number, string>()
  if (ids.length) {
    const media = await req.payload.find({
      ...access,
      collection: 'media',
      depth: 0,
      limit: ids.length,
      pagination: false,
      where: { ...mine, id: { in: ids } },
      select: { filename: true },
    })
    for (const photo of media.docs) if (photo.filename) covers.set(photo.id, photo.filename)
  }
  const photos = await req.payload.count({ ...access, collection: 'media', where: mine })
  const total = await req.payload.count({ ...access, collection: 'posts', where: mine })
  const where = { status: { equals: 'pending' } }
  const comments = await req.payload.count({ ...access, collection: 'comments', where })
  const letters = admin ? await req.payload.count({ ...access, collection: 'letters', where }) : null
  return {
    drafts,
    published,
    covers,
    changed,
    photos: photos.totalDocs,
    total: total.totalDocs,
    comments: comments.totalDocs,
    letters: letters?.totalDocs ?? 0,
  }
}

function Desk({ data, admin, id }: { data: Awaited<ReturnType<typeof loadDesk>>; admin: boolean; id: number }) {
  const own = `?where[or][0][and][0][owner][equals]=${id}`
  const posts = base + 'posts' + own
  const drafts = posts + '&where[or][0][and][1][_status][equals]=draft'
  const stats: [string, number, StudioSymbol, string][] = [
    ['手记', data.total, 'book', posts],
    ['图片', data.photos, 'image', base + 'media' + own],
    ['草稿', data.drafts.totalDocs, 'write', drafts],
    ['待审核', data.comments + data.letters, 'chat', '#studio-inbox'],
  ]
  function list(draft: boolean) {
    const rows = (draft ? data.drafts : data.published).docs
    return (
      <section className="sw-card">
        <div className="sw-heading">
          <h2>{draft ? '继续创作' : '最近发布'}</h2>
          <Link href={draft ? drafts : posts} prefetch={false}>
            {draft ? '全部草稿' : '全部手记'}
            <Glyph name="right" size={14} />
          </Link>
        </div>
        {rows.map((p) => (
          <Link
            className={'sw-post' + (draft ? '' : ' sw-published')}
            key={p.id}
            href={base + 'posts/' + p.id}
            prefetch={false}
          >
            <StudioCover filename={data.covers.get(relationshipID(p.cover) ?? 0)} />
            <span className="sw-description">
              <strong>{p.title || '无标题手记'}</strong>
              <small>
                {category[p.category] || '手记'} · {stamp.format(new Date(p.updatedAt))}
              </small>
            </span>
            <span className="sw-badge">
              {draft ? (
                <>
                  续写 <Glyph name="arrow" size={15} />
                </>
              ) : data.changed.has(p.id) ? (
                '另有草稿'
              ) : (
                '已发布'
              )}
            </span>
          </Link>
        ))}
        {!rows.length && (
          <div className="sw-empty">
            <Glyph name={draft ? 'write' : 'book'} size={26} />
            <p>{draft ? '还没有手记草稿' : '发布的手记会显示在这里'}</p>
            {draft && (
              <Link href={base + 'posts/create'} prefetch={false}>
                写一篇手记
              </Link>
            )}
          </div>
        )}
      </section>
    )
  }
  return (
    <div className="sw-columns">
      <div className="sw-feed">
        {list(true)}
        {list(false)}
      </div>
      <div className="sw-side">
        <section className="sw-card sw-overview">
          <h2>内容概览</h2>
          <div>
            {stats.map(([title, n, symbol, url]) => (
              <Link href={url} key={title} prefetch={false}>
                <span className="sw-tint">
                  <Glyph name={symbol} size={21} />
                </span>
                <span>
                  <small>{title}</small>
                  <strong>{n}</strong>
                </span>
              </Link>
            ))}
          </div>
        </section>
        <section className="sw-card sw-inbox" id="studio-inbox">
          <h2>待处理</h2>
          <Link href={base + 'comments' + pending} prefetch={false}>
            <Glyph name="chat" />
            评论审核 <b>{data.comments}</b>
            <Glyph name="right" size={16} />
          </Link>
          {admin && (
            <Link href={base + 'letters' + pending} prefetch={false}>
              <Glyph name="mail" />
              留言审核 <b>{data.letters}</b>
              <Glyph name="right" size={16} />
            </Link>
          )}
          <small>{admin ? '全站待审核数量，作品统计仅限本人。' : '仅统计本人手记的待审核评论。'}</small>
        </section>
      </div>
    </div>
  )
}

export async function StudioDashboard({ initPageResult: { req } }: AdminViewServerProps) {
  const { user } = req
  if (!user || (user.role !== 'admin' && user.role !== 'author')) return null
  const admin = user.role === 'admin'
  const now = new Date()
  const hour = (now.getUTCHours() + 8) % 24
  const hello = hour < 6 || hour >= 18 ? '晚上好' : hour < 12 ? '上午好' : '下午好'
  const data = await loadDesk(req, user.id, admin).catch(() => null)
  return (
    <main className="sw-desk">
      <div className="sw-welcome">
        <div className="sw-date">
          <Glyph name="sun" size={17} />
          {today.format(now)}
        </div>
        <h1>
          {hello}，{user.name || '创作者'}。
        </h1>
        <div className="sw-quick">
          {create.map(([slug, title, symbol]) => (
            <Link href={base + slug + '/create'} key={slug} prefetch={false}>
              <Glyph name={symbol} />
              {title}
            </Link>
          ))}
        </div>
      </div>
      {data ? (
        <Desk data={data} id={user.id} admin={admin} />
      ) : (
        <p className="sw-card" id="studio-inbox" role="status">
          暂时无法加载概览，请稍后刷新。仍可进入{' '}
          <Link href={base + 'posts'} prefetch={false}>
            手记列表
          </Link>
          。
        </p>
      )}
      {admin && (
        <div id="studio-storage">
          <StoragePanel />
        </div>
      )}
      <nav className="sw-bottom" aria-label="快捷导航">
        <a href="#" aria-current="page">
          <Glyph name="home" />
          工作台
        </a>
        <Link href={base + 'posts'} prefetch={false}>
          <Glyph name="book" />
          手记
        </Link>
        <Link href={base + 'posts/create'} prefetch={false} aria-label="写手记">
          <Glyph name="plus" size={25} />
        </Link>
        <a href="#studio-inbox">
          <Glyph name="chat" />
          互动
        </a>
        <Link href="/admin/account" prefetch={false}>
          <Glyph name="user" />
          我的
        </Link>
      </nav>
    </main>
  )
}
