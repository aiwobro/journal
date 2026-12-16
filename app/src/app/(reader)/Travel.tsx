'use client'

import {useLayoutEffect,useState} from 'react'
import {Header,useMomentOrigin} from './Browse'
import {Footer} from './Journal'
import {AtlasMap,frame,world} from './AtlasMap'
import {modes,workNames,type Atlas,type Pin,type JourneyKind,type Stop,type WorkKind} from '../../travelRules'

const url=(root:string,kind:JourneyKind,id:number)=>root==='/'?'/map/'+kind+'/'+id:root+'?'+kind+'='+id
const label=(p:Pin)=>[p.country,p.city,modes[p.precision]].filter(Boolean).join(' · ')
const dates=(s:Pick<Stop,'arrival'|'departure'>)=>[s.arrival,s.departure].filter(Boolean).join(' — ')||'未记日期'
const unique=(items:string[])=>[...new Set(items.filter(Boolean))].sort()
const defaults={year:'',country:'',city:'',trip:'',selected:0,view:world,showMap:true,limit:12}
// Memory only. No coordinates in URLs or persistent storage. Ignore obsolete views
// if the public points have changed since the last navigation.
let last:{state:typeof defaults;signature:string;anchor:string}|undefined
export function Travel({atlas,root='/'}:{atlas:Atlas;root?:string}){
  const [state,set]=useState(defaults)
  const {year,country,city,trip,selected,view,showMap,limit}=state
  const signature=JSON.stringify(atlas.places.map(p=>[p.id,p.point]))
  useLayoutEffect(()=>{
    if(!last||last.signature!==signature){last=undefined;return}
    const {state,anchor}=last
    set(state)
    const handle=requestAnimationFrame(()=>{
      const target=document.getElementById(anchor)
      target?.focus({preventScroll:true})
      if(target&&(target.getBoundingClientRect().bottom<80||target.getBoundingClientRect().top>innerHeight))target.scrollIntoView({block:'center',behavior:'instant'})
    })
    return ()=>cancelAnimationFrame(handle)
  },[signature])
  function change(patch:Partial<typeof defaults>){set(old=>({...old,...patch}))}
  function remember(anchor:string){last={state,signature,anchor}}
  const route=atlas.trips.find(t=>String(t.id)===trip)
  const visits=(route?[route]:atlas.trips).flatMap(t=>t.stops)
  const seen=new Set(visits.filter(s=>!year||s.arrival.startsWith(year)).map(s=>s.place))
  const places=atlas.places.filter(p=>(!country||p.country===country)&&(!city||p.city===city)&&(!(trip||year)||seen.has(p.id)))
  const ids=new Set(places.map(p=>p.id))
  const count=visits.filter(s=>ids.has(s.place)&&(!year||s.arrival.startsWith(year))).length
  const current=places.find(p=>p.id===selected)??places[0]
  const years=unique(atlas.trips.flatMap(t=>t.stops.map(s=>s.arrival.slice(0,4)))).reverse()
  const countries=unique(atlas.places.map(p=>p.country))
  const cities=unique(atlas.places.filter(p=>!country||p.country===country).map(p=>p.city))
  const complete=route?.stops.every(s=>ids.has(s.place)&&(!year||s.arrival.startsWith(year)))
  function filter(key:'city'|'country'|'year',name:string,values:string[]){
    return <select aria-label={name} value={state[key]} onChange={e=>change({[key]:e.target.value,...(key==='country'?{city:''}:{}),selected:0,limit:12,view:world})}>
      <option value="">全部{name}</option>{values.map(v=><option key={v}>{v}</option>)}
    </select>
  }
  return <div id="top"><Header travel root={root}/><main className="travelPage wrap">
    <div className="travelHead"><div><span className="eyebrow">行旅志　/　ATLAS</span><h1>山外足迹</h1></div>
      <p>{root==='/'?'走过的地方，留下的故事。':'虚构群岛 · 旅行示意，非真实地理'}</p></div>
    <div className="travelFilters">
      {filter('year','年份',years)}{filter('country','国家或地区',countries)}{filter('city','城市',cities)}
      <select aria-label="旅程" value={trip} onChange={e=>{
        const id=e.target.value,t=atlas.trips.find(t=>String(t.id)===id)
        change({...defaults,showMap,trip:id,view:t?frame(atlas.places.filter(p=>t.stops.some(s=>s.place===p.id))):world,selected:t?.stops[0]?.place??0})
      }}><option value="">全部旅程</option>{atlas.trips.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
      <button onClick={()=>set(defaults)}>重置</button><button onClick={()=>change({showMap:!showMap})}>{showMap?'仅看列表':'展开地图'}</button>
    </div>
    {showMap&&<div className="atlasGrid"><AtlasMap demo={root!=='/'} places={places} stops={complete&&route?route.stops:[]} current={current?.id}
      pick={selected=>change({selected})} view={view} move={view=>change({view})}/>
      <aside aria-live="polite">{current?.image&&<img key={current.image} src={current.image} alt="" onError={e=>{e.currentTarget.hidden=true}}/>}<span className="eyebrow">此刻停留</span>
        {current?<><h2>{current.title}</h2><p>{label(current)}</p>
          <a id="chosen" onClick={()=>remember('chosen')} className="travelLink" href={url(root,'places',current.id)}>翻开地点手记 →</a></>:<p>这里还没有公开的足迹。</p>}
        {route&&<a id="chosenTrip" onClick={()=>remember('chosenTrip')} className="travelLink" href={url(root,'trips',route.id)}>旅程 · {route.title} →</a>}
      </aside></div>}
    <div className="travelStats" role="status">{places.length} 处地点　·　{unique(places.map(p=>p.country)).length} 个国家或地区　·　{count} 次到访</div>
    <div className="memoryCards">{places.slice(0,limit).map((p,i)=><a className="travelLink" key={p.id} id={'place-'+p.id}
      href={url(root,'places',p.id)} onClick={()=>remember('place-'+p.id)}>{p.image&&<img src={p.image} alt="" loading="lazy" onError={e=>{e.currentTarget.hidden=true}}/>}<small>{String(i+1).padStart(2,'0')}　/　{label(p)}</small><h3>{p.title}　↗</h3></a>)}</div>
    {places.length>limit&&<button className="travelMore" onClick={()=>change({limit:limit+12})}>更多地点 ↓</button>}
    {atlas.trips.length>0&&<section className="travelLinks"><h2>沿途手记</h2>{atlas.trips.filter(t=>(!trip||String(t.id)===trip)&&t.stops.some(s=>ids.has(s.place)&&(!year||s.arrival.startsWith(year)))).map(t=>
      <a id={'trip-'+t.id} key={t.id} className="travelLink" onClick={()=>remember('trip-'+t.id)} href={url(root,'trips',t.id)}>{t.title}<span>查看旅程 →</span></a>)}</section>}
  </main><Footer root={root}/></div>
}

type Memory={memories?:{id:number;title:string;date:string}[];id:number;kind:JourneyKind;title:string;restricted:boolean;summary:string;places:Pin[];stops:Stop[];
  visits:{id:number;title:string;arrival:string;departure:string}[];works:{title:string;kind:WorkKind;url:string}[]}
export function TravelDetail({item,root='/'}:{item:Memory;root?:string}){
  const time=useMomentOrigin()
  const {places,stops,visits,works,memories}=item
  const [view,move]=useState(()=>frame(places))
  const [id,pick]=useState(places[0]?.id)
  const p=places.find(p=>p.id===id)
  return <div id="top"><Header travel root={root}/><main className="travelPage column" data-restricted={item.restricted||undefined}>
    <a className="travelLink" href={time||(root==='/'?'/map':root+'?map=1')}>← {time?'返回时光':'返回山外足迹'}</a>
    <div className="travelHead"><h1>{item.title}</h1></div><p className="travelText">{item.summary}</p>
    {places.some(p=>p.point)&&<AtlasMap demo={root!=='/'} places={places} stops={stops} current={id} pick={pick} view={view} move={move}/>}
    {p&&<p className="travelStats" role="status">{item.kind==='trips'&&<a className="travelLink" href={url(root,'places',p.id)}>{p.title} ↗　</a>}{label(p)}
      {p.precision==='exact'&&p.point&&' · WGS84 '+p.point.lat+', '+p.point.lon}</p>}
    {stops.length>0&&<section className="travelLinks"><h2>沿途停留</h2>{stops.map((s,i)=><a key={i} className="travelLink" href={url(root,'places',s.place)}>
      {i+1}　{places.find(p=>p.id===s.place)?.title}<span>{dates(s)} →</span></a>)}</section>}
    {visits.length>0&&<section className="travelLinks"><h2>到访记忆</h2>{visits.map((v,i)=><a key={i} className="travelLink" href={url(root,'trips',v.id)}>{v.title}<span>{dates(v)} →</span></a>)}</section>}
    {!!memories?.length&&<section className="travelLinks"><h2>彼时的时光</h2>{memories.map(m=>
      <a key={m.id} className="timeLink" href={root==='/'?'/timeline/'+m.id:root+'?moment='+m.id}>{m.title}<span>{m.date} →</span></a>)}</section>}
    {works.length>0&&<section className="travelLinks"><h2>在这里留下的作品</h2>{works.map(w=><a key={w.url} className="travelLink" href={w.url}>{w.title}<span>{workNames[w.kind]} →</span></a>)}</section>}
  </main><Footer root={root}/></div>
}
