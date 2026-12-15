import { notFound } from 'next/navigation'
import { publishedList } from '../../published'
import { Journal } from './Journal'
import { categories, type Category } from './sections'

type Query = Promise<Record<string, string | string[] | undefined>>

export default async function Home({ searchParams }: { searchParams: Query }) {
  const { category, page = '1' } = await searchParams
  if (category !== undefined && (typeof category !== 'string' || !Object.hasOwn(categories, category))) notFound()
  if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) notFound()
  const section = category as Category | undefined
  const result = await publishedList(section, Number(page))
  if (Number(page) > Math.max(result.pages, 1)) notFound()
  return <Journal {...result} page={Number(page)} section={section} />
}
