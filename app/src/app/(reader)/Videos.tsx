'use client'

import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Header,Icon,useMomentOrigin,travelOrigin} from './Browse'
import {Footer} from './Journal'
import {listingSource} from './sections'

export type Film={id:number;url:string;src:string;cover:string;thumb:string;title:string;artist:string;summary:string;
  width:number;height:number;seconds:number;place:string;taken:string;restricted:boolean}
const duration=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const credit=(film:Film)=>[film.artist,film.place,film.taken].filter(Boolean).join('　·　')

export function FilmPlayer({film,inline=false}:{film:Film;inline?:boolean}){
  return <Screen key={film.src} film={film} inline={inline}/>
}

function Screen({film,inline}:{film:Film;inline:boolean}){
  const ref=useRef<HTMLVideoElement>(null)
  const trigger=useRef<HTMLButtonElement>(null)
  const [state,set]=useState<'idle'|'loading'|'playing'|'paused'|'error'|'ended'>('idle')
  useLayoutEffect(()=>{
    const el=ref.current!
    const stop=()=>{el.pause();el.removeAttribute('src');el.load()}
    const leave=()=>{stop();set('idle')}
    window.addEventListener('pagehide',leave)
    return ()=>{window.removeEventListener('pagehide',leave);stop()}
  },[])
  function start(keyboard:boolean){
    const el=ref.current!
    set('loading')
    if(keyboard)requestAnimationFrame(()=>el.focus({preventScroll:true}))
    if(state==='error'||!el.hasAttribute('src')){
      el.src=film.src
      el.load()
    }
    el.play().catch(e=>{if(e.name!=='AbortError'&&ref.current===el)set('error')})
  }
  const overlay=state==='idle'||state==='error'||state==='ended'
  const action=state==='error'?'播放失败，重试':state==='ended'?'重新播放':'播放视频'
  const ratio=film.width/film.height
  useLayoutEffect(()=>{
    if(overlay&&document.activeElement===ref.current)trigger.current?.focus({preventScroll:true})
  },[overlay])
  return <section className="filmPlayer" aria-label={'视频 · '+film.title}>
    <div className="filmScreen" data-play={state} style={{aspectRatio:String(ratio),maxWidth:(inline?64:72)*ratio+'svh'}}>
      <video ref={ref} tabIndex={overlay?-1:0} aria-label={film.title} preload="none" controls={!overlay} playsInline
        onPlaying={()=>set('playing')} onWaiting={e=>{if(!e.currentTarget.paused)set('loading')}}
        onPause={e=>{if(!e.currentTarget.error&&!e.currentTarget.ended&&e.currentTarget.hasAttribute('src'))set('paused')}}
        onEnded={()=>set('ended')} onError={e=>{if(e.currentTarget.hasAttribute('src'))set('error')}}/>
      {overlay&&<button ref={trigger} type="button" aria-label={action+' · '+film.title} onClick={e=>start(e.detail===0)}>
        <img src={film.cover} alt="" loading={inline?'lazy':'eager'}/>
        <span><Icon name="play"/>{state==='idle'?duration(film.seconds):action}</span>
      </button>}
      {state==='loading'&&<small role="status">正在缓冲…</small>}
    </div>
    {inline&&<div className="filmCaption"><a className="filmLink" href={film.url}>{film.title} ↗</a></div>}
  </section>
}

export function VideosPage({entries,page=1,pages=1,root='/'}:{entries:Film[];page?:number;pages?:number;root?:string}){
  return <div id="top"><Header root={root} videos/>
    <main className="albumShelf glow archive"><div className="wrap">
      <div className="heading"><h1>山外影记</h1><span className="eyebrow">光影片段　/　FILMS</span></div>
      {!entries.length&&<p className="empty">还没有公开的视频。</p>}
      <div className="portfolios">{entries.map((f,i)=><a className="portfolio" key={f.url} id={'film-'+f.id} href={f.url}>
        <div className="landscape"><img src={f.thumb} className="scene" alt="" loading={i<2?'eager':'lazy'}/>
          <span>{duration(f.seconds)}</span><Icon name="play"/></div>
        <h2>{f.title}</h2><p>{f.summary}</p><div className="credit">{credit(f)}</div>
      </a>)}</div>
      {pages>1&&<nav className="pages" aria-label="视频分页">
        {page>1&&<a href={'/videos?page='+(page-1)}>← 上一页</a>}
        <span>{page} / {pages}</span>{page<pages&&<a href={'/videos?page='+(page+1)}>下一页 →</a>}
      </nav>}
    </div></main><Footer root={root}/></div>
}

export function VideoDetail({film,root='/'}:{film:Film;root?:string}){
  const index=root==='/'?'/videos':root+'?videos=1'
  const time=useMomentOrigin()
  const [back,setBack]=useState(index)
  useEffect(()=>{
    const source=listingSource()
    const travel=travelOrigin(root)
    if(travel){setBack(travel);return}
    if(!source)return
    const prev=new URL(source)
    if(prev.origin!==location.origin||prev.pathname!=='/videos'&&!(root!=='/'&&prev.searchParams.has('videos')))return
    const page=prev.searchParams.get('page')
    setBack(index+(page&&/^[1-9]\d{0,5}$/.test(page)?'?page='+page:'')+'#film-'+film.id)
  },[index,root,film.id])
  return <div id="top"><Header root={root} videos/>
    <main className="filmDetail wrap" data-restricted={film.restricted||undefined}>
      <a className="filmLink" href={time||back}>← {time?'返回时光':back.includes('/map/')||/\?(places|trips)=/.test(back)?'返回足迹':'全部影记'}</a>
      <FilmPlayer film={film}/>
      <div className="column"><span className="eyebrow">山外影记　/　{duration(film.seconds)}</span>
        <h1>{film.title}</h1>
        <p className="filmCredit">{credit(film)}</p>
        <p>{film.summary}</p>
      </div>
    </main><Footer root={root}/></div>
}
