import { notFound } from 'next/navigation'
import { videoList } from '../../../publishedVideo'
import { VideosPage } from '../Videos'

export default async function Videos({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const {page='1'}=await searchParams
  if(typeof page!=='string' || !/^[1-9]\d{0,5}$/.test(page)) notFound()
  const result=await videoList(+page)
  if(+page>Math.max(result.pages,1)) notFound()
  return <VideosPage {...result} page={+page}/>
}
