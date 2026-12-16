'use client'

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Header, Icon, useMomentOrigin } from './Browse'
import { AudioPlayer } from './AudioPlayer'

export type Track = {title:string;artist:string;url:string;cover?:string;summary:string;seconds:number;src:string;restricted?:boolean}
type Controls = {current?:string;playing:boolean;play:(track:Track)=>void}
const Controls = createContext<Controls|null>(null)

export function MusicRoom({children, demoSource}:{children:ReactNode;demoSource?:(id:string)=>string}) {
  const [track,choose]=useState<Track>()
  const [playing,setPlaying]=useState(false)
  const [open,expand]=useState(false)
  const [notice,tell]=useState('')
  // Native controls, PiP and button playback all go through the same play event.
  // A tab broadcasts only a pause request, never a title, ID or location.
  useEffect(()=>{
    const scope='.audioPlayer audio,.filmScreen video'
    function pauseOthers(current?:HTMLMediaElement){
      document.querySelectorAll<HTMLMediaElement>(scope).forEach(el=>{
        if(el!==current&&!el.paused)el.pause()
      })
    }
    let channel:BroadcastChannel|undefined
    const tab=Math.random().toString(36).slice(2)
    let latest=0
    try{
      if(location.protocol!=='file:'&&'BroadcastChannel' in window){
        channel=new BroadcastChannel('shanwai-playback')
        channel.onmessage=({data})=>{
          if(data?.at>latest||(data?.at===latest&&data.tab>tab))pauseOthers()
        }
      }
    }catch{}
    const playing=(e:Event)=>{
      const el=e.target
      if(!(el instanceof HTMLMediaElement)||el.paused||!el.matches(scope))return
      pauseOthers(el)
      latest=performance.timeOrigin+performance.now()
      channel?.postMessage({at:latest,tab})
    }
    document.addEventListener('play',playing,true)
    return ()=>{document.removeEventListener('play',playing,true);channel?.close()}
  },[])
  const dock=useRef<HTMLElement>(null)
  const trigger=useRef<HTMLElement|null>(null)
  function close(){
    choose(undefined);setPlaying(false);expand(false)
    if(trigger.current?.isConnected) trigger.current.focus({preventScroll:true})
  }
  function play(next:Track) {
    trigger.current=document.activeElement as HTMLElement|null
    tell('')
    if(track?.src!==next.src) {
      // Mount and play in the same trusted click, including on iOS.
      flushSync(()=>{choose(next);setPlaying(false);expand(false)})
    }
    dock.current?.querySelector<HTMLButtonElement>('.trackPlay')?.click()
  }
  useEffect(()=>{
    if(!track || demoSource) return
    const task=new AbortController()
    let busy=false
    async function check(){
      if(busy || document.hidden) return
      busy=true
      try {
        const response=await fetch(track!.src,{method:'HEAD',cache:'no-store',signal:task.signal})
        if(!task.signal.aborted && [401,403,404].includes(response.status)){
          choose(undefined);setPlaying(false);tell('音乐已更新或访问权限已变化，请重新打开。')
        }
      } catch { /* A network outage is not a grant. New reads always go through the server. */ }
      finally { busy=false }
    }
    const timer=setInterval(check,30000)
    window.addEventListener('focus',check)
    window.addEventListener('pageshow',check)
    document.addEventListener('visibilitychange',check)
    return ()=>{
      task.abort();clearInterval(timer)
      window.removeEventListener('focus',check);window.removeEventListener('pageshow',check)
      document.removeEventListener('visibilitychange',check)
    }
  },[track,demoSource])
  return <Controls.Provider value={{current:track?.src,playing,play}}>
    {children}
    {track && <aside ref={dock} aria-label="迷你播放器" className={'musicDock'+(open?' large':'')}
        onKeyDown={e=>{if(e.key==='Escape') expand(false)}}
        onPlayCapture={()=>setPlaying(true)} onPauseCapture={()=>setPlaying(false)} onEndedCapture={()=>setPlaying(false)}>
      <AudioPlayer {...track} src={demoSource?demoSource(track.src):track.src}/>
      <div className="dockActions">
        <button type="button" aria-expanded={open} onClick={()=>expand(!open)}>{open?'收起':'展开'}</button>
        <button type="button" aria-label="关闭播放器" onClick={close}>×</button>
      </div>
    </aside>}
    {notice && <button className="musicNotice" onClick={()=>tell('')}>{notice} ×</button>}
  </Controls.Provider>
}

export function TrackCard({track,detail=false}:{track:Track;detail?:boolean}) {
  const controls=useContext(Controls)
  const current=controls?.current===track.src
  const playing=current && controls?.playing
  const action=playing?'暂停':current?'继续播放':'播放'
  return <div className={'trackCard'+(current?' selectedTrack':'')}>
    {track.cover?<img src={track.cover} loading="lazy" width="84" height="84" alt=""/>:
      <div className="record" aria-hidden="true"><i/></div>}
    <div className="trackInfo">
      {detail?<strong>{track.title}</strong>:<a className="trackLink" href={track.url}>{track.title}</a>}
      <small>{track.artist || '独奏'}　·　{Math.floor(track.seconds/60)}:{String(Math.floor(track.seconds%60)).padStart(2,'0')}</small>
    </div>
    <button type="button" className="trackStart" aria-label={action+' · '+track.title}
      onClick={()=>controls?.play(track)}><Icon name={playing?'pause':'play'}/></button>
  </div>
}

export function MusicPage({entries,root='/',detail=false,page=1,pages=1}:{
  entries:Track[];root?:string;detail?:boolean;page?:number;pages?:number
}) {
  const first=entries[0]
  const time=useMomentOrigin()
  const back=root==='/'?'/music':root+'?music=1'
  return <div id="top"><Header music root={root}/>
    <main className="musicShelf column" data-restricted={detail && first?.restricted || undefined}>
      <div className="musicIntro">
        {detail?<a className="trackLink" href={time||back}>← {time?'返回时光':'全部音乐'}</a>:<span className="eyebrow">听见山外　/　MUSIC</span>}
        <h1>{detail?first.title:'山外听音'}</h1>
        <p>{detail?first.summary:'把一路听见的风，留在这里。'}</p>
      </div>
      {!entries.length && <p className="empty">还没有公开的音乐。</p>}
      {entries.map(track=><div key={track.url}>
        {track.restricted?<AudioPlayer {...track}/>:<TrackCard track={track} detail={detail}/>}
        {!detail && track.summary && <p className="trackNote">{track.summary}</p>}
      </div>)}
      {pages>1 && <nav className="pages">
        {page>1 && <a href={'/music?page='+(page-1)}>← 上一页</a>}<span>{page} / {pages}</span>
        {page<pages && <a href={'/music?page='+(page+1)}>下一页 →</a>}
      </nav>}
      <a className="trackLink musicBack" href={root}>← 返回山外手记</a>
    </main>
  </div>
}
