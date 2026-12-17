import {APIError,type CollectionBeforeChangeHook,type CollectionConfig,type Field,type PayloadRequest} from 'payload'
import {own,signedIn} from './access'
import {albumPhotos} from './albumRules'
import {snapshot,mapTarget} from './atlasSnapshot'
import {cleanDates,visibleDates,isMap,linkConsent,references,topics,sources,type Source} from './momentRules'

type ImageCheck=(req:PayloadRequest,owner:number,ids:Set<number>)=>Promise<void>
function validate(checkImages:ImageCheck):CollectionBeforeChangeHook{
  return async({data,req,originalDoc})=>{
    const previous=originalDoc??{},restoring=!!req.context.restoringPost
    const publish=data._status==='published'
    const field=(key:string,fallback:unknown)=>data[key]===undefined?previous[key]??fallback:data[key]
    const dates=cleanDates(field('dates',{}))
    if(!dates)throw new APIError('请检查日期及显示精度。',400)
    if(restoring)dates.display=4
    const view=visibleDates(dates)
    if(publish&&!view)throw new APIError('请填写有效的发生日期；结束不得早于开始，未来计划请保存为草稿。',400)
    data.dates=dates
    // Ignore every submitted derived value, including historical ones.
    data.dateKey=view?.date??null
    data.untilKey=view?.until??null
    data.approximate=view?.approx??false
    data.listed=!restoring&&data.visibility==='public'&&field('listed',false)===true
    data.backlink=data.listed&&field('backlink',false)===true
    data.featured=field('featured',false)===true
    data.topic=field('topic','life')
    if(typeof data.topic!=='string'||!Object.hasOwn(topics,data.topic))throw new APIError('请选择分类。',400)
    for(const [key,limit] of [['title',160],['summary',3000]] as const){
      const value=field(key,'')
      if(value!=null&&(typeof value!=='string'||value.length>limit))throw new APIError('请检查标题或短记。',400)
    }
    const photos=albumPhotos(restoring?[]:field('photos',[]))
    if(!photos||photos.length>12)throw new APIError('最多添加 12 张不同的照片。',400)
    if(photos.length)await checkImages(req,data.owner,new Set(photos.map(p=>p.id)))
    data.photos=photos.map(({id,caption,cover})=>({id,caption,cover}))
    const refs=references(restoring?[]:field('links',[]))
    if(!refs)throw new APIError('最多关联 24 份不重复的作品。',400)
    data.links=refs
    const old=references(previous.links)??[]
    for(const kind of Object.keys(sources) as Source[]){
      const ids=refs.filter(r=>r.kind===kind&&(publish||!old.some(o=>o.kind===kind&&o.id===r.id))).map(r=>r.id)
      if(!ids.length)continue
      const result=await req.payload.count({collection:kind,req,overrideAccess:false,where:{and:[
        {owner:{equals:data.owner}},{id:{in:ids}},{_status:{equals:'published'}},{visibility:{equals:'public'}}]}})
      if(result.totalDocs!==ids.length)throw new APIError('只可关联本作者公开发布的作品，请移除失效关联。',403)
    }
    const travel=refs.filter(isMap)
    const review=field('mapReview',{})
    data.mapReview={}
    if(travel.length){
      const atlas=await snapshot(req.payload.db,travel)
      const stamps=travel.map(r=>mapTarget(atlas,r,data.owner)?.stamp)
      const stamp=stamps.every(Boolean)?stamps.join('.'):''
      const expected=linkConsent(previous.id,data.visibility,data.listed,data.backlink,dates,refs,stamp)
      const approved=!!expected&&review?.approved===expected&&previous.mapReview?.stamp===stamp&&
        (previous.mapReview?.approved===expected||review.revision===previous.updatedAt)
      if(publish&&!approved)throw new APIError('请先保存草稿，核对地点、完整旅程、日期和可见范围，再确认关联。',400)
      data.mapReview={stamp,approved:approved?expected:''}
    }
    return data
  }
}

export function momentCollection(fields:Field[],hooks:NonNullable<CollectionConfig['hooks']>,owner:Field,checkImages:ImageCheck):CollectionConfig{
  return {
    slug:'moments',labels:{singular:'时光',plural:'山外时光'},
    admin:{useAsTitle:'title',hideAPIURL:true,defaultColumns:['title','topic','visibility','listed','owner','_status'],
      components:{edit:{UnpublishButton:'./WritingStatus#Unpublish'}}},
    access:{read:own(),create:signedIn,update:own(),readVersions:own('version.owner'),delete:()=>false},
    versions:{drafts:{autosave:{interval:1800,showSaveDraftButton:true}},maxPerDoc:30},
    disableDuplicate:true,
    hooks:{...hooks,beforeChange:[...hooks.beforeChange!,validate(checkImages)]},
    fields:[...fields,
      {name:'summary',label:'短记',type:'textarea',maxLength:3000,admin:{description:'文字、图注随时光展示。请核对是否透露具体日期、位置或实时行程。'}},
      {name:'dates',label:'发生时间',type:'json',defaultValue:{start:'',display:4},admin:{components:{Field:'./MomentField#DateField'}}},
      {name:'dateKey',type:'text',hidden:true,index:true},
      {name:'untilKey',type:'text',hidden:true},
      {name:'approximate',type:'checkbox',hidden:true,defaultValue:false},
      {name:'topic',label:'分类',type:'select',defaultValue:'life',options:Object.entries(topics).map(([value,label])=>({value,label}))},
      {name:'featured',label:'重要节点 · 年度精选',type:'checkbox',defaultValue:false},
      {name:'listed',label:'列入作者的公开时光页',type:'checkbox',defaultValue:false,
        admin:{description:'仅公开发布时生效。勾选将同时列出作者名称。不勾选的公开记录仍可直接访问。',condition:(_,s)=>s.visibility==='public'}},
      {name:'backlink',label:'允许从关联的公开足迹回看此时光',type:'checkbox',defaultValue:false,
        admin:{condition:(_,s)=>s.visibility==='public'&&!!s.listed}},
      {name:'photos',type:'json',label:'配图',defaultValue:[],admin:{components:{Field:'./AlbumField#AlbumField'}}},
      {name:'links',type:'json',label:'关联作品',defaultValue:[],admin:{components:{Field:'./TravelField#LinksField'}}},
      {name:'mapReview',type:'json',label:'确认足迹',defaultValue:{},admin:{components:{Field:'./MomentField#ReviewField'}}},
      {...owner}],
  }
}
