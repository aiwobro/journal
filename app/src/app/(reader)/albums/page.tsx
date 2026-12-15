import { notFound } from 'next/navigation'
import { albumList } from '../../../publishedAlbum'
import { AlbumIndex } from '../Albums'

export const dynamic = 'force-dynamic'
export default async function Albums({searchParams}:{searchParams:Promise<{page?:string|string[]}>}) {
  const {page='1'} = await searchParams
  if (typeof page!=='string' || !/^[1-9]\d{0,5}$/.test(page)) notFound()
  const data = await albumList(Number(page))
  if (+page>Math.max(data.pages,1)) notFound()
  return <AlbumIndex {...data} page={+page}/>
}
