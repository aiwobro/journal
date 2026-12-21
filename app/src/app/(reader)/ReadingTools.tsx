'use client'

import { ReadingPosition } from './ReadingPosition'
import { useEffect, useRef, useState } from 'react'

export type Section = {id:string; text:string; level:number}
export type Photo = {src:string; alt:string; caption:string; place:string; taken?:string; width?:number; height?:number}

export function CopyCode({code}:{code:string}) {
  const [message,setMessage] = useState('复制代码')
  return <button type="button" aria-live="polite" onClick={async()=>{
    try {
      await navigator.clipboard.writeText(code)
      setMessage('已复制')
    } catch { setMessage('请手动复制') }
  }}>{message}</button>
}

export function ReadingTools({sections,photos,bookmark}:{bookmark?:string;sections:Section[];photos:Photo[]}) {
  const progress=useRef<HTMLProgressElement>(null)
  const toc=useRef<HTMLDetailsElement>(null)
  const [percent,setPercent]=useState(0)
  const [active,setActive]=useState('')
  const [down,setDown]=useState(false)
  const revealSection=()=>{
    const list=toc.current?.querySelector('nav')
    const item=list?.querySelector('a[aria-current]')
    if(!list || !item || !toc.current?.open) return
    const frame=list.getBoundingClientRect(), row=item.getBoundingClientRect()
    if(row.top<frame.top || row.bottom>frame.bottom) list.scrollTop+=row.top-frame.top-(frame.height-row.height)/2
  }
  useEffect(revealSection,[active])
  useEffect(()=>{
    const content=progress.current?.closest('article')
    if(!content)return
    const headings=Array.from(content.querySelectorAll<HTMLElement>('.prose [id^="section-"]'))
    const desktop=matchMedia('(min-width: 1220px)')
    const expand=()=>{if(toc.current) toc.current.open=desktop.matches}
    let frame=0
    const update=()=>{
      frame=0
      const end=content.getBoundingClientRect().bottom+scrollY-innerHeight
      const ratio=end<=0?1:Math.max(0,Math.min(1,scrollY/end))
      if(progress.current) progress.current.value=ratio
      setPercent(Math.round(ratio*100))
      let low=0,high=headings.length
      while(low<high){
        const mid=(low+high)>>>1
        if(headings[mid].getBoundingClientRect().top<=160)low=mid+1
        else high=mid
      }
      setActive(headings[low-1]?.id??'')
      setDown(scrollY>innerHeight*.7)
    }
    const scroll=()=>{if(!frame)frame=requestAnimationFrame(update)}
    const resize=new ResizeObserver(scroll)
    resize.observe(content)
    expand();update()
    window.addEventListener('resize',scroll)
    window.addEventListener('scroll',scroll,{passive:true})
    desktop.addEventListener('change',expand)
    return ()=>{
      resize.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('resize',scroll)
      desktop.removeEventListener('change',expand)
      window.removeEventListener('scroll',scroll)
    }
  },[sections])
  return <>
    <progress className="reading-progress" ref={progress} max="1" aria-label="阅读进度"/>
    {bookmark&&<ReadingPosition key={bookmark} edition={bookmark} meter={progress}/>}
    {sections.length>0 && <aside className="outline"><details ref={toc} onToggle={revealSection}>
      <summary>文章目录 <span>{percent}%</span></summary>
      <nav aria-label="文章目录">{sections.map(s=><a key={s.id} href={'#'+s.id} data-level={s.level}
        aria-current={s.id===active ? 'location' : undefined} onClick={()=>{
          if (toc.current && innerWidth<1220) toc.current.open=false
        }}>{s.text}</a>)}</nav>
    </details>
      {down && <a className="toTop" href="#top" aria-label="返回页首">↑</a>}
    </aside>}
    <PhotoViewer photos={photos}/>
  </>
}

export function PhotoViewer({photos,onReturn}:{photos:Photo[];onReturn?:(index:number)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const touch=useRef<{x:number;y:number}|null>(null)
  const [index,setIndex]=useState<number|null>(null)
  const photo=index===null ? null : photos[index]
  function move(step:number) {
    setIndex(i=>i===null ? null : (i+step+photos.length)%photos.length)
  }
  const [failed,setFailed]=useState('')
  useEffect(()=>{
    const content=document.querySelector('article')!
    const open=(e:MouseEvent)=>{
      if (!(e.target instanceof Element) || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const link=e.target.closest<HTMLAnchorElement>('a[data-photo]')
      if (!link || !dialog.current?.showModal) return
      e.preventDefault()
      setIndex(Number(link.dataset.photo))
      dialog.current.showModal()
    }
    content.addEventListener('click',open)
    return ()=>content.removeEventListener('click',open)
  },[])
  return <>
    <dialog className="viewer" aria-label="照片浏览" ref={dialog} onClose={()=>{if(index!==null)onReturn?.(index);setIndex(null)}}
      onKeyDown={e=>{if(e.key==='ArrowLeft')move(-1);if(e.key==='ArrowRight')move(1)}}
      onTouchStart={e=>{touch.current=e.touches.length===1 ? {x:e.touches[0].clientX,y:e.touches[0].clientY} : null}}
      onTouchEnd={e=>{
        const pos=touch.current
        touch.current=null
        if(!pos)return
        const dx=e.changedTouches[0].clientX-pos.x
        if(Math.abs(dx)>Math.max(60,1.5*Math.abs(e.changedTouches[0].clientY-pos.y)))move(dx>0?-1:1)
      }}>
      <button className="close" onClick={()=>dialog.current?.close()} aria-label="关闭大图">×</button>
      {photo && index!==null && <>
        {failed===photo.src ? <p role="status">照片暂时无法显示。<button onClick={()=>setFailed('')}>重试</button></p> :
          <img key={photo.src} src={photo.src} alt={photo.alt} onError={()=>setFailed(photo.src)}/>}
        <div className="viewerCaption" aria-live="polite">{[photo.place,photo.taken,photo.caption].filter(Boolean).join(' · ')}</div>
        <div className="viewerControls">
          {photos.length>1 && <button onClick={()=>move(-1)} aria-label="上一张照片">←</button>}
          <span aria-live="polite">{index+1} / {photos.length}</span>
          {photos.length>1 && <button onClick={()=>move(1)} aria-label="下一张照片">→</button>}
        </div>
      </>}
    </dialog>
  </>
}
