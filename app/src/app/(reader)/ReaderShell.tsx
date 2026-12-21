'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useLayoutEffect, useTransition, type ReactNode } from 'react'
import { MusicRoom } from './Music'
import { rememberListing } from './sections'

// Delegate only site-authored reader links. No speculative prefetch, unlock
// interception, copying of history state or conversion of user-supplied links.
export function ReaderShell({children}:{children:ReactNode}) {
  const router=useRouter()
  const path=usePathname()
  const params=useSearchParams()
  const [pending,transition]=useTransition()
  useLayoutEffect(()=>{
    const go=(event:MouseEvent)=>{
      if(event.defaultPrevented || event.button!==0 || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      const link=event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null
      if(!link || link.target || link.hasAttribute('download') || link.origin!==location.origin ||
        !link.matches('.bar a,.searchHit,.related a,.heading a,.entry,.pill,.source,.back,.portfolio,.pages a,.end a,footer a,.allAlbums,.albumHero a,.trackLink,.filmLink,.travelLink,.timeLink,.storyHead a') ||
        !/^\/(?:p\/\d+|(?:albums|music|videos|timeline)(?:\/\d+)?|map(?:\/(?:places|trips)\/\d+)?|search|guestbook)?$/.test(link.pathname) ||
        (link.pathname===location.pathname && link.search===location.search && link.hash) ||
        document.querySelector('[data-restricted="true"],main.gate')) return
      rememberListing(link)
      event.preventDefault()
      transition(()=>router.push(link.pathname+link.search+link.hash))
    }
    document.addEventListener('click',go)
    document.documentElement.dataset.readerReady='true'
    return ()=>{document.removeEventListener('click',go);delete document.documentElement.dataset.readerReady}
  },[router])
  useEffect(()=>{
    if(!location.hash) return
    const frame=requestAnimationFrame(()=>document.getElementById(location.hash.slice(1))?.scrollIntoView({behavior:'instant'}))
    return ()=>cancelAnimationFrame(frame)
  },[path,params])
  return <MusicRoom>{children}{pending && <div className="travelProgress" role="status" aria-label="正在打开页面"/>}</MusicRoom>
}
