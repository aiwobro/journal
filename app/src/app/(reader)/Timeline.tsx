'use client'

import {useEffect,useState} from 'react'
import {dateLine,topics,sources,type VisibleDates} from '../../momentRules'
import {batch,chapterUrl,selection,storyUrl,type Chapter,type Selection,type Story} from '../../timeline'
import {Header} from './Browse'
import {Footer} from './Journal'
import {PhotoViewer} from './ReadingTools'
import {chapterReturn} from './sections'
import './timeline.css'

function Stamp({value}:{value:VisibleDates}){
  return <span className="stamp">{dateLine(value)}</span>
}

export function Timeline({data,root='/'}:{data:Chapter;root?:string}){
  const {authors,years,cards,count,selection:s}=data
  const url=(change:Partial<Selection>)=>chapterUrl(root,{...s,page:1,...change})
  const origin=chapterUrl(root,s).split('?')[1]||''
  const pages=Math.ceil(count/batch)
  const year=(y:string,label:string)=><a key={y} href={url({year:y})} className="timeLink"
    aria-current={s.year===y?'true':undefined}>{label}</a>
  return <div id="top"><Header timeline root={root}/>
    <main className="chronicle wrap">
      <div className="timeTitle">
        <div><span className="eyebrow">岁月拾遗　/　TIMELINE</span><h1>山外时光</h1><p>把走过的路，和寻常日子里的光，慢慢记下来。</p></div>
        <svg aria-hidden="true" viewBox="0 0 230 140" fill="none">
          {Array.from({length:12},(_,i)=><ellipse key={i} cx={111+i} cy="71" rx={12+i*8} ry={8+i*5}
            transform={'rotate('+(-12+i)+' 112 72)'} stroke="currentColor" strokeWidth=".8"/>)}
          <circle cx="75" cy="48" r="10" fill="var(--sun)"/>
        </svg>
      </div>
      {authors.length>1&&<nav aria-label="时光作者" className="timeFilters">{authors.map(a=><a key={a.key}
        className="timeLink" aria-current={s.author===a.key?'true':undefined} href={url({author:a.key,year:'',topic:'',featured:false})}>{a.name}</a>)}</nav>}
      <nav aria-label="时光筛选" className="timeFilters">
        {[['','全部'],...Object.entries(topics)].map(([k,v])=><a key={k} className="timeLink" aria-current={k===s.topic?'true':undefined}
          href={url({topic:k,year:''})}>{v}</a>)}
        <a className="timeLink" aria-current={s.featured?'true':undefined} href={url({featured:!s.featured,year:''})}>✦ 重要节点</a>
        <a className="timeLink" href={url({asc:!s.asc})}>{s.asc?'从前往后 ↑':'从近到远 ↓'}</a>
      </nav>
      <div className="timeGrid">
        <nav aria-label="时光年份" className="timeYears">{year('','全部年份')}{years.map(y=>year(y,y))}</nav>
        <div className="timeAxis">
          <p role="status">{count} 段时光{s.year?'　·　'+s.year+' 年':''}</p>
          {!cards.length&&<div className="timeEmpty">这里暂时没有可展示的时光。 <a className="timeLink" href={url({year:'',topic:'',featured:false})}>查看全部 →</a></div>}
          {cards.map((card,i)=>{
            const y=card.date.slice(0,4),prev=cards[i-1]?.date
            return <section key={card.id}>
              {y!==prev?.slice(0,4)&&<h2>{y}</h2>}
              {card.date.length>=7&&card.date.slice(0,7)!==prev?.slice(0,7)&&<h3>{Number(card.date.slice(5,7))} 月</h3>}
              <a className={'timeLink momentCard'+(card.featured?' highlight':'')} data-chapter="true"
                href={storyUrl(root,card.id)+(origin?(root==='/'?'?':'&')+'fromTime='+encodeURIComponent(origin):'')} id={'moment-'+card.id}>
                {card.image&&<div className="timeCover"><img src={card.image} loading="lazy" alt="" onError={e=>{e.currentTarget.hidden=true}}/></div>}
                <div className="timeWords"><small><Stamp value={card}/>　{topics[card.topic]} {card.featured?' · ✦ 重要节点':''}</small>
                  <h4>{card.title}　↗</h4>{card.summary&&<p>{card.summary}</p>}</div>
              </a>
            </section>
          })}
          {pages>1&&<nav className="pages" aria-label="时光分页">
            {s.page>1&&<a href={url({page:s.page-1})}>← 上一页</a>}<span>{s.page} / {pages}</span>
            {s.page<pages&&<a href={url({page:s.page+1})}>下一页 →</a>}
          </nav>}
        </div>
      </div>
    </main><Footer root={root}/></div>
}

export function MomentPage({item,root='/'}:{item:Story;root?:string}){
  const [back,setBack]=useState(root==='/'?'/timeline':root+'?timeline=1')
  useEffect(()=>{
    const from=new URLSearchParams(location.search).get('fromTime')
    const saved=chapterReturn(item.id)
    setBack(from?chapterUrl(root,selection(new URLSearchParams(from)))+'#moment-'+item.id:
      saved||(root==='/'?'/timeline':root+'?timeline=1'))
  },[item.id,root])
  return <div id="top"><Header timeline root={root}/><main className="momentPage column" data-restricted={item.restricted||undefined}>
    <a className="timeLink" href={back}>← 返回山外时光</a>
    <article>
      <div className="eyebrow"><Stamp value={item}/></div><h1>{item.title}</h1>
      <small>{item.author}　/　{topics[item.topic]}{item.featured?'　✦ 重要节点':''}</small>
      {item.summary&&<p>{item.summary}</p>}
      {item.photos.map((photo,i)=><figure key={photo.src}>
        <a data-photo={i} href={photo.src}><img src={photo.thumb} alt={photo.alt} loading="lazy"/></a>
        {photo.caption&&<figcaption>{photo.caption}</figcaption>}
      </figure>)}
      {item.photos.length>0&&<PhotoViewer photos={item.photos.map(p=>({...p,place:''}))}/>}
      {!!item.links.length&&<section id="keepsakes"><h2>那时留下的作品</h2>{item.links.map(link=>
        <a className="timeLink" data-keepsake={item.restricted?undefined:'true'} key={link.url} href={link.url}>
          <span>{sources[link.kind]}</span>　{link.title} ↗</a>)}</section>}
    </article>
    <a className="timeLink" href={back}>← 返回山外时光</a>
  </main><Footer root={root}/></div>
}
