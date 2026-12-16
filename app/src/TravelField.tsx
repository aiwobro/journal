'use client'

import {useAuth,useDocumentInfo,useField,useFormFields} from '@payloadcms/ui'
import {useEffect,useState} from 'react'
import {sources,type Source,type Reference} from './momentRules'
import {relationshipID} from './access'
import {consent,modes,workNames,type City,type Position,type Stop} from './travelRules'

type Props={path:string;readOnly?:boolean}
type Choice=City&{region?:string}
function label(c:Choice){
  return [c.zh,c.name,c.code].filter(Boolean).join(' · ')
}

export function PositionField({path,readOnly}:Props){
  const {value,setValue}=useField<Position>({path})
  const {id,data}=useDocumentInfo()
  const revision=useFormFields(([fields])=>fields.updatedAt?.value)??data?.updatedAt
  const visibility=String(useFormFields(([fields])=>fields.visibility?.value)??'private')
  const p=value??{mode:'hidden'}
  const [city,select]=useState<Choice>()
  const [matches,list]=useState<Choice[]>([])
  const [q,search]=useState('')
  const [notice,status]=useState('')
  const expected=consent(Number(id),visibility,p)
  function update(change:Partial<Position>){setValue({...p,confirmation:undefined,confirmedRevision:undefined,...change})}
  useEffect(()=>{
    const ctl=new AbortController()
    const timer=setTimeout(async()=>{
      try{
        status('')
        if(!p.city)select(undefined)
        if(!q&&!p.city){list([]);return}
        const res=await fetch('/studio-cities',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(q?{q}:{id:p.city}),signal:ctl.signal})
        if(!res.ok)throw Error()
        const rows:Choice[]=await res.json()
        if(ctl.signal.aborted)return
        if(q){list(rows);if(!rows.length)status('未找到，请尝试英文名称。')}
        else{select(rows[0]);list([])}
      }catch{if(!ctl.signal.aborted)status('城市库暂不可用，请稍后重试。')}
    },280)
    return ()=>{clearTimeout(timer);ctl.abort()}
  },[p.city,q])
  return <fieldset className="travelEdit" disabled={readOnly}>
    <legend>位置与展示精度</legend>
    <p>不请求设备定位。选择城市不会改动私有坐标。仅地点文字不打点；隐藏位置不进入足迹列表，标题与手记仍按可见范围展示。</p>
    <label>展示精度<select aria-label="展示精度" value={p.mode} onChange={e=>update({mode:e.target.value as Position['mode']})}>
      {Object.entries(modes).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
    <label>搜索本地城市库<input type="search" value={q} maxLength={60} placeholder="中文或当地名称，如 杭州 / Kyoto"
      onChange={e=>{search(e.target.value);list([])}}/></label>
    <span role="status">{notice}</span>
    <div>{matches.map(c=><button type="button" key={c.id} onClick={()=>{update({city:c.id});select(c);search('');list([])}}>{label(c)} · {c.lat}, {c.lon}</button>)}</div>
    {p.city&&<p>已选：{city?label(city):'#'+p.city} <button type="button" onClick={()=>update({city:undefined})}>清除城市</button></p>}
    {city&&p.mode==='region'&&<p>只展示国家或地区，以首府作为示意点：{city.region||'无，请更换精度'}。</p>}
    <p>私有坐标（可选）· WGS84 十进制度，最多 7 位小数。请勿直接填写 GCJ-02 或 BD-09。历史版本会保留输入。</p>
    {(['lat','lon'] as const).map(key=><label key={key}>{key==='lat'?'纬度（−90 至 90）':'经度（−180 至 180）'}
      <input type="text" autoComplete="off" maxLength={12} value={p[key]??''} onChange={e=>update({[key]:e.target.value.trim()})}/></label>)}
    {p.mode==='exact'&&<div role="alert"><strong>警告：所有能阅读此地点的人都能获得完整坐标，包括地图和关联路线。请勿公开住所或实时位置。</strong>
      <label><input type="checkbox" disabled={!expected} checked={!!expected&&p.confirmation===expected}
        onChange={e=>update({confirmation:e.target.checked?expected:undefined,confirmedRevision:String(revision)})}/> 我确认向当前可见范围展示本地点的精确坐标</label>
      {!expected&&<p>请先补全坐标并保存为草稿，再确认。</p>}</div>}
    <small>城市参考：GeoNames · CC BY 4.0 · 节选、译名与坐标取整，请核对同名地点。</small>
  </fieldset>
}

type Item={id:number;title:string}
export function LinksField({path,readOnly}:Props){
  const travel=path==='stops'
  const namesByKind=path==='links'?sources:workNames
  const {value,setValue}=useField<(Reference|Stop)[]>({path})
  const rows=value??[]
  const {user}=useAuth()
  const {data}=useDocumentInfo()
  const owner=relationshipID(data?.owner)??user?.id
  const [kind,choose]=useState<Source>(travel?'places':'posts')
  const [page,turn]=useState(1)
  const [items,show]=useState<Item[]>([])
  const [more,next]=useState(false)
  const [error,fail]=useState(false)
  const [retry,refresh]=useState(0)
  const [titles,names]=useState<Record<string,string>>({})
  const key=(row:Reference|Stop)=>'place'in row?'places:'+row.place:row.kind+':'+row.id
  const ids=rows.map(key).sort().join(',')
  useEffect(()=>{
    if(!owner)return
    const task=new AbortController()
    fail(false)
    async function load(type:string,query:string){
      const res=await fetch('/api/'+type+'?depth=0&select[title]=true&where[owner][equals]='+owner+'&'+query,
        {signal:task.signal,cache:'no-store'})
      if(!res.ok)throw Error()
      return res.json()
    }
    async function run(){
      const result=await load(kind,'page='+page+'&limit=8&'+(travel?'draft=true':'draft=false&where[_status][equals]=published&where[visibility][equals]=public'))
      if(!task.signal.aborted){show(result.docs);next(result.hasNextPage)}
      const titles:Record<string,string>={}
      for(const type of travel?['places']:Object.keys(namesByKind)){
        const keys=ids.split(',').filter(s=>s.startsWith(type+':')).map(s=>s.split(':')[1])
        if(!keys.length)continue
        const result=await load(type,'limit=40&draft=true&where[id][in]='+keys.join(','))
        for(const row of result.docs)titles[type+':'+row.id]=row.title
      }
      if(!task.signal.aborted)names(titles)
    }
    run().catch(()=>{if(!task.signal.aborted)fail(true)})
    return ()=>task.abort()
  },[kind,owner,page,ids,retry,travel,namesByKind])
  function move(i:number,d:number){
    const copy=rows.slice()
    copy.splice(i+d,0,...copy.splice(i,1))
    setValue(copy)
  }
  return <fieldset disabled={readOnly} className="travelEdit">
    <legend>{travel?'到访与路线 · 最多 40 站':'关联作品 · 最多 24 篇'}</legend>
    <p>{travel?'单站即一次到访，可重复添加。日期随旅程展示，可留空。只有全部站点都公开且未隐藏位置，旅程才进入公开地图。连线按下列顺序，不代表真实轨迹。':'只可添加本作者已公开发布的作品。下架后不再展示；移除关联不影响原作。'}</p>
    {!travel&&<select aria-label="作品类型" value={kind} onChange={e=>{show([]);choose(e.target.value as Source);turn(1)}}>
      {Object.entries(namesByKind).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>}
    <div>{items.map(item=><button type="button" key={item.id} disabled={rows.length>=(travel?40:24)||!travel&&rows.some(r=>key(r)===kind+':'+item.id)}
      onClick={()=>setValue([...rows,travel?{place:item.id,arrival:'',departure:''}:{id:item.id,kind}])}>＋ {item.title||'#'+item.id}</button>)}</div>
    {error?<button type="button" onClick={()=>refresh(retry+1)}>读取失败，重试</button>:<div>
      {page>1&&<button type="button" onClick={()=>{show([]);turn(page-1)}}>上一页</button>}
      {more&&<button type="button" onClick={()=>{show([]);turn(page+1)}}>下一页</button>}</div>}
    {rows.map((row,i)=><section key={i}>
      <strong>{i+1} · {'kind'in row?sources[row.kind]+' · ':''}{titles[key(row)]||key(row)}</strong>
      {'place'in row&&<div>{(['arrival','departure'] as const).map(k=><label key={k}>{k==='arrival'?'到访':'离开'}
        <input type="date" value={row[k]} onChange={e=>setValue(rows.map((r,j)=>i===j?{...r,[k]:e.target.value}:r))}/></label>)}</div>}
      <button type="button" disabled={!i} onClick={()=>move(i,-1)}>上移</button>
      <button type="button" disabled={i===rows.length-1} onClick={()=>move(i,1)}>下移</button>
      <button type="button" onClick={()=>setValue(rows.filter((_,j)=>j!==i))}>移除</button>
    </section>)}
  </fieldset>
}
