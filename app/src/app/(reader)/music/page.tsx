import { notFound } from 'next/navigation'
import { musicList } from '../../../publishedMusic'
import { MusicPage } from '../Music'

export default async function Music({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const {page='1'}=await searchParams
  if(typeof page!=='string' || !/^[1-9]\d{0,5}$/.test(page)) notFound()
  const result=await musicList(+page)
  if(+page>Math.max(result.pages,1)) notFound()
  return <MusicPage {...result} page={+page}/>
}
