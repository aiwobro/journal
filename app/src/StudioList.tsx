import { DefaultTemplate } from '@payloadcms/next/templates'
import { Link } from '@payloadcms/ui'
import { notFound } from 'next/navigation'
import type { AdminViewServerProps, PayloadRequest } from 'payload'
import { Suspense } from 'react'
import { StudioFilters } from './StudioFilters'
import { Glyph } from './StudioIcons'
import { StudioCover } from './StudioNav'
import { isList, listPath, listQuery, lists, type ListQuery, type ListSlug } from './studioLists'
import { studioRows } from './studioRows'

async function Entries({ req, slug, query }: { req: PayloadRequest; slug: ListSlug; query: ListQuery }) {
  const result = await studioRows(req, slug, query).catch(() => null)
  const base = listPath(slug)
  if (!result)
    return (
      <div role="alert" className="sw-blank">
        暂时无法读取列表，请刷新重试。 <a href={base}>重置列表</a>
      </div>
    )
  const { rows, ...stats } = result
  const resources = ['media', 'music', 'videos'] as const
  const navigation = resources.some((k) => k === slug) && (
    <nav className="sw-resources" aria-label="媒体分类">
      {resources.map((k) => (
        <Link href={listPath(k)} prefetch={false} key={k} aria-current={k === slug ? 'page' : undefined}>
          <Glyph name={lists[k][2]} size={16} />
          {lists[k][0]}
        </Link>
      ))}
      {req.user?.role === 'admin' && (
        <Link href="/admin#studio-storage" prefetch={false}>
          <Glyph name="disk" size={16} />
          存储空间
        </Link>
      )}
    </nav>
  )
  return (
    <StudioFilters slug={slug} query={query} navigation={navigation} {...stats}>
      <div className={'sw-entries ' + (query.grid ? 'sw-grid' : 'sw-lines')}>
        {rows.map((row) => (
          <Link key={row.id} className="sw-entry" href={base + '/' + row.id} prefetch={false}>
            <StudioCover filename={row.filename} poster={row.poster} icon={lists[slug][2]} />
            <div className="sw-copy">
              <strong>{row.title}</strong>
              {row.note && <p>{row.note}</p>}
              <div className="sw-meta">
                {row.detail && <span>{row.detail}</span>}
                <span>{row.time}</span>
                {row.privacy && <span className="sw-privacy">{row.privacy}</span>}
              </div>
            </div>
            <div className="sw-trail">
              {row.status && (
                <span className="sw-chip" data-status={row.status}>
                  {row.status}
                </span>
              )}
              <span className="sw-enter">
                {row.resume ? '续写' : query.inbox ? '审核' : ''}
                <Glyph name="right" size={16} />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </StudioFilters>
  )
}

export function StudioList(props: AdminViewServerProps) {
  const { req, visibleEntities, permissions } = props.initPageResult
  const slug = props.params?.segments?.[1]
  if (
    !isList(slug) ||
    !req.user ||
    !visibleEntities.collections.includes(slug) ||
    !permissions.collections?.[slug]?.read ||
    (slug === 'letters' && req.user.role !== 'admin')
  )
    notFound()
  const query = listQuery(slug, props.searchParams ?? {})
  const [name, create] = lists[slug]
  const base = listPath(slug)
  return (
    <DefaultTemplate
      {...props}
      req={req}
      permissions={permissions}
      visibleEntities={visibleEntities}
      params={{ segments: ['collections', slug] }}
      collectionSlug={slug}
      viewType="list"
    >
      <main className="sw-catalog" data-kind={slug}>
        <header>
          <h1>
            {name}
            {query.work ? '管理' : query.inbox ? '审核' : ''}
          </h1>
          {create && permissions.collections[slug]?.create && (
            <Link className="sw-add" prefetch={false} href={base + '/create'}>
              <Glyph name="plus" size={17} />
              {create}
            </Link>
          )}
        </header>
        <Suspense fallback={<p role="status">正在加载…</p>}>
          <Entries req={req} slug={slug} query={query} />
        </Suspense>
        <footer>
          <a href={base + '?native=1'}>原生列表与高级筛选</a>
        </footer>
      </main>
    </DefaultTemplate>
  )
}
