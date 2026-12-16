import config from '@payload-config'
import { RootPage, generatePageMetadata } from '@payloadcms/next/views'
import { RestoreDraft } from '../../../../RestoreDraft'
import { importMap } from '../importMap.js'

type Props = {
  params: Promise<{ segments: string[] }>
  searchParams: Promise<Record<string, string | string[]>>
}

export const generateMetadata = (props: Props) => generatePageMetadata({ config, ...props })
export default async function Page(props: Props) {
  const [page, slug, id, section, version] = (await props.params).segments ?? []
  if (page === 'forgot') return <main><h1>找回密码</h1><p>未开放邮件找回，请联系管理员重设密码。</p><a href="/admin/login">返回登录</a></main>
  const view = await RootPage({ config, importMap, ...props })
  if (page === 'collections' && section === 'versions' && /^[1-9]\d*$/.test(id) && /^[1-9]\d*$/.test(version) &&
      ['posts','albums','music','videos','places','trips','moments'].includes(slug)) {
    return <>{view}<RestoreDraft key={slug + ':' + id + ':' + version} slug={slug} id={id} version={version} /></>
  }
  return view
}
