'use client'

import { useState, useEffect } from 'react'
import { TrackCard, type Track } from './Music'
import { listingSource } from './sections'
import { Header, Icon, useMomentOrigin, travelOrigin } from './Browse'
import { Footer } from './Journal'
import { PhotoViewer, type Photo } from './ReadingTools'

type Card = {title:string;summary:string;author:string;date:string;url:string;image?:string;count:number}
type Print = Photo & {thumb:string}
const indexUrl = (root:string) => root==='/' ? '/albums' : root+'?albums=1'
function Scene({src}:{src?:string}) {
  return src ? <img alt="" className="scene" src={src} fetchPriority="high" onError={e=>{e.currentTarget.hidden=true}}/> : null
}
function Credit({entry}:{entry:Card}) {
  return <div className="credit"><span>{entry.author}</span><time dateTime={entry.date}>更新于 {entry.date.replaceAll('-','.')}</time><span>{entry.count} 张照片</span></div>
}

export function AlbumIndex({entries,page,pages,root='/'}:{entries:Card[];page:number;pages:number;root?:string}) {
  return <div id="top">
    <Header albums root={root}/>
    <main className="albumShelf glow archive"><div className="wrap">
      <div className="heading"><h1>摄影相册</h1><span className="eyebrow">山外影像　/　ALBUMS</span></div>
      {!entries.length && <p className="empty">还没有公开的相册。</p>}
      <div className="portfolios">{entries.map((entry,i)=><a key={entry.url} id={'album-'+entry.url.split(/[=/]/).at(-1)} href={entry.url} className="portfolio">
        <div className="landscape">{entry.image && <img className="scene" src={entry.image} alt="" loading={i<2?'eager':'lazy'} onError={e=>{e.currentTarget.hidden=true}}/>}
          <span>{entry.count} 张</span><Icon name="open"/></div>
        <h2>{entry.title}</h2>
        <p>{entry.summary}</p><Credit entry={entry}/>
      </a>)}</div>
      {pages>1 && <nav className="pages" aria-label="相册分页">
        {page>1 && <a href={'/albums?page='+(page-1)}>← 上一页</a>}
        <span>{page} / {pages}</span>{page<pages && <a href={'/albums?page='+(page+1)}>下一页 →</a>}
      </nav>}
    </div></main><Footer root={root}/>
  </div>
}

function PrintImage({frame}:{frame:Print}) {
  const [failed,fail]=useState(false)
  return failed ? <span className="unavailable">预览暂不可用 · 试试大图</span> :
    <img loading="lazy" src={frame.thumb} alt={frame.alt} width={frame.width} height={frame.height} onError={()=>fail(true)}/>
}

export function AlbumView({entry,photos,root='/',track,restricted}:{entry:Card;photos:Print[];root?:string;track?:Track;restricted?:boolean}) {
  const [limit,show]=useState(12)
  const time=useMomentOrigin()
  const [back,setBack]=useState(indexUrl(root))
  useEffect(()=>{
    const source=listingSource()
    const travel=travelOrigin(root)
    if(travel){setBack(travel);return}
    if(!source || root!=='/') return
    const prev=new URL(source)
    const page=prev.searchParams.get('page')
    if(prev.origin===location.origin && prev.pathname==='/albums' && page && /^[1-9]\d{0,5}$/.test(page))
      setBack('/albums?page='+page+'#album-'+entry.url.split('/').at(-1))
  },[root,entry.url])
  return <div id="top"><Header albums overlay root={root}/><main data-restricted={restricted||undefined}><article>
    <div className="albumHero landscape"><Scene src={entry.image}/>
      <div className="frame"><a className="eyebrow" href={time||back}>← {time?'返回时光':back.includes('/map/')||/\?(places|trips)=/.test(back)?'返回足迹':'全部相册'}</a>
        <h1>{entry.title}</h1><Credit entry={entry}/>
      </div>
    </div>
    <div className="wrap prints">
      {entry.summary && <p className="albumNote">{entry.summary}</p>}
      {!photos.length && <p className="empty">暂无可展示的照片。</p>}
      {track && <div className="column soundtrack"><TrackCard track={track}/></div>}
      <PhotoViewer photos={photos} onReturn={i=>{
        show(n=>Math.max(n,12*Math.ceil((i+1)/12)))
        requestAnimationFrame(()=>{
          const link=document.querySelector<HTMLAnchorElement>('[data-photo="'+i+'"]')
          link?.focus({preventScroll:true})
          link?.scrollIntoView({block:'nearest',behavior:'instant'})
        })
      }}/>
      {Array.from({length:Math.ceil(Math.min(photos.length,limit)/3)},(_,row)=><div key={row} className="printRow">
        {photos.slice(row*3,row*3+3).map((f,j)=>{
          const i=row*3+j
          return <figure key={i} style={{flexGrow:(f.width||1)/(f.height||1)}}>
            <a href={f.src} data-photo={i} aria-label={'放大第 '+(i+1)+' 张 · '+f.alt}><PrintImage frame={f}/></a>
            <figcaption><span>{String(i+1).padStart(2,'0')}</span><div>{f.caption}
              <small>{[f.place,f.taken].filter(Boolean).join('　·　')}</small></div></figcaption>
          </figure>
        })}
      </div>)}
      {limit<photos.length && <button className="morePrints" onClick={()=>show(limit+12)}>继续看照片 · {limit} / {photos.length} ↓</button>}
      <a className="allAlbums" href={time||back}>← {time?'返回时光':back.includes('/map/')||/\?(places|trips)=/.test(back)?'返回足迹':'全部相册'}</a>
    </div>
  </article></main><Footer root={root}/></div>
}
