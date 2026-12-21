import { getPayload, type Payload } from 'payload'
import config from '@payload-config'
import { snapshot } from './atlasSnapshot'
import { clip } from './videoLibrary'
import { topics } from './momentRules'
import { categories } from './app/(reader)/sections'
import { display, excerpt, kinds, proseText, type Kind, type Matches, type Scope } from './searchText'

const prefixes:Record<Kind,string>={posts:'/p/',albums:'/albums/',music:'/music/',videos:'/videos/',
  places:'/map/places/',trips:'/map/trips/',moments:'/timeline/'}
const scopes=Object.keys(kinds) as Kind[]
const windowSize=96
const pageSize=9
const visible="_status='published' AND visibility='public' AND owner_id IS NOT NULL"
function constraint(kind:Kind) {
  return visible+(kind==='moments'?' AND listed=1 AND date_key IS NOT NULL':'')
}
type Key={kind:Kind;id:number;revision:string}
type Data=Key & {title:string;label:string;text:string}
type DB=Payload['db']
const key=(doc:Key)=>doc.kind+':'+doc.id

// All sources are the current publication tables. Do not expand the discovery
// surface for an authenticated visitor, even after unlocking a password post.
// Map eligibility includes the owner's stops and the atlas's global limits.
async function candidates(db:DB,scope:Scope,offset:number) {
  const sources=scopes.filter(k=>scope==='all'||scope===k)
  const atlas=sources.some(k=>k==='places'||k==='trips')?await snapshot(db,undefined,false):null
  const args:string[]=[]
  const parts=sources.map(kind=>{
    let extra=''
    if(atlas && (kind==='places'||kind==='trips')){
      const ids=kind==='places'?[...atlas.places.keys()]:atlas.trips.map(t=>t.id)
      args.push(JSON.stringify(ids))
      extra=' AND id IN (SELECT value FROM json_each(?))'
    }
    return `SELECT '${kind}' AS kind,id,updated_at FROM ${kind} WHERE ${constraint(kind)}${extra}`
  })
  const {rows}=await db.drizzle.$client.execute({sql:parts.join(' UNION ALL ')+
    ' ORDER BY updated_at DESC,kind,id DESC LIMIT ? OFFSET ?',args:[...args,windowSize+1,offset]})
  return rows.map(r=>({kind:r.kind as Kind,id:Number(r.id),revision:String(r.updated_at)}))
}

// Bound the working set of rich text separately from the page of IDs. Nothing
// from a previous request is retained, and no raw body is sent to the client.
async function project(db:DB,items:Key[],words:string[]) {
  const result=new Map<string,Data>()
  for(const kind of new Set(items.map(i=>i.kind))){
    const ids=items.filter(i=>i.kind===kind).map(i=>i.id)
    const fields=kind==='posts'?'body,category':kind==='moments'?'summary,topic':
      kind==='music'?'summary,artist':kind==='videos'?'summary,artist,source_key,owner_id':'summary'
    const {rows}=await db.drizzle.$client.execute({sql:`SELECT id,updated_at,title,${fields} FROM ${kind}
      WHERE ${constraint(kind)} AND id IN (SELECT value FROM json_each(?))`,args:[JSON.stringify(ids)]})
    for(const row of rows){
      const id=Number(row.id), revision=String(row.updated_at)
      if(!items.some(i=>i.kind===kind&&i.id===id&&i.revision===revision))continue
      let label:string=kinds[kind]
      let text=''
      if(kind==='posts'){
        if(!Object.hasOwn(categories,String(row.category)))continue
        label=categories[row.category as keyof typeof categories]
        try {text=proseText(JSON.parse(String(row.body)))} catch {continue}
      }else{
        if(kind==='moments'&&Object.hasOwn(topics,String(row.topic)))label+=' · '+topics[row.topic as keyof typeof topics]
        text=display([row.artist,row.summary].filter(Boolean).join(' · '))
      }
      const title=display(String(row.title))
      const fields=[title,label,text].map(s=>s.toLowerCase())
      if(!words.every(word=>fields.some(f=>f.includes(word))))continue
      // Resolve only matched public videos, not every file on a search page.
      if(kind==='videos'&&!await clip(Number(row.owner_id),row.source_key))continue
      result.set(kind+':'+id,{kind,id,revision,label,title,text})
    }
  }
  return result
}

// Recheck all output IDs against current publication revisions after the scan,
// including the lookahead used to decide whether to offer another page.
async function current(db:DB,rows:Key[]){
  const map=rows.flatMap(({kind,id})=>kind==='places'||kind==='trips'?[{kind,id}]:[])
  if(map.length){
    const view=await snapshot(db,map)
    if(map.some(ref=>!view.versions.has(ref.kind+':'+ref.id)))return false
  }
  const videos=rows.filter(i=>i.kind==='videos')
  if(videos.length){
    const latest=await db.drizzle.$client.execute({sql:`SELECT owner_id,source_key FROM videos WHERE ${visible}
      AND id IN (SELECT value FROM json_each(?))`,args:[JSON.stringify(videos.map(v=>v.id))]})
    if(latest.rows.length!==videos.length)return false
    for(const row of latest.rows)if(!await clip(Number(row.owner_id),row.source_key))return false
  }
  const args:string[]=[]
  const parts=[...new Set(rows.map(i=>i.kind))].map(kind=>{
    args.push(JSON.stringify(rows.filter(i=>i.kind===kind).map(i=>[i.id,i.revision])))
    return `SELECT count(*) AS n FROM ${kind} JOIN json_each(?) j ON ${kind}.id=json_extract(j.value,'$[0]')
      AND updated_at=json_extract(j.value,'$[1]') WHERE ${constraint(kind)}`
  })
  if(!parts.length)return true
  const check=await db.drizzle.$client.execute({sql:parts.join(' UNION ALL '),args})
  return check.rows.reduce((sum,r)=>sum+Number(r.n),0)===rows.length
}

export async function publicSearch(words:string[],scope:Scope,offset:number):Promise<Matches|null>{
  const {db}=await getPayload({config})
  const items=await candidates(db,scope,offset)
  const hits:Matches['hits']=[], matched:Key[]=[]
  const limit=Math.min(items.length,windowSize)
  let next=items.length>limit?offset+limit:null
  for(let i=0;i<limit;i+=8){
    const batch=items.slice(i,Math.min(i+8,limit))
    const docs=await project(db,batch,words)
    for(const [pos,item] of batch.entries()){
      const doc=docs.get(key(item))
      if(!doc)continue
      matched.push(item)
      if(hits.length===pageSize){next=offset+i+pos;break}
      hits.push({url:prefixes[doc.kind]+doc.id,title:doc.title,label:doc.label,excerpt:excerpt(doc.text,words)})
    }
    if(matched.length>pageSize)break
  }
  if(!await current(db,matched))return null
  return {hits,next,moreMatches:matched.length>pageSize}
}
