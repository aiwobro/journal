import {getPayload} from 'payload'
import config from '@payload-config'
import {relationshipID} from './access'
import {albumPhotos,coverOf} from './albumRules'
import {authorize} from './published'
import {mediaImage,missing} from './publishedImage'
import {mapTarget,snapshot} from './atlasSnapshot'
import {isMap,references,refKey,type Reference,type Topic} from './momentRules'
import {batch,type Chapter,type Selection,type Story} from './timeline'

const listed="_status='published' AND visibility='public' AND listed=1 AND date_key IS NOT NULL"
const pub={_status:{equals:'published'}}
const path=(id:number)=>'/timeline/'+id+'/photos/'

// Select authors, year groups and ONE page in the same read snapshot. Never
// order, group, paginate or build a cursor from the private dates JSON.
export async function chapter(s:Selection):Promise<Chapter>{
  const {db}=await getPayload({config})
  const filters=(s.topic?' AND topic=?':'')+(s.featured?' AND featured=1':'')
  const order=s.asc?'ASC':'DESC'
  const {rows}=await db.drizzle.$client.execute({
    // Seek to each successive public year via moments_list, then count its
    // date range. No GROUP BY sorter over all matching events.
    sql:`WITH RECURSIVE host AS (SELECT min(id) AS id FROM users WHERE role='admin'),
    writers AS (SELECT id,name FROM users WHERE EXISTS
      (SELECT 1 FROM moments WHERE owner_id=users.id AND ${listed})),
    chosen AS (SELECT CASE WHEN ?='' THEN (SELECT id FROM host)
      ELSE (SELECT id FROM writers WHERE id=?) END AS id),
    visible AS NOT MATERIALIZED (SELECT * FROM moments WHERE owner_id=(SELECT id FROM chosen)
      AND ${listed}${filters}),
    years(y) AS (
      SELECT substr(min(date_key),1,4) FROM visible
      UNION SELECT (SELECT substr(min(date_key),1,4) FROM visible WHERE date_key>=y||'~')
      FROM years WHERE y IS NOT NULL),
    page AS (SELECT id,title,substr(summary,1,150) AS excerpt,date_key,until_key,approximate,topic,featured,
      json_array_length(photos)>0 AS image FROM visible
      ${s.year?'WHERE date_key>=? AND date_key<?':''}
      ORDER BY date_key ${order},id ${order} LIMIT ? OFFSET ?)
    SELECT 0 AS kind,CASE WHEN id=(SELECT id FROM host) THEN '' ELSE CAST(id AS TEXT) END AS key,
      name AS label,NULL AS summary,NULL AS start,NULL AS finish,NULL AS approx,NULL AS topic,NULL AS featured,NULL AS image FROM writers
    UNION ALL SELECT 1,y,(SELECT count(*) FROM visible WHERE date_key>=y AND date_key<y||'~'),
      NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM years WHERE y IS NOT NULL
    UNION ALL SELECT 2,id,title,excerpt,date_key,until_key,approximate,topic,featured,image FROM page`,
    args:[s.author,s.author,...s.topic?[s.topic]:[],...s.year?[s.year,s.year+'~']:[],batch,(s.page-1)*batch],
  })
  const result:Chapter={selection:s,authors:[],years:[],count:0,cards:[]}
  for(const row of rows){
    if(row.kind===0)result.authors.push({key:String(row.key),name:String(row.label)})
    if(row.kind===1){
      result.years.push(String(row.key))
      if(!s.year||s.year===row.key)result.count+=Number(row.label)
    }
    if(row.kind===2){
      const id=Number(row.key)
      result.cards.push({id,title:String(row.label),summary:String(row.summary??''),date:String(row.start),
        until:String(row.finish??''),approx:!!row.approx,topic:row.topic as Topic,featured:!!row.featured,
        image:row.image?path(id)+'cover?thumb=1':undefined})
    }
  }
  result.years.sort()
  if(!s.asc)result.years.reverse()
  if(!result.authors.some(a=>!a.key))result.authors.unshift({key:'',name:'站主'})
  return result
}

export async function momentGate(raw:string){
  const id=relationshipID(raw)
  if(!id||String(id)!==raw)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'moments',overrideAccess:true,depth:0,draft:false,limit:1,showHiddenFields:true,
    where:{and:[pub,{id:{equals:id}}]},select:{owner:true,updatedAt:true,createdAt:true,visibility:true,readingDigest:true}})
  return docs[0]?{...docs[0],resource:'moment' as const}:null
}

async function edition(raw:string){
  const id=relationshipID(raw)
  if(!id||String(id)!==raw)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:'moments',overrideAccess:true,depth:0,draft:false,limit:1,
    showHiddenFields:true,select:{owner:true,updatedAt:true,createdAt:true,visibility:true,title:true,summary:true,
      dateKey:true,untilKey:true,approximate:true,featured:true,topic:true,links:true,mapReview:true,photos:true},
    where:{and:[pub,{id:{equals:id}}]}})
  const doc=docs[0],owner=relationshipID(doc?.owner)
  if(!doc||!owner||!doc.dateKey)return null
  const access=await authorize({...doc,resource:'moment'},cms.secret)
  if(!access||access==='locked')return access
  const photos=albumPhotos(doc.photos)
  return photos?{doc,photos,owner,cms}:null
}

export async function momentImage(raw:string,image:string,small:boolean){
  const item=await edition(raw)
  if(!item||item==='locked')return missing()
  const id=image==='cover'?coverOf(item.photos)?.id:relationshipID(image)
  if(!id||!item.photos.some(p=>p.id===id))return missing()
  return mediaImage(item.owner,id,small)
}

async function links(list:Reference[],owner:number,review:unknown){
  const cms=await getPayload({config})
  const found=new Map<string,string>()
  for(const kind of ['posts','albums','music','videos'] as const){
    const ids=list.filter(r=>r.kind===kind).map(r=>r.id)
    if(!ids.length)continue
    const {docs}=await cms.find({collection:kind,depth:0,limit:ids.length,draft:false,overrideAccess:true,select:{title:true},
      where:{and:[pub,{owner:{equals:owner}},{visibility:{equals:'public'}},{id:{in:ids}}]}})
    for(const d of docs)found.set(kind+':'+d.id,d.title)
  }
  const map=list.filter(isMap)
  if(map.length&&review&&typeof review==='object'&&'stamp'in review&&typeof review.stamp==='string'&&'approved'in review&&review.approved){
    const view=await snapshot(cms.db,map),stamps=review.stamp.split('.')
    map.forEach((r,i)=>{
      const target=mapTarget(view,r,owner)
      if(target&&stamps[i]===target.stamp)found.set(refKey(r),target.title)
    })
  }
  return list.flatMap(r=>{
    const title=found.get(refKey(r))
    const prefix=isMap(r)?'map/'+r.kind:r.kind==='posts'?'p':r.kind
    return title?[{kind:r.kind,title,url:'/'+prefix+'/'+r.id}]:[]
  })
}

export async function momentDetail(raw:string):Promise<Story|'locked'|null>{
  const item=await edition(raw)
  if(!item||item==='locked')return item
  const {doc,photos,owner,cms}=item
  const {docs}=await cms.find({collection:'users',overrideAccess:true,depth:0,where:{id:{equals:owner}},select:{name:true},limit:1})
  return {id:doc.id,title:doc.title,summary:doc.summary??'',date:doc.dateKey!,until:doc.untilKey??'',approx:!!doc.approximate,
    topic:doc.topic??'life',featured:!!doc.featured,author:docs[0]?.name??'',restricted:doc.visibility!=='public',
    links:await links(references(doc.links)??[],owner,doc.mapReview),
    photos:photos.map((f,i)=>{
      const src=path(doc.id)+f.id
      return {src,thumb:src+'?thumb=1',caption:f.caption??'',alt:f.caption||'时光配图 '+(i+1)}
    })}
}

// Public travel detail only. Match the exact approved edition BEFORE the limit.
export async function memories(ref:Reference,view:Awaited<ReturnType<typeof snapshot>>,owner:number){
  const {db}=await getPayload({config})
  const target=mapTarget(view,ref,owner)
  if(!target)return []
  const {rows}=await db.drizzle.$client.execute({sql:`SELECT id,title,date_key FROM moments
    WHERE owner_id=? AND ${listed} AND backlink=1 AND json_extract(map_review,'$.approved')!=''
      AND instr('.'||json_extract(map_review,'$.stamp')||'.',?)>0
    ORDER BY date_key DESC,id DESC LIMIT 12`,args:[owner,'.'+target.stamp+'.']})
  return rows.map(r=>({id:Number(r.id),title:String(r.title),date:String(r.date_key)}))
}
