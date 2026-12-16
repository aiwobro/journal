'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Header } from './Browse'

function Frame({ children, root }: {children: ReactNode; root: string}) {
  return <><Header root={root}/><main className="gate"><section>
    <svg viewBox="0 0 260 70" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="164" cy="22" r="11" fill="var(--sun)" stroke="none"/>
      <path d="M4 61l44-25 22 11 49-39 62 45 23-17 52 25M78 61l32-20 20 9 13-7 30 18M44 67h172"/>
    </svg>
    {children}
    <a href={root}>← 返回山外手记</a>
  </section></main></>
}

async function exchange(id: string, data: object, album = false, music = false, video = false, travel?:'places'|'trips'|'moment') {
  const url = (travel==='moment'?'/timeline/': travel ? '/map/'+travel+'/' : video ? '/videos/' : music ? '/music/' : album ? '/albums/' : '/p/') + id
  const res = await fetch(url + '/unlock', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })
  if (res.ok) location.replace(url)
  return res.status
}

export function Invite({ id, album, music, video, travel }: { travel?:'places'|'trips'|'moment'; video?:boolean; id: string; album?: boolean; music?:boolean }) {
  const key = useRef<string | null>(null)
  const [status, setStatus] = useState<'loading' | 'invalid' | 'offline'>('loading')
  function open() {
    if (!key.current || !/^[\w-]{43}$/.test(key.current)) return setStatus('invalid')
    setStatus('loading')
    exchange(id, { action:'invite', key:key.current }, album, music, video, travel).then(code => {
      if (code !== 200) setStatus(code === 404 ? 'invalid' : 'offline')
    }, () => setStatus('offline'))
  }
  useEffect(() => {
    if (key.current !== null) return
    key.current = location.hash.slice(1)
    history.replaceState(null, '', location.pathname)
    open()
  }, [id])
  return <Frame root="/"><h1 role="status">{status === 'loading' ? '正在打开…' : '无法打开分享'}</h1>
    {status === 'invalid' && <p>请向分享者索取最新的完整链接。</p>}
    {status === 'offline' && <button onClick={open}>连接失败，点此重试</button>}</Frame>
}

export function PasswordGate({ id, demo, album, music, video, travel }: { travel?:'places'|'trips'|'moment'; video?:boolean; id: string; music?:boolean; album?: boolean; demo?: { root: string; open: () => void } }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  return <Frame root={demo?.root ?? '/'}>
    <h1>{travel==='moment'?'这段时光需要密码':travel ? '这份足迹需要密码' : video ? '这段视频需要密码' : music ? '这首音乐需要密码' : album ? '这本相册需要密码' : '这篇手记需要密码'}</h1>
    <p>{demo ? '虚构内容 · 仅演示界面，请勿输入真实密码。' : '请输入作者分享的阅读密码。'}</p>
    <form onSubmit={async event => {
      event.preventDefault()
      if (busy || !input.current) return
      setBusy(true)
      setError('')
      try {
        if (demo) return demo.open()
        const status = await exchange(id, { action:'password', password:input.current.value }, album, music, video, travel)
        if (status !== 200) {
          input.current.select()
          setError(status === 429 ? '尝试频繁，请稍后再试。' : '密码不正确或访问权限已变更。')
        }
      } catch { setError('暂时无法连接，请稍后重试。') }
      finally { setBusy(false) }
    }}>
      <label htmlFor="read-code">阅读密码</label>
      <input type="password" ref={input} id="read-code" autoComplete="off" maxLength={128}
        readOnly={!!demo} defaultValue={demo ? 'example-only' : ''} required/>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{demo ? '体验解锁（演示）' : busy ? '正在验证…' : travel==='moment'?'打开时光':travel ? '打开足迹' : video ? '打开视频' : music ? '打开音乐' : album ? '打开相册' : '打开手记'}</button>
    </form>
    <small>仅限本{travel==='moment'?'段':travel ? '份' : video ? '段' : music ? '首' : album ? '册' : '篇'}，授权最多保留 12 小时。</small>
  </Frame>
}
