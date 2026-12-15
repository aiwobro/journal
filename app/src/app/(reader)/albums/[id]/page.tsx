import { notFound } from 'next/navigation'
import { albumDetail } from '../../../../publishedAlbum'
import { AlbumView } from '../../Albums'
import { PasswordGate } from '../../Gate'

export const dynamic = 'force-dynamic'
export default async function Album({params}:{params:Promise<{id:string}>}) {
  const {id} = await params
  const result = await albumDetail(id)
  if (!result) notFound()
  if (result==='locked') return <PasswordGate album id={id}/>
  return <AlbumView {...result}/>
}
