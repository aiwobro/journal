import {getPayload} from 'payload'
import config from '@payload-config'
import {authorize} from './published'
import {relationshipID} from './access'
import {memories} from './publishedMoment'
import {pin,snapshot as readAtlas} from './atlasSnapshot'
import {stops,works,type Atlas,type JourneyKind} from './travelRules'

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

async function snapshot(){
  return readAtlas((await getPayload({config})).db)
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
    const view=safe&&!restricted?await snapshot():null
    const visits=view?view.trips.flatMap(t=>t.stops.filter(s=>s.place===id)
      .map(s=>({id:t.id,title:t.title,arrival:s.arrival,departure:s.departure}))):[]
    return {...base,places:safe?[safe]:[],stops:[],visits,memories:view?await memories({kind:resource,id},view,owner):[]}
  }
  const list='stops'in doc?stops(doc.stops):null
  if(!list?.length)return null
  // Trip grants never confer access to a protected stop. Suppress even the
  // number and order if a place is hidden, withdrawn or belongs to another user.
  const view=await snapshot()
  const {places,owners}=view
  const readable=list.every(s=>owners.get(s.place)===owner)
  if(!readable&&!restricted)return null
  return {...base,places:readable?[...new Set(list.map(s=>places.get(s.place)!))]:[],stops:readable?list:[],visits:[],memories:restricted?[]:await memories({kind:resource,id},view,owner)}
}
