import type { PayloadRequest, Where } from 'payload'
import { mergeListSearchAndWhere } from 'payload/shared'
import { relationshipID } from './access'
import { albumPhotos, coverOf } from './albumRules'
import { cleanDates, dateLine, visibleDates } from './momentRules'
import { modes, stops, type Precision } from './travelRules'
import { videoKey } from './videoLibrary'
import { categories, privacy, reviews, type ListQuery, type ListSlug } from './studioLists'

type Work = Exclude<ListSlug, 'media' | 'comments' | 'letters'>
const fields = {
  posts: ['category', 'cover'],
  albums: ['photos'],
  music: ['cover', 'artist', 'seconds'],
  videos: ['cover', 'artist', 'seconds', 'sourceKey'],
  places: ['position'],
  trips: ['stops'],
  moments: ['dates', 'summary', 'photos'],
} as const
const stamp = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const when = (value: string) => stamp.format(new Date(value))
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ')
const duration = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
const size = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : Math.ceil(n / 1024) + ' KiB')

export type Row = {
  id: number
  title: string
  time: string
  detail: string
  status?: string
  note?: string
  privacy?: string
  resume?: boolean
  filename?: string
  poster?: string
}

// Project JSON fields (album frames, location and date controls) on the server only.
// No linked works, stop records, user profiles or media files are populated.
function describe(slug: Work, doc: Record<string, unknown>, row: Row, owner: number | null) {
  switch (slug) {
    case 'posts':
      row.detail = categories[doc.category as keyof typeof categories] || '未分类'
      break
    case 'albums':
    case 'moments': {
      const photos = albumPhotos(doc.photos) ?? []
      if (slug === 'albums') row.detail = photos.length + ' 张照片'
      else {
        const dates = cleanDates(doc.dates)
        const visible = dates && visibleDates(dates)
        row.detail = visible ? dateLine(visible) : '日期待定'
        if (typeof doc.summary === 'string') row.note = doc.summary.slice(0, 84)
      }
      return coverOf(photos)?.id
    }
    case 'music':
    case 'videos': {
      const video = slug === 'videos'
      const ready = typeof doc.seconds === 'number' && doc.seconds > 0
      row.detail = join(
        typeof doc.artist === 'string' ? doc.artist : '',
        ready ? duration(Number(doc.seconds)) : '',
        ready ? (video ? '已处理' : '编辑试听') : video ? '待添加视频' : '待添加音频',
      )
      if (video && !doc.cover && owner && videoKey(doc.sourceKey)) {
        row.poster = `/studio-video?owner=${owner}&key=${doc.sourceKey}&poster=1`
      }
      break
    }
    case 'places': {
      const mode = (doc.position as { mode?: Precision } | null)?.mode
      row.detail = mode && Object.hasOwn(modes, mode) ? modes[mode] : modes.hidden
      break
    }
    case 'trips': {
      const route = stops(doc.stops) ?? []
      const last = route.at(-1)
      const dates = [...new Set([route[0]?.arrival, last?.departure || last?.arrival].filter(Boolean))]
      row.detail = join(route.length + ' 站', dates.join(' — '))
      break
    }
  }
  return relationshipID(doc.cover)
}

export async function studioRows(req: PayloadRequest, slug: ListSlug, q: ListQuery) {
  const access = { req, overrideAccess: false, depth: 0 } as const
  const criteria: Where = {}
  if (q.owner) criteria.owner = { equals: Number(q.owner) }
  if (q.category) criteria.category = { equals: q.category }
  if (q.visibility) criteria.visibility = { equals: q.visibility }
  if (q.state) criteria[q.inbox ? 'status' : '_status'] = { equals: q.state }
  const where = mergeListSearchAndWhere({
    collectionConfig: req.payload.collections[slug].config,
    search: q.search,
    where: criteria,
  })
  const sort = (q.sort === 'asc' ? '' : '-') + (q.inbox ? 'createdAt' : 'updatedAt')
  const page = { ...access, where, page: q.page, limit: slug === 'media' ? 24 : 12, sort: [sort, '-id'] }
  const author = (id: number | null) => (req.user?.role === 'admin' && id ? '作者 #' + id : '')
  if (slug === 'media') {
    const result = await req.payload.find({
      ...page,
      collection: slug,
      select: { alt: true, filename: true, owner: true, filesize: true, updatedAt: true },
    })
    const rows: Row[] = result.docs.map((d) => ({
      id: d.id,
      title: d.alt || `图片 #${d.id}`,
      filename: d.filename || undefined,
      time: when(d.updatedAt),
      detail: join(size(d.filesize ?? 0), author(relationshipID(d.owner))),
    }))
    return { rows, total: result.totalDocs, pages: result.totalPages }
  }
  if (slug === 'comments' || slug === 'letters') {
    const result = await req.payload.find({
      ...page,
      collection: slug,
      select: {
        status: true,
        nickname: true,
        message: true,
        kind: true,
        parent: true,
        createdAt: true,
        ...(slug === 'comments' && { post: true }),
      },
    })
    const pending =
      q.state === 'pending' && !q.search
        ? result.totalDocs
        : (
            await req.payload.count({
              req,
              overrideAccess: false,
              collection: slug,
              where: { status: { equals: 'pending' } },
            })
          ).totalDocs
    const ids = [
      ...new Set(result.docs.map((d) => 'post' in d && relationshipID(d.post)).filter((id): id is number => !!id)),
    ]
    const posts = new Map<number, string>()
    if (ids.length) {
      const matches = await req.payload.find({
        ...access,
        collection: 'posts',
        limit: ids.length,
        pagination: false,
        where: { id: { in: ids } },
        select: { title: true },
      })
      for (const p of matches.docs) posts.set(p.id, p.title)
    }
    const rows: Row[] = result.docs.map((d) => ({
      id: d.id,
      title: d.nickname,
      time: when(d.createdAt),
      note: d.message,
      status: reviews[d.status],
      detail: join(
        { visitor: '访客', author: '作者', admin: '管理员' }[d.kind],
        '#' + d.id,
        d.parent ? '回复 #' + d.parent : '',
        'post' in d ? posts.get(relationshipID(d.post) ?? 0) || '关联手记不可用' : '',
      ),
    }))
    return { rows, pending, total: result.totalDocs, pages: result.totalPages }
  }

  // All/draft show latest versions, published shows live titles, visibility and covers.
  // Look up the other edition for just this page, not a second full list.
  const live = q.state === 'published'
  const result = await req.payload.find({
    ...page,
    collection: slug,
    draft: !live,
    select: {
      title: true,
      owner: true,
      updatedAt: true,
      visibility: true,
      _status: true,
      ...Object.fromEntries(fields[slug].map((k) => [k, true])),
    },
  })
  const ids = result.docs.filter((d) => live || d._status === 'draft').map((d) => d.id)
  const both = new Map<number, string>()
  if (ids.length) {
    const other = await req.payload.find({
      ...access,
      collection: slug,
      draft: live,
      limit: ids.length,
      pagination: false,
      where: { id: { in: ids }, _status: { equals: live ? 'draft' : 'published' } },
      select: { visibility: true },
    })
    for (const d of other.docs) both.set(d.id, privacy[d.visibility] || '未设置')
  }
  const covers = new Map<number, { owner: number; rows: Row[] }>()
  const rows = result.docs.map((d) => {
    const draft = d._status === 'draft'
    const owner = relationshipID(d.owner)
    const current = privacy[d.visibility] || '未设置'
    const alternate = both.get(d.id)
    const row: Row = {
      id: d.id,
      title: d.title || '未命名作品',
      time: when(d.updatedAt),
      detail: '',
      status: both.has(d.id) ? '已发布 · 另有草稿' : draft ? '草稿' : '已发布',
      privacy:
        alternate && alternate !== current
          ? '发布：' + (draft ? alternate : current) + ' · 草稿：' + (draft ? current : alternate)
          : current,
      resume: draft || both.has(d.id),
    }
    const cover = describe(slug, d, row, owner)
    row.detail = join(row.detail, author(owner))
    if (cover && owner) {
      const group = covers.get(cover) ?? { owner, rows: [] }
      if (group.owner === owner) group.rows.push(row)
      covers.set(cover, group)
    }
    return row
  })
  if (covers.size) {
    const photos = await req.payload.find({
      ...access,
      collection: 'media',
      limit: covers.size,
      pagination: false,
      where: { id: { in: [...covers.keys()] } },
      select: { owner: true, filename: true },
    })
    for (const photo of photos.docs) {
      const group = covers.get(photo.id)
      if (group && group.owner === relationshipID(photo.owner) && photo.filename) {
        for (const row of group.rows) row.filename = photo.filename
      }
    }
  }
  return { rows, total: result.totalDocs, pages: result.totalPages }
}
