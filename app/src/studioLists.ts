import type { StudioSymbol } from './StudioIcons'

export const lists = {
  posts: ['手记', '写手记', 'book'],
  albums: ['摄影相册', '建相册', 'image'],
  music: ['音乐', '添加音乐', 'music'],
  videos: ['视频', '发视频', 'video'],
  places: ['地点', '添加地点', 'place'],
  trips: ['旅程', '记录旅程', 'map'],
  moments: ['时光', '记时光', 'clock'],
  media: ['图片库', '上传图片', 'image'],
  comments: ['评论', '', 'chat'],
  letters: ['留言', '', 'mail'],
} as const satisfies Record<string, [string, string, StudioSymbol]>
export type ListSlug = keyof typeof lists
export const categories = { life: '生活手记', travel: '旅行手记', tech: '技术笔记' }
export const privacy = { public: '公开', link: '仅链接', password: '密码阅读', private: '私密' }
export const editions = { published: '已发布', draft: '草稿' }
export const reviews = { pending: '待审核', approved: '已通过', hidden: '已隐藏' }
export const listPath = (slug: ListSlug) => '/admin/collections/' + slug
export const isList = (slug: unknown): slug is ListSlug => typeof slug === 'string' && Object.hasOwn(lists, slug)

// Preserve dashboard deep links. Leave arbitrary compound filters and column preferences
// to Payload instead of silently dropping a constraint in the simplified view.
const owner = 'where[or][0][and][0][owner][equals]'
const draft = 'where[or][0][and][1][_status][equals]'
const pending = 'where[or][0][and][0][status][equals]'
type Params = Record<string, string | string[] | undefined>
export function showStudioList(slug: string, params: Params) {
  return (
    isList(slug) &&
    !params.native &&
    Object.keys(params).every((k) =>
      ['page', 'search', 'sort', 'layout', 'category', 'visibility', 'state', 'owner', owner, draft, pending].includes(
        k,
      ),
    )
  )
}

export function listQuery(slug: ListSlug, params: Params) {
  const inbox = slug === 'comments' || slug === 'letters'
  const work = !inbox && slug !== 'media'
  const choice = (value: Params[string], options: object) =>
    typeof value === 'string' && Object.hasOwn(options, value) ? value : ''
  const author = params[owner] ?? params.owner
  return {
    inbox,
    work,
    state: inbox
      ? choice(params[pending] ?? params.state, reviews)
      : work
        ? choice(params[draft] ?? params.state, editions)
        : '',
    category: slug === 'posts' ? choice(params.category, categories) : '',
    visibility: work ? choice(params.visibility, privacy) : '',
    owner: !inbox && typeof author === 'string' && /^[1-9]\d{0,14}$/.test(author) ? author : '',
    sort: params.sort === 'updatedAt' || params.sort === 'createdAt' ? 'asc' : 'desc',
    search: typeof params.search === 'string' ? params.search.trim().slice(0, 100) : '',
    grid:
      params.layout === 'grid' || (params.layout !== 'list' && ['media', 'videos', 'albums', 'letters'].includes(slug)),
    page: typeof params.page === 'string' && /^[1-9]\d{0,6}$/.test(params.page) ? Number(params.page) : 1,
  }
}
export type ListQuery = ReturnType<typeof listQuery>
