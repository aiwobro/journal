import { notFound } from 'next/navigation'
import { Invite } from '../../../Gate'

export default async function Invitation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[1-9]\d{0,15}$/.test(id)) notFound()
  return <Invite album id={id}/>
}
