import {topics,type Topic,type Source,type VisibleDates} from './momentRules'

export type Card=VisibleDates&{id:number;title:string;summary:string;topic:Topic;featured:boolean;image?:string}
export type Selection={author:string;year:string;topic:string;featured:boolean;asc:boolean;page:number}
export type Chapter={selection:Selection;authors:{key:string;name:string}[];years:string[];count:number;cards:Card[]}
export type Story=Card&{restricted:boolean;author:string;photos:{src:string;thumb:string;alt:string;caption:string}[];
  links:{kind:Source;url:string;title:string}[]}
export const batch=12
export function selection(q:URLSearchParams):Selection{
  const pick=(key:string,re:RegExp)=>{const s=q.get(key)||'';return re.test(s)?s:''}
  const topic=q.get('topic')||''
  return {author:pick('author',/^[1-9]\d{0,14}$/),year:pick('year',/^[1-9]\d{3}$/),
    topic:Object.hasOwn(topics,topic)?topic:'',featured:q.get('featured')==='1',
    asc:q.get('order')==='asc',page:Number(pick('page',/^[1-9]\d{0,5}$/))||1}
}
export function chapterUrl(root:string,s:Selection){
  const q=new URLSearchParams()
  if(root!=='/')q.set('timeline','1')
  if(s.author)q.set('author',s.author)
  if(s.year)q.set('year',s.year)
  if(s.topic)q.set('topic',s.topic)
  if(s.featured)q.set('featured','1')
  if(s.asc)q.set('order','asc')
  if(s.page>1)q.set('page',String(s.page))
  return (root==='/'?'/timeline':root)+(q.size?'?'+q:'')
}
export const storyUrl=(root:string,id:number)=>root==='/'?'/timeline/'+id:root+'?moment='+id
