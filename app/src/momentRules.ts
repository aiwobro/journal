export const topics={life:'生活',growth:'成长',travel:'旅行',photo:'摄影',tech:'技术',review:'年度回顾'}
export type Topic=keyof typeof topics
export const sources={posts:'手记',albums:'相册',music:'音乐',videos:'视频',places:'地点',trips:'旅程'}
export type Source=keyof typeof sources
export type Reference={kind:Source;id:number}
export const isMap=(r:Reference)=>r.kind==='places'||r.kind==='trips'
export const refKey=(r:Reference)=>r.kind+':'+r.id
export const precisions={4:'年',7:'月',10:'日',16:'分钟'}
export type Dates={start:string;end?:string;ongoing?:boolean;approx?:boolean;display:number}
export type VisibleDates={date:string;until:string;approx:boolean}
export function references(raw:unknown){
  if(!Array.isArray(raw)||raw.length>24)return null
  const list:Reference[]=[]
  for(const row of raw){
    if(typeof row?.kind!=='string'||!Object.hasOwn(sources,row.kind)||!Number.isSafeInteger(row.id)||row.id<1||
       list.some(r=>r.id===row.id&&r.kind===row.kind))return null
    list.push({kind:row.kind,id:row.id})
  }
  return list
}

// Civil dates, never instants. Partial dates stay partial; no invented month/day.
export function validDate(s:string){
  const match=/^([1-9]\d{3})(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01])(?:T(?:[01]\d|2[0-3]):[0-5]\d)?)?)?$/.exec(s)
  if(!match)return false
  const [,year,month,day]=match
  return !day||Number(day)<=new Date(Date.UTC(+year,+month,0)).getUTCDate()
}
export function cleanDates(raw:unknown):Dates|null{
  if(!raw||typeof raw!=='object')return null
  const {start='',end='',ongoing=false,approx=false,display=4}=raw as Dates
  if(typeof display!=='number'||!Object.hasOwn(precisions,display)||typeof approx!=='boolean'||typeof ongoing!=='boolean'||
     [start,end].some(s=>typeof s!=='string'||s.length>16||!/^[\dT:-]*$/.test(s)))return null
  return {start,end,ongoing,approx,display}
}
export function visibleDates(d:Dates, now=new Date(Date.now()+8*3600000).toISOString().slice(0,16)):VisibleDates|null{
  const {start,end='',ongoing,approx,display}=d
  if(!validDate(start)||start>now||!Object.hasOwn(precisions,display)||end&&(ongoing||!validDate(end)||end>now||
    end.slice(0,start.length)<start.slice(0,end.length)))return null
  const date=start.slice(0,display)
  const last=end.slice(0,display)
  return {date,until:ongoing?'至今':last===date?'':last,approx:!!approx}
}
export function dateLine(d:VisibleDates){
  const fmt=(s:string)=>s.slice(0,4)+'年'+(s.length>=7?Number(s.slice(5,7))+'月':'')+
    (s.length>=10?Number(s.slice(8,10))+'日':'')+(s.length===16?' '+s.slice(11):'')
  return (d.approx?'约 ':'')+fmt(d.date)+(d.until?' — '+(d.until==='至今'?d.until:fmt(d.until)):'')
}
export function linkConsent(id:number,visibility:string,listed:boolean,reverse:boolean,dates:Dates,refs:Reference[],stamp:string){
  const safe=visibleDates(dates)
  const map=refs.filter(isMap).map(refKey)
  return id&&safe&&map.length&&stamp?JSON.stringify([id,visibility,listed,reverse,safe,map,stamp]):''
}
