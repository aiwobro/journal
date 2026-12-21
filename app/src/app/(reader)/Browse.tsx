'use client'

import { useEffect, useRef, useState } from 'react'
import { categories, sections, listing, listingSource, momentOrigin, type Category, type Entry } from './sections'

const paths = {
  search: 'M16.5 16.5 21 21M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
  next: 'M9 5l7 7-7 7', prev: 'M15 5l-7 7 7 7',
  down: 'M12 3v17m-7-7 7 7 7-7', open: 'M4 20 20 4M6 4h14v14',
  pause: 'M8 5v14M16 5v14', play: 'M7 5v14l11-7z',
  menu: 'M3 7h18M3 17h18', close: 'M5 5l14 14M5 19 19 5',
  book: 'M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1zM12 6v14',
}

export function Icon({ name }: {name: keyof typeof paths}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
    <path d={paths[name]} />
  </svg>
}

export function Header({ root, section, overlay = false, board = false, timeline=false, travel=false, albums = false, videos = false, music = false }: { root: string; section?: Category; overlay?: boolean; board?: boolean; timeline?:boolean; travel?:boolean; albums?: boolean; videos?:boolean; music?: boolean }) {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 32)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return <header className={overlay && !scrolled && !open ? 'bar clear' : 'bar'}
    onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
    onKeyDown={e => { if (e.key === 'Escape' && open) { setOpen(false); toggle.current?.focus() } }}>
    <div className="frame">
      <a href={root} className="brand">
        <svg width="42" viewBox="0 0 50 35" fill="none" aria-hidden="true">
          <circle cx="33" cy="8" r="5.3" fill="var(--sun)"/>
          <path d="M2 29 19 5l17 24M12 29l9-13m3 13L36 15l12 14" stroke="currentColor"
            strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round"/>
        </svg>山外手记
      </a>
      <a className="indexLink" href={listing(root)}><Icon name="book"/>全部手记</a>
      {root==='/'&&<a className="discover" aria-label="全站搜索" title="全站搜索" href="/search"><Icon name="search"/></a>}
      <button className="menu" aria-controls="navigation" aria-label={open ? '收起导航' : '打开导航'}
        ref={toggle} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name={open ? 'close' : 'menu'}/></button>
      <nav id="navigation" aria-label="网站导航" className={open ? 'expanded' : ''} onClick={() => setOpen(false)}>
        <a href={root} aria-current={!section && overlay && !albums ? 'page' : undefined}>首页</a>
        {sections.map(key => <a key={key} href={listing(root, key)}
          aria-current={section === key ? 'true' : undefined}>{categories[key]}</a>)}
        <a href={root === '/' ? '/albums' : root+'?albums=1'} aria-current={albums ? 'page' : undefined}>相册</a>
        <a href={root === '/' ? '/videos' : root+'?videos=1'} aria-current={videos ? 'page' : undefined}>视频</a>
        <a href={root === '/' ? '/music' : root+'?music=1'} aria-current={music ? 'page' : undefined}>音乐</a>
        <a href={root === '/' ? '/map' : root+'?map=1'} aria-current={travel ? 'page' : undefined}>足迹</a>
        <a href={root==='/'?'/timeline':root+'?timeline=1'} aria-current={timeline?'page':undefined}>时光</a>
        <a href={root === '/' ? '/guestbook' : root+'?guestbook=1'} aria-current={board ? 'page' : undefined}>留言板</a>
      </nav>
    </div>
  </header>
}

const pad = (n: number) => String(n).padStart(2, '0')

// Preserve the listing and its page, never an arbitrary referrer or external URL.
export function travelOrigin(root:string){
  const source=listingSource()
  if(!source)return
  const url=new URL(source)
  if(url.origin!==location.origin)return
  if(root==='/'&&/^\/map\/(places|trips)\/[1-9]\d*$/.test(url.pathname))return url.pathname
  if(root!=='/'&&url.pathname===location.pathname&&/^\?(places|trips)=[1-9]\d*$/.test(url.search))return root+url.search
}
export function useMomentOrigin(){
  const [href,set]=useState('')
  useEffect(()=>{set(momentOrigin())})
  return href
}

export function Back({ root, id }: {root: string; id: string}) {
  const [href, setHref] = useState(listing(root))
  const [footprint,mark]=useState(false)
  useEffect(() => {
    const source = listingSource()
    if (!source) return
    const from = new URL(source)
    const home = new URL(root, location.href)
    if(root==='/' && from.origin===home.origin && from.pathname==='/search'){setHref('/search');return}
    const travel=travelOrigin(root)
    if(travel){setHref(travel);mark(true);return}
    if (from.origin !== home.origin || from.pathname !== home.pathname || from.searchParams.has('post')) return
    const category = sections.find(key => key === from.searchParams.get('category'))
    const page = from.searchParams.get('page') ?? '1'
    if (/^[1-9]\d{0,5}$/.test(page)) setHref(listing(root, category, +page).replace('#notes', '#' + id))
  }, [id, root])
  const time=useMomentOrigin()
  return <a className="back" href={time||href}>← {time?'返回时光':href==='/search'?'返回搜索':footprint?'返回足迹':'返回手记'}</a>
}

export function Cover({ entries }: {entries: Entry[]}) {
  const photos = entries.filter(item => item.image)
  const slides = [undefined, ...photos.slice(1, 4)]
  if (photos.length > 0 && photos.length < 4) slides.push(photos[0])
  const count = slides.length
  const [position, setPosition] = useState(0)
  const [auto, setAuto] = useState(false)
  const start = useRef<{x:number;y:number} | null>(null)
  const current = slides[position]
  const source = current ?? photos[0]
  const move = (i: number) => {
    setAuto(false)
    setPosition((i + count) % count)
  }
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const reset = () => setAuto(!motion.matches)
    reset()
    motion.addEventListener('change', reset)
    return () => motion.removeEventListener('change', reset)
  }, [])
  useEffect(() => {
    if (!auto || count < 2) return
    const timer = window.setInterval(() => {
      if (!document.hidden && window.scrollY < 40 && !document.querySelector('.expanded, .caption:focus-within')) {
        setPosition(i => (i + 1) % count)
      }
    }, 12000)
    return () => window.clearInterval(timer)
  }, [auto, count])

  return <section className="cover landscape" aria-label="摄影与精选手记" aria-roledescription="轮播"
    onFocus={e => { if (!e.target.closest('.cycle')) setAuto(false) }}
    onKeyDown={e => {
      if (e.key === 'ArrowLeft') move(position - 1)
      if (e.key === 'ArrowRight') move(position + 1)
    }}
    onTouchStart={e => {
      const t = e.touches[0]
      start.current = e.touches.length === 1 ? {x:t.clientX, y:t.clientY} : null
    }}
    onTouchEnd={e => {
      const from = start.current
      start.current = null
      if (!from) return
      const dx = e.changedTouches[0].clientX - from.x
      const dy = e.changedTouches[0].clientY - from.y
      if (Math.abs(dx) > Math.max(55, Math.abs(dy) * 1.5)) move(position + (dx < 0 ? 1 : -1))
    }}>
    {source && <img key={source.image} className="scene" src={source.image} alt="" fetchPriority="high" />}
    <div className="caption frame" aria-live={auto ? 'off' : 'polite'} aria-atomic="true">
      <div className="eyebrow">{current ? '精选 · ' + categories[current.category] : '山外的影像随笔'}
        <span>{current ? 'SELECTED' : 'FIELD NOTES'}</span></div>
      {current ? <h1 className="selected">{current.title}</h1> : <h1>山川湖海，<br/>皆是生活。</h1>}
      <p>{current ? current.date.replaceAll('-', ' . ') : '记录走过的路，也记录思考过的问题。'}</p>
      <a className="pill" href={current?.url ?? '#notes'}>
        {current ? '阅读手记' : '翻开手记'}<Icon name={current ? 'open' : 'down'}/>
      </a>
    </div>
    {source && <div className="film frame">
      <a className="source" href={source.url}><Icon name="book"/><span>{source.title}</span></a>
      <div className="strip">
        {slides.map((post, i) => <button key={i} onClick={() => move(i)}
          aria-label={post?.title ?? '摄影格言'} aria-current={position === i}>
          {post ? <img src={post.image} srcSet={post.thumb} alt="" loading="lazy"/> : <span>山外</span>}
        </button>)}
      </div>
      <div className="paging">
        <button className="cycle" aria-label={auto ? '暂停轮播' : '自动轮播'} onClick={() => setAuto(!auto)}>
          <Icon name={auto ? 'pause' : 'play'}/></button>
        <span>{pad(position + 1)}<i/>{pad(count)}</span>
        <button aria-label="上一张" onClick={() => move(position - 1)}><Icon name="prev"/></button>
        <button aria-label="下一张" onClick={() => move(position + 1)}><Icon name="next"/></button>
      </div>
    </div>}
  </section>
}
