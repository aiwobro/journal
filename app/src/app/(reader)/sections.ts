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
  thumb?: string
  url: string
}

let previous: {to:string;from:string}|undefined
// Only trusted links rendered for a public chapter or public event. Never
// persist referrers, restricted URLs, coordinates or a growing history stack.
let chapter:{id:number;url:string}|undefined
let keepsake:{to:string;from:string}|undefined
const local=(url:URL)=>url.pathname+url.search
export function chapterReturn(id:number){return chapter?.id===id?chapter.url:undefined}
export function momentOrigin(){
  return keepsake?.to===local(new URL(location.href))?keepsake.from:''
}
export function rememberListing(link:HTMLAnchorElement) {
  const here=new URL(location.href)
  if(link.dataset.chapter){
    const id=Number(link.id.split('-')[1])
    const query=new URLSearchParams()
    for(const key of ['timeline','author','year','topic','order','featured','page']){
      const value=here.searchParams.get(key)
      if(value&&/^[a-z0-9]{1,16}$/.test(value))query.set(key,value)
    }
    here.search=query.toString();here.hash=link.id
    chapter={id,url:here.href}
  }
  if(link.dataset.keepsake){
    const demo=here.searchParams.get('moment')
    if(/^\/timeline\/[1-9]\d*$/.test(here.pathname)||demo&&/^[1-9]\d*$/.test(demo)){
      here.search=demo?'?moment='+demo:''
      here.hash='keepsakes'
      keepsake={to:local(new URL(link.href)),from:here.href}
    }
  }else if(!link.hash)keepsake=undefined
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
