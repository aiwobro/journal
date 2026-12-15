'use client'

import { useEffect, useRef, useState } from 'react'

type State = {liked:boolean; count:number}
type Props = {url:string; version:string; demo?:never} | {demo:number; url?:never; version?:never}

async function query(url:string, version:string, action?:'prepare'|'like'|'unlike') {
  const response = await fetch(action ? url : url+'?'+new URLSearchParams({version}), {
    cache:'no-store', signal:AbortSignal.timeout?.(10000),
    ...(action && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,version})}),
  })
  if (!response.ok) throw response.status
  const state = await response.json()
  if (action !== 'prepare' && (typeof state.liked !== 'boolean' || !Number.isSafeInteger(state.count) || state.count < 0)) {
    throw Error()
  }
  return state as State
}

export function Likes({url,version,demo}:Props) {
  const [state,setState] = useState<State | null>(demo === undefined ? null : {count:demo,liked:false})
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const channel = useRef<BroadcastChannel | null>(null)
  const writing = useRef(false)
  const generation = useRef(0)
  const missed = useRef(false)

  function failure(status:unknown) {
    setState(null)
    setError(status === 429 ? '操作频繁，请稍后再试。' :
      status === 428 ? '请允许本站使用 Cookie 后再点赞。' :
      status === 404 || status === 409 ? '手记或阅读权限已变化，请刷新页面。' :
      '无法确认点赞状态，请检查网络后重新获取。')
  }

  async function refresh() {
    if (!url || !version) return
    if (writing.current) { missed.current = true; return }
    const seq = ++generation.current
    setBusy(true)
    try {
      const fresh = await query(url,version)
      if (seq === generation.current) { setState(fresh); setError('') }
    } catch (err) { if (seq === generation.current) failure(err) }
    finally { if (seq === generation.current) setBusy(false) }
  }

  useEffect(()=>{
    if (!url) return
    void refresh()
    const sync = () => { if (!document.hidden) void refresh() }
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel(url)
      channel.current.onmessage = sync
    }
    window.addEventListener('pageshow',sync)
    document.addEventListener('visibilitychange',sync)
    return ()=>{
      generation.current++
      channel.current?.close()
      channel.current = null
      window.removeEventListener('pageshow',sync)
      document.removeEventListener('visibilitychange',sync)
    }
  },[url,version])

  async function change() {
    if (busy || writing.current) return
    if (!state) return refresh()
    const liked = !state.liked
    if (demo !== undefined) return setState({liked,count:demo + Number(liked)})
    writing.current = true
    generation.current++
    setBusy(true)
    setError('')
    // Always send a target state. A second tab with the same intent must not undo it.
    const write = async () => {
      if (liked) await query(url,version,'prepare')
      setState(await query(url,version,liked ? 'like' : 'unlike'))
    }
    try {
      if (navigator.locks) await navigator.locks.request(url,write)
      else await write()
    } catch (err) { failure(err) }
    finally {
      writing.current = false
      setBusy(false)
      channel.current?.postMessage('refresh')
      if (missed.current) { missed.current = false; void refresh() }
    }
  }

  return <section className="column likes" id="likes" aria-label="文章点赞">
    <button type="button" aria-pressed={state?.liked} aria-busy={busy} aria-disabled={busy}
      aria-describedby="like-hint" onClick={change}>
      <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true" fill={state?.liked?'currentColor':'none'}
        stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M12 21C9 18 2 13.5 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 5.5-7 10-10 13Z"/>
      </svg>
      {state ? state.liked ? '已点赞' : '点赞' : busy || !error ? '读取中…' : '重新获取'}
      {state && <b>{state.count}</b>}
    </button>
    <p id="like-hint" role="status">{demo !== undefined ? '模拟点赞 · 不发送、不保存' : '点赞后用本文专属 Cookie 记住最多 30 天'}
      {state?.liked && ' · 再按取消'}</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
