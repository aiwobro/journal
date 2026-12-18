import config from '@payload-config'
import { getPayload } from 'payload'
import { RootPage, generatePageMetadata } from '@payloadcms/next/views'
import { showStudioList } from '../../../../studioLists'
import { RestoreDraft } from '../../../../RestoreDraft'
import { importMap } from '../importMap.js'

type Props = {
  params: Promise<{ segments: string[] }>
  searchParams: Promise<Record<string, string | string[]>>
}

const works = ['posts','albums','music','videos','places','trips','moments']

// Payload 3.96 otherwise creates an empty document via Local API during
// rendering (including GET/prefetch), outside the write queue. Only the
// create view sees this copy; first save goes through the normal REST POST.
async function createView(slug: string) {
  // Initialize the singleton with the canonical config, even on a cold visit.
  await getPayload({ config, importMap })
  const base = await config
  return { ...base, collections: base.collections.map(collection => {
    const versions = collection.versions
    if (collection.slug !== slug || !versions || !versions.drafts) return collection
    return { ...collection, versions: { ...versions, drafts: { ...versions.drafts, autosave: false as const } } }
  }) }
}

export const generateMetadata = (props: Props) => generatePageMetadata({ config, ...props })
export default async function Page(props: Props) {
  const [page, slug, id, section, version] = (await props.params).segments ?? []
  if (page === 'forgot') return <main><h1>找回密码</h1><p>未开放邮件找回，请联系管理员重设密码。</p><a href="/admin/login">返回登录</a></main>
  const creating = page === 'collections' && id === 'create' && works.includes(slug)
  // The collection list override runs *after* Payload passes full docs to ListQueryProvider.
  // Route only stand-alone lists to a server view, retaining the public admin URLs, native
  // advanced view, drawers and all document routes (including the create guard above).
  const studio = page === 'collections' && !id && showStudioList(slug, await props.searchParams)
  const params = studio ? Promise.resolve({ segments: ['studio-list', slug] }) : props.params
  const view = await RootPage({ config: creating ? createView(slug) : config, importMap, ...props, params })
  if (page === 'collections' && section === 'versions' && /^[1-9]\d*$/.test(id) && /^[1-9]\d*$/.test(version) &&
      works.includes(slug)) {
    return <>{view}<RestoreDraft key={slug + ':' + id + ':' + version} slug={slug} id={id} version={version} /></>
  }
  return view
}
