import type {Payload} from 'payload'
import {createHash} from 'node:crypto'
import {catalog} from './atlasCatalog'
import {position,projection,stops,type Pin,type Route} from './travelRules'
import {refKey,type Reference} from './momentRules'

export function pin(id:number,title:string,raw:unknown,visibility:string):Pin|null{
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
export async function snapshot(db:Payload["db"],refs?:Reference[],covers=true){
  // Timeline links need titles and revision stamps, not album covers. Narrow
  // only AFTER the global map limits; include every stop of a selected trip.
  const ids=(kind:'places'|'trips')=>refs?.filter(r=>r.kind===kind).map(r=>r.id)??[]
  const tripIds=ids('trips')
  const needTrips=!refs||tripIds.length>0
  const album=refs||!covers?'NULL':`(SELECT a.id FROM json_each(places.works) w JOIN albums a
    ON a.id=json_extract(w.value,'$.id') AND a.owner_id=places.owner_id
    WHERE json_extract(w.value,'$.kind')='albums' AND a._status='published' AND a.visibility='public'
    ORDER BY w.key LIMIT 1)`
  const {rows}=await db.drizzle.$client.execute({sql:`
    WITH visible AS MATERIALIZED (
      SELECT id,title,owner_id,updated_at,position,${album} AS album
      FROM places
      WHERE _status='published' AND visibility='public' AND json_extract(position,'$.mode')!='hidden'
      ORDER BY id DESC LIMIT 2000
    ), eligible AS (
      SELECT id,title,owner_id,updated_at,stops FROM trips t
      WHERE ${needTrips?'':'0 AND '}_status='published' AND visibility='public' AND NOT EXISTS (
        SELECT 1 FROM json_each(t.stops) AS s LEFT JOIN visible p
          ON p.id=json_extract(s.value,'$.place') AND p.owner_id=t.owner_id WHERE p.id IS NULL
      ) ORDER BY id DESC LIMIT 1000
    ), selected AS (
      SELECT * FROM eligible ${tripIds.length?'WHERE id IN (SELECT value FROM json_each(?))':''}
    )
    SELECT 0 AS trip,id,title,owner_id,updated_at,position AS value,album FROM visible
    ${refs?`WHERE id IN (SELECT value FROM json_each(?)
      UNION ALL SELECT json_extract(s.value,'$.place') FROM selected t,json_each(t.stops) s)`:''}
    UNION ALL SELECT 1,id,title,owner_id,updated_at,stops,NULL FROM selected`,
    args:refs?[...(tripIds.length?[JSON.stringify(tripIds)]:[]),JSON.stringify(ids('places'))]:[],
  })
  const versions=new Map<string,string>()
  const places=new Map<number,Pin>(),owners=new Map<number,number>(),trips:Route[]=[]
  for(const row of rows){
    if(row.trip||!row.owner_id)continue
    const id=Number(row.id),safe=pin(id,String(row.title),parse(row.value),'public')
    if(safe){
      if(row.album)safe.image='/albums/'+Number(row.album)+'/photos/cover?thumb=1'
      versions.set('places:'+id,String(row.updated_at))
      places.set(id,safe);owners.set(id,Number(row.owner_id))
    }
  }
  for(const row of rows){
    if(!row.trip||!row.owner_id)continue
    const list=stops(parse(row.value))
    if(list?.length&&list.every(s=>owners.get(s.place)===row.owner_id)){
      versions.set('trips:'+row.id,JSON.stringify([row.updated_at,...list.map(s=>versions.get('places:'+s.place))]))
      trips.push({id:Number(row.id),title:String(row.title),stops:list})
    }
  }
  return {places,owners,trips,versions}
}


// Internal revision stamps bind editorial approval to the complete published route.
// Never serialize the snapshot, owner map, revision stamps or stop dates into a moment.
export function mapTarget(view:Awaited<ReturnType<typeof snapshot>>,ref:Reference,owner:number){
  const {kind,id}=ref
  const revision=view.versions.get(refKey(ref))
  if(!revision)return
  const trip=kind==='trips'?view.trips.find(t=>t.id===id):undefined
  const target=trip??view.places.get(id)
  if(!target||view.owners.get(trip?trip.stops[0].place:id)!==owner)return
  return {title:target.title,stamp:createHash('sha256').update(refKey(ref)+':'+revision).digest('hex')}
}
