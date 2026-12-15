'use client'

import {useEffect,useRef,useState} from 'react'
import type {Pin,Point,Stop} from '../../travelRules'

export type View={x:number;y:number;zoom:number}
export const world:View={x:1800,y:900,zoom:1}
const project=({lat,lon}:Point)=>({x:10*(180+lon),y:10*(90-lat)})
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
export function frame(places:Pin[]):View{
  const pts=places.flatMap(p=>p.point?[project(p.point)]:[])
  if(!pts.length)return world
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y)
  const w=Math.max(...xs)-Math.min(...xs),h=Math.max(...ys)-Math.min(...ys)
  // A continental outline provides no local context at street-level zoom.
  // Keep nearby coasts and islands visible for single or coincident pins.
  const zoom=w+h===0?1.6:clamp(Math.min(2500/w,1150/h),1,10)
  const x=clamp(Math.min(...xs)+w/2,1800/zoom,3600-1800/zoom)
  const y=clamp(Math.min(...ys)+h/2,900/zoom,1800-900/zoom)
  return {x,y,zoom}
}

export function AtlasMap({places,stops,current,pick,view,move,demo}:{demo:boolean;places:Pin[];stops:Stop[];current?:number;
  pick:(id:number)=>void;view:View;move:(v:View)=>void}){
  const [land,load]=useState('')
  const [touch,toggle]=useState(false)
  const drag=useRef<{x:number;y:number;id:number;view:View}|null>(null)
  useEffect(()=>{
    let mounted=true
    import('../../land.json').then(data=>{if(mounted)load(data.default)}).catch(()=>{if(mounted)load('error')})
    return ()=>{mounted=false}
  },[])
  const {x,y,zoom}=view,w=3600/zoom,h=1800/zoom,left=x-w/2,top=y-h/2
  function set(cx:number,cy:number,z=zoom){
    move({x:clamp(cx,0,3600),y:clamp(cy,0,1800),zoom:clamp(z,1,64)})
  }
  const points=new Map<number,{x:number;y:number}>()
  const pins=new Map<string,{x:number;y:number;items:Pin[]}>()
  for(const p of places){
    if(!p.point)continue
    const pt=project(p.point)
    points.set(p.id,pt)
    const px=(pt.x-left)/w,py=(pt.y-top)/h
    if(px<0||px>1||py<0||py>1)continue
    const key=Math.round(px*15)+':'+Math.round(py*8)
    const group=pins.get(key)??{x:px,y:py,items:[]}
    group.items.push(p)
    pins.set(key,group)
  }
  // Never connect through a missing point. Split date-line crossings at the seam.
  const line=stops.every(s=>points.has(s.place))?stops.slice(1).map((s,i)=>{
    const a=points.get(stops[i].place)!,b=points.get(s.place)!
    if(Math.abs(a.x-b.x)<=1800)return 'M'+a.x+','+a.y+'L'+b.x+','+b.y
    const edge=a.x>b.x?3600:0,other=3600-edge
    const cy=a.y+(b.y-a.y)*(edge-a.x)/(b.x+edge-other-a.x)
    return 'M'+a.x+','+a.y+'L'+edge+','+cy+'M'+other+','+cy+'L'+b.x+','+b.y
  }).join(''):''
  if(land==='error')return <p role="status">未能加载底图，请使用下方列表。</p>
  return <section className="atlas" aria-label="旅行地图">
    <div className="atlasSurface" tabIndex={0} role="group" aria-label="方向键移动，按加减键缩放"
      style={{touchAction:touch?'none':'pan-y pinch-zoom'}}
      onKeyDown={e=>{
        if(e.target!==e.currentTarget)return
        const d=({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]} as Record<string,number[]>)[e.key]
        if(d){e.preventDefault();set(x+d[0]*w/6,y+d[1]*h/6)}
        if(e.key==='+'||e.key==='=')set(x,y,zoom*2)
        if(e.key==='-')set(x,y,zoom/2)
        if(e.key==='Escape')toggle(false)
      }}
      onPointerDown={e=>{
        if(!e.isPrimary||e.button!==0||e.pointerType==='touch'&&!touch||(e.target as Element).closest('button'))return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={x:e.clientX,y:e.clientY,id:e.pointerId,view}
      }}
      onLostPointerCapture={()=>{drag.current=null}}
      onPointerMove={e=>{
        const d=drag.current
        if(d&&d.id===e.pointerId)set(d.view.x-(e.clientX-d.x)*w/e.currentTarget.clientWidth,d.view.y-(e.clientY-d.y)*h/e.currentTarget.clientHeight)
      }}>
      <svg aria-hidden="true" viewBox={[left,top,w,h].join(' ')} preserveAspectRatio="none">
        {land&&<path fillRule="evenodd" fill="currentColor" d={land}/>}
        {line&&<path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>}
      </svg>
      {[...pins].map(([key,{x,y,items}])=>{
        const active=items.findIndex(p=>p.id===current)
        return <button key={key} type="button" className="mapPin" aria-pressed={active>=0}
          aria-label={items.length===1?items[0].title:items.length+' 处地点，点击依次查看'}
          style={{left:x*100+'%',top:y*100+'%'}}
          onClick={()=>pick(items[(active+1)%items.length].id)}><b>{items.length>1?items.length:''}</b></button>
      })}
      {!land&&<span role="status">正在展开地图…</span>}
    </div>
    <div className="mapTools">
      <button aria-label="放大地图" disabled={zoom>=64} onClick={()=>set(x,y,zoom*2)}>＋</button>
      <button aria-label="缩小地图" disabled={zoom<=1} onClick={()=>zoom<=2?move(world):set(x,y,zoom/2)}>−</button>
      <button onClick={()=>move(world)}>全球</button>
      <button onClick={()=>move(frame(places))}>聚焦</button>
      <button aria-pressed={touch} onClick={()=>toggle(!touch)}>{touch?'结束拖动':'触屏拖动'}</button>
    </div>
    <small>{demo?'原创虚构群岛 · 无真实位置数据':<>陆地概览 · Natural Earth　城市参考 · <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>（<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>，节选、译名及取整）</>}{line?' · 虚线仅示意停留顺序，非实际轨迹':''}</small>
  </section>
}
