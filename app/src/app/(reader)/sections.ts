import type { Post } from '../../payload-types'

export type Category = Post['category']
export const categories: Record<Category, string> = {
  travel: '旅行手记', life: '生活手记', tech: '技术笔记',
}
export const sections = Object.keys(categories) as Category[]
export type Entry = {
  title: string
  date: string
  category: Category
  image?: string
  url: string
}

let previous: {to:string;from:string}|undefined
export function rememberListing(link:HTMLAnchorElement) {
  previous={to:link.href,from:location.href}
}
export function listingSource() {
  return previous?.to===location.href?previous.from:document.referrer
}

export function listing(root: string, section?: Category, page = 1) {
  const params = new URLSearchParams()
  if (section) params.set('category', section)
  if (page > 1) params.set('page', String(page))
  return root + (params.size ? '?' + params : '') + '#notes'
}
