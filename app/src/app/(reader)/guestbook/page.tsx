import { notFound } from 'next/navigation'
import { relationshipID } from '../../../access'
import { letterWriter, readLetters } from '../../../guestbook'
import { Guestbook } from '../Guestbook'

export const metadata = { title:'留言板 · 山外手记' }

export default async function Board({searchParams}:{searchParams:Promise<{thread?:string}>}) {
  const {thread} = await searchParams
  const parent = relationshipID(thread)
  if (thread !== undefined && !parent) notFound()
  const initial = await readLetters(parent ?? undefined)
  if (parent && !initial.items.length) notFound()
  return <Guestbook initial={initial} staff={await letterWriter()} focused={!!parent}/>
}
