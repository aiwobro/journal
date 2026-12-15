'use client'

import { useRef, useState, type FormEvent } from 'react'
import { commentError, type Discussion, type Remark, type Thread } from '../../commentRules'
import { Header } from './Browse'
import { Footer } from './Journal'
import { Note } from './Conversation'

type Writer = {id:number; kind:'admin'|'author'; nickname:string}
type Props = { initial:Discussion; staff?:Writer|null; focused?:boolean; demoRoot?:string }
const endpoint = '/guestbook/letters'

function Compose({writer,parent,demo=false,close,posted}:{
  writer?:Writer; parent?:Thread; demo?:boolean; close?:()=>void; posted?:(note:Remark)=>void
}) {
  const [nickname,setNickname] = useState('')
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const label = parent ? '回复' : '留言'

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setNotice('')
    setError('')
    const name = nickname.trim()
    const text = message.replace(/\r\n?/g,'\n').trim()
    const warning = commentError(name,text,!parent,label)
    if (warning) return setError(warning)
    setBusy(true)
    try {
      if (!demo) {
        const result = await fetch(endpoint,{
          method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout?.(15000),
          body:JSON.stringify({message:text,website:new FormData(event.currentTarget).get('website'),
            ...(parent ? {parent:parent.id,writer:writer?.id} : {nickname:name})}),
        })
        const data = await result.json()
        if (!result.ok) {
          if (data.error) return setError(data.error)
          if (result.status === 429) return setError('留言较多，请稍后再试。')
          if ([403,404,409].includes(result.status)) return setError('留言或登录状态已变化，请复制文字后刷新。')
          throw Error()
        }
        if (parent && data.status === 'approved' && data.reply && posted) {
          posted(data.reply)
          setMessage('')
          setNotice('回复已公开。')
          return
        }
        if (parent || data.status !== 'pending') throw Error()
      }
      setMessage('')
      setNickname('')
      setNotice(demo ? (parent ? '演示：已模拟回复，未发送或保存。' : '演示：已模拟待审，未发送或保存。') :
        '已收到你的留言，审核通过后会显示在留言板。')
    } catch { setError('暂时无法确认是否送达，文字已保留在本页，请稍后再试。') }
    finally {setBusy(false)}
  }

  return <form onSubmit={submit}>
    <p className="comment-hint">{demo ? '互动演示 · 不发送或保存输入内容。' :
      writer ? '以'+(writer.kind==='admin'?'管理员':'作者')+'「'+writer.nickname+'」公开回复。' :
      '无需注册。昵称与留言审核通过后公开，请勿填写联系方式或私密内容。'}</p>
    {!parent && <label>昵称<input required autoComplete="off" maxLength={24} placeholder="怎么称呼你？"
      value={nickname} disabled={busy} onChange={event=>setNickname(event.target.value)}/></label>}
    <input name="website" type="text" hidden tabIndex={-1} aria-hidden="true" autoComplete="off"/>
    <label>{parent ? '回复 '+parent.nickname : '留言'}<textarea required rows={3} maxLength={1000}
      autoFocus={!!parent} disabled={busy} value={message} placeholder={parent?'写下你的回复…':'想对山外手记说些什么？'}
      onChange={event=>{setMessage(event.target.value);setNotice('')}}/></label>
    <div className="send"><small>{message.length} / 1000</small>
      <div className="reply-actions">
        {close && <button type="button" disabled={busy} onClick={()=>{
          if (!message.trim() || window.confirm('放弃还未发送的回复？')) close()
        }}>取消</button>}
        <button disabled={busy}>{busy?'发送中…':parent ? demo?'模拟发送':'公开回复':'提交留言'}</button>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <p role="status">{notice}</p>
  </form>
}

function Entry({item,staff,demo}:{item:Thread;staff?:Writer|null;demo:boolean}) {
  const [open,setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const [replies,setReplies] = useState(item.replies)
  const [more,setMore] = useState(item.more)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function older() {
    if (busy || demo) return
    setBusy(true)
    setError('')
    try {
      const result = await fetch(endpoint+'?parent='+item.id+'&before='+replies[0].id,
        {cache:'no-store',signal:AbortSignal.timeout?.(12000)})
      if (!result.ok) throw Error()
      const {items}:Discussion = await result.json()
      setReplies(list=>[...items[0].replies,...list])
      setMore(items[0].more)
    } catch {setError('无法读取更早回复，请检查网络或刷新。')}
    finally {setBusy(false)}
  }
  return <li>
    <Note item={item}/>
    {replies.length>0 && <ol>
      {more && <li><button disabled={busy} onClick={older}>更早的回复 ↑</button></li>}
      {replies.map(child=><li key={child.id}><Note item={child}/></li>)}
    </ol>}
    {error && <p role="alert">{error}</p>}
    {(staff || demo) && (open ?
      <Compose parent={item} writer={staff ?? undefined} demo={demo}
        posted={note=>setReplies(list=>[...list,note])}
        close={()=>{ setOpen(false); requestAnimationFrame(()=>trigger.current?.focus()) }}/> :
      <button ref={trigger} className="respond" onClick={()=>setOpen(true)}>{demo?'模拟作者回复':'回复'}<span> {item.nickname}</span></button>)}
  </li>
}

export function Guestbook({initial,staff,focused,demoRoot}:Props) {
  const root = demoRoot ?? '/'
  const demo = !!demoRoot
  const [items,setItems] = useState(initial.items)
  const [more,setMore] = useState(initial.more)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function older() {
    if (busy || demo) return
    setBusy(true)
    setError('')
    try {
      const res = await fetch(endpoint+'?before='+items.at(-1)?.id,{cache:'no-store',signal:AbortSignal.timeout?.(12000)})
      if (!res.ok) throw Error()
      const page:Discussion = await res.json()
      setItems([...items,...page.items])
      setMore(page.more)
    } catch {setError('无法读取更早留言，请检查网络或刷新。')}
    finally {setBusy(false)}
  }
  return <div id="top">
    <Header root={root} board/>
    <main className="column guestbook">
      <div className="letterhead">
        <svg aria-hidden="true" viewBox="0 0 720 175" fill="currentColor">
          <circle cx="647" cy="55" r="23" fill="var(--sun)"/>
          <path opacity=".16" d="M0 153Q125 130 182 148T365 123L422 100 453 109 542 53 583 77 650 39 720 71V175H0Z"/>
          <path opacity=".32" d="M0 160Q166 122 250 156T485 129L572 97 605 110 695 61 720 69V175H0Z"/>
          <path opacity=".6" d="M0 171Q129 135 255 164T529 148L626 119 673 130 720 101V175H0Z"/>
        </svg>
        <h1>留言板</h1>
        <p>说说你来的路，或是今天窗外的天气。</p>
      </div>
      <section className="conversation" id="letters" aria-label="留言与回复">
        {!staff && !focused && <Compose demo={demo}/>}
        {focused && <a href="/guestbook">← 查看全部留言</a>}
        <h2>{focused?'这条留言':'过往留言'}</h2>
        {staff && <p className="comment-hint">你可以用{staff.kind==='admin'?'管理员':'作者'}身份回复已公开的留言。</p>}
        {!items.length && <p className="comment-hint">这里还很安静。欢迎留下第一句话。</p>}
        <ol className="threads">{items.map(item=><Entry key={item.id} item={item} staff={staff} demo={demo}/>)}</ol>
        {more && <button disabled={busy} onClick={older}>更早的留言 ↓</button>}
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
    <Footer root={root}/>
  </div>
}
