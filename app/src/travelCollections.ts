import {APIError,type CollectionBeforeChangeHook,type CollectionConfig,type Field} from 'payload'
import {own,signedIn} from './access'
import {catalog} from './atlasCatalog'
import {position,stops,works,type JourneyKind,type Position,type WorkKind} from './travelRules'

const validate:CollectionBeforeChangeHook=async({collection,req,data,originalDoc})=>{
  const restoring=!!req.context.restoringPost
  const publishing=data._status==='published'
  const previous=originalDoc??{}
  const field=(key:string,empty:unknown)=>data[key]===undefined?previous[key]??empty:data[key]
  for(const [key,limit] of [['title',160],['summary',1000]] as const){
    const value=field(key,'')
    if(value!=null&&(typeof value!=='string'||value.length>limit))throw new APIError('请检查标题或介绍。',400)
  }
  const check=async(kind:WorkKind|'places',ids:number[])=>{
    const keys=[...new Set(ids)]
    if(!keys.length)return
    const result=await req.payload.count({collection:kind,req,overrideAccess:false,
      where:{and:[{id:{in:keys}},{owner:{equals:data.owner}},
        ...((kind!=='places'||data.visibility==='public'&&publishing)?
          [{_status:{equals:'published'}},{visibility:{equals:'public'}}]:[])]}})
    if(result.totalDocs!==keys.length)throw new APIError('请移除无效关联。作品须由同一作者公开发布，公开旅程只能引用本人公开地点。',403)
  }
  // Never reintroduce historical consent, coordinates or obsolete associations.
  if(collection.slug==='places'){
    const input:Position=restoring?{mode:'hidden'}:field('position',{mode:'hidden'}) as Position
    const p=position(input,previous.id,data.visibility,publishing)
    // A previously accepted pair may remain active, but a retired confirmation
    // copied from an older draft must never reactivate a changed permission.
    if(p?.confirmation && previous.position?.confirmation!==p.confirmation &&
       (!previous.updatedAt||input.confirmedRevision!==previous.updatedAt)){
      throw new APIError('编辑版本已变更，请重新确认精确位置。',400)
    }
    if(!p)throw new APIError('检查城市、WGS84 经纬度及精确位置确认。首次启用精确展示请先保存草稿。',400)
    if(p.city){
      const {cities,capitals}=catalog(),city=cities.get(p.city)
      if(!city||publishing&&p.mode==='region'&&!capitals.has(city.code))throw new APIError('未知城市或无地区代表点，请重新选择。',400)
    }
    data.position=p
  }else{
    const rows=stops(restoring?[]:field('stops',[]))
    if(!rows||publishing&&!rows.length)throw new APIError('旅程需 1–40 次停留，请检查到访日期和离开日期。',400)
    const before=stops(previous.stops)??[]
    await check('places',rows.filter(s=>publishing||!before.some(b=>b.place===s.place)).map(s=>s.place))
    data.stops=rows
  }
  const links=works(restoring?[]:field('works',[]))
  if(!links)throw new APIError('最多关联 24 篇不重复的作品。',400)
  const old=works(previous.works)??[]
  for(const kind of ['posts','albums','videos'] as const){
    await check(kind,links.filter(w=>w.kind===kind&&(publishing||!old.some(o=>o.kind===kind&&o.id===w.id))).map(w=>w.id))
  }
  data.works=links
  return data
}

export function travelCollection(slug:JourneyKind,fields:Field[],hooks:NonNullable<CollectionConfig['hooks']>,owner:Field):CollectionConfig{
  const place=slug==='places'
  const label=place?'足迹 · 地点':'足迹 · 旅程与到访'
  return {
    slug, labels:{singular:label,plural:label},
    admin:{useAsTitle:'title',hideAPIURL:true,defaultColumns:['title','visibility','owner','_status','updatedAt'],
      components:{edit:{UnpublishButton:'./WritingStatus#Unpublish'}}},
    access:{read:own(),create:signedIn,update:own(),readVersions:own('version.owner'),delete:()=>false},
    versions:{drafts:{autosave:{interval:1800,showSaveDraftButton:true}},maxPerDoc:30},
    disableDuplicate:true,
    hooks:{...hooks,beforeChange:[...hooks.beforeChange!,validate]},
    fields:[...fields,
      {name:'summary',label:place?'地点手记':'旅程手记',type:'textarea',maxLength:1000,
        admin:{description:'标题与手记随发布版展示。请勿在文字或关联作品中透露不想展示的位置及实时行程。'}},
      place?{name:'position',type:'json',label:'位置',defaultValue:{mode:'hidden'},admin:{components:{Field:'./TravelField#PositionField'}}}:
        {name:'stops',type:'json',label:'到访顺序',defaultValue:[],admin:{components:{Field:'./TravelField#LinksField'}}},
      {name:'works',type:'json',label:'关联作品',defaultValue:[],admin:{components:{Field:'./TravelField#LinksField'}}},
      {...owner}],
  }
}
