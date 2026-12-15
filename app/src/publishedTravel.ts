import {getPayload} from 'payload'
import config from '@payload-config'
import {authorize} from './published'
import {relationshipID} from './access'
import {catalog} from './atlasCatalog'
import {position,projection,stops,works,type Atlas,type JourneyKind,type Pin,type Route} from './travelRules'

const published={_status:{equals:'published'}}
function identifier(raw:string){
  const id=relationshipID(raw)
  return id&&String(id)===raw?id:null
}
export async function travelGate(resource:JourneyKind,raw:string){
  const id=identifier(raw)
  if(!id)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:resource,draft:false,depth:0,limit:1,overrideAccess:true,showHiddenFields:true,
    where:{and:[published,{id:{equals:id}}]},select:{owner:true,visibility:true,createdAt:true,updatedAt:true,readingDigest:true}})
  return docs[0]?{...docs[0],resource}:null
}

function pin(id:number,title:string,raw:unknown,visibility:string):Pin|null{
  const p=position(raw,id,visibility,true)
  if(!p)return null
  const city=p.city?catalog().cities.get(p.city):undefined
  if(p.city&&!city)return null
  const safe=projection(p,city,city?catalog().capitals.get(city.code):undefined)
  return safe?{id,title,...safe}:null
}
function parse(value:unknown){
  try{return JSON.parse(String(value))}catch{return null}
}
// Read published tables, never the newest draft. Both kinds come from one
// SQLite statement. Filter entire itineraries BEFORE computing counts or paths.
async function snapshot(){
  const {db}=await getPayload({config})
  const {rows}=await db.drizzle.$client.execute(`
    WITH visible AS MATERIALIZED (
      SELECT id,title,owner_id,position,
        (SELECT a.id FROM json_each(places.works) w JOIN albums a
         ON a.id=json_extract(w.value,'$.id') AND a.owner_id=places.owner_id
         WHERE json_extract(w.value,'$.kind')='albums' AND a._status='published' AND a.visibility='public'
         ORDER BY w.key LIMIT 1) AS album
      FROM places
      WHERE _status='published' AND visibility='public' AND json_extract(position,'$.mode')!='hidden'
      ORDER BY id DESC LIMIT 2000
    )
    SELECT 0 AS trip,id,title,owner_id,position AS value,album FROM visible
    UNION ALL SELECT * FROM (SELECT 1 AS trip,id,title,owner_id,stops AS value,NULL AS album FROM trips t
      WHERE _status='published' AND visibility='public' AND NOT EXISTS (
        SELECT 1 FROM json_each(t.stops) AS s LEFT JOIN visible p
          ON p.id=json_extract(s.value,'$.place') AND p.owner_id=t.owner_id WHERE p.id IS NULL
      ) ORDER BY id DESC LIMIT 1000)`)
  const places=new Map<number,Pin>(),owners=new Map<number,number>(),trips:Route[]=[]
  for(const row of rows){
    if(row.trip||!row.owner_id)continue
    const id=Number(row.id),safe=pin(id,String(row.title),parse(row.value),'public')
    if(safe){
      if(row.album)safe.image='/albums/'+Number(row.album)+'/photos/cover?thumb=1'
      places.set(id,safe);owners.set(id,Number(row.owner_id))
    }
  }
  for(const row of rows){
    if(!row.trip||!row.owner_id)continue
    const list=stops(parse(row.value))
    if(list?.length&&list.every(s=>owners.get(s.place)===row.owner_id)){
      trips.push({id:Number(row.id),title:String(row.title),stops:list})
    }
  }
  return {places,owners,trips}
}

export async function atlas():Promise<Atlas>{
  const {places,trips}=await snapshot()
  return {places:[...places.values()],trips}
}
async function related(raw:unknown,owner:number){
  const cms=await getPayload({config})
  const list=works(raw)??[]
  const cards=new Map<string,{title:string;url:string}>()
  for(const kind of ['posts','albums','videos'] as const){
    const ids=list.filter(w=>w.kind===kind).map(w=>w.id)
    if(!ids.length)continue
    const {docs}=await cms.find({collection:kind,draft:false,depth:0,limit:ids.length,overrideAccess:true,
      where:{and:[published,{visibility:{equals:'public'}},{owner:{equals:owner}},{id:{in:ids}}]},select:{title:true}})
    for(const d of docs)cards.set(kind+d.id,{title:d.title,url:'/'+(kind==='posts'?'p':kind)+'/'+d.id})
  }
  return list.flatMap(w=>{
    const card=cards.get(w.kind+w.id)
    return card?[{kind:w.kind,...card}]:[]
  })
}
export async function travelDetail(resource:JourneyKind,raw:string){
  const id=identifier(raw)
  if(!id)return null
  const cms=await getPayload({config})
  const {docs}=await cms.find({collection:resource,draft:false,depth:0,limit:1,overrideAccess:true,where:{and:[published,{id:{equals:id}}]}})
  const doc=docs[0],owner=relationshipID(doc?.owner)
  if(!doc||!owner)return null
  const auth=await authorize({...doc,resource},cms.secret)
  if(!auth||auth==='locked')return auth
  const restricted=doc.visibility!=='public'
  const base={id,kind:resource,restricted,title:doc.title,summary:doc.summary??'',works:await related(doc.works,owner)}
  if(resource==='places'&&'position'in doc){
    const safe=pin(id,doc.title,doc.position,doc.visibility)
    const visits=safe&&!restricted?(await snapshot()).trips.flatMap(t=>t.stops.filter(s=>s.place===id)
      .map(s=>({id:t.id,title:t.title,arrival:s.arrival,departure:s.departure}))):[]
    return {...base,places:safe?[safe]:[],stops:[],visits}
  }
  const list='stops'in doc?stops(doc.stops):null
  if(!list?.length)return null
  // Trip grants never confer access to a protected stop. Suppress even the
  // number and order if a place is hidden, withdrawn or belongs to another user.
  const {places,owners}=await snapshot()
  const readable=list.every(s=>owners.get(s.place)===owner)
  if(!readable&&!restricted)return null
  return {...base,places:readable?[...new Set(list.map(s=>places.get(s.place)!))]:[],stops:readable?list:[],visits:[]}
}
