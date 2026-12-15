'use client'

import { useRef, useState, type FormEvent } from 'react'
import { commentError, type Discussion, type Remark, type Thread } from '../../commentRules'

type Props = {
  initial: Discussion
  url?: string
  version?: string
  staff?: { kind:'author' | 'admin'; nickname:string } | null
  restricted?: boolean
  all?: string
  demo?: boolean
}

const roles = { author:'作者', admin:'管理员', visitor:'访客' }
export function Note({ item }: { item:Remark }) {
  return <>
    <div className="speaker"><strong>{item.nickname}</strong>
      <span className={item.kind}>{roles[item.kind]}</span><time dateTime={item.date}>{item.date}</time>
    </div>
    <p className="remark">{item.message}</p>
  </>
}

export function Conversation({initial,url,version,staff,restricted,demo,all}: Props) {
  const [threads,setThreads] = useState(initial.items)
  const [more,setMore] = useState(initial.more)
  const [nickname,setNickname] = useState('')
  const [message,setMessage] = useState('')
  const [target,setTarget] = useState<Thread | null>(null)
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [error,setError] = useState('')
  const [paging,setPaging] = useState(false)
  const [pagingError,setPagingError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const identity = staff?.kind ?? 'visitor'

  function respond(item: Thread | null) {
    if (message.trim() && item?.id !== target?.id &&
        !window.confirm('保留已输入的文字，并将发送对象改为' + (item ? '「'+item.nickname+'」' : '主评论') + '？')) return
    setTarget(item)
    setNotice('')
    setError('')
    input.current?.focus({preventScroll:true})
    form.current?.scrollIntoView({block:'center'})
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError('')
    setNotice('')
    const name = staff?.nickname ?? nickname.trim()
    const value = message.trim()
    const warning = commentError(name,value,!staff)
    if (warning) return setError(warning)
    setBusy(true)
    try {
      if (!demo) {
        const res = await fetch(url!, {
          method:'POST', signal:AbortSignal.timeout(15000), headers:{'Content-Type':'application/json'},
          body:JSON.stringify({nickname:name,message:value,identity,version,parent:target?.id,
            website:new FormData(event.currentTarget).get('website')}),
        })
        const data = await res.json()
        if (!res.ok) {
          if (data.error) return setError(data.error)
          if (res.status === 429) return setError('评论较多，请稍后再试。')
          if ([403,404,409].includes(res.status)) return setError('手记、评论或登录状态已变更。请复制文字后刷新。')
          throw Error()
        }
        if (data.status === 'approved') {
          history.replaceState(null,'',location.pathname + location.search + '#comments')
          location.reload()
          return
        }
        if (data.status !== 'pending') throw Error()
      }
      setTarget(null)
      setMessage('')
      setNotice(demo ? '演示：已进入待审核状态，未发送或保存。' : '已收到，审核通过后将显示在这里。')
    } catch { setError('暂时无法确认是否送达，请保留文字，稍后再试。') }
    finally { setBusy(false) }
  }

  async function load(thread?: Thread) {
    if (paging || !url || !version) return
    setPaging(true)
    setPagingError('')
    try {
      const cursor = thread ? thread.replies.at(-1)?.id : threads.at(-1)?.id
      const query = new URLSearchParams({version,cursor:String(cursor)})
      if (thread) query.set('parent', String(thread.id))
      const res = await fetch(url+'?'+query,{cache:'no-store',signal:AbortSignal.timeout(12000)})
      if (!res.ok) throw Error()
      const data = await res.json()
      if (thread) {
        setThreads(list=>list.map(item=>item.id===thread.id ?
          {...item,replies:[...item.replies,...data.replies],more:data.more} : item))
      } else {
        setThreads(list=>[...list,...data.items])
        setMore(data.more)
      }
    } catch { setPagingError('暂时无法加载更多，请检查网络或刷新后再试。') }
    finally { setPaging(false) }
  }

  return <section className="column conversation" id="comments" aria-labelledby="conversation-title">
    <h2 id="conversation-title">读者来信</h2>
    {all && <a href={all}>← 查看全部评论</a>}
    <p className="comment-hint">{demo ? '互动演示 · 仅模拟审核，不会发送或保存。' : staff ?
      '以'+roles[identity]+'「'+staff.nickname+'」直接发表。' :
      '无需注册。昵称和评论经审核后'+(restricted?'对有阅读权限的人可见。':'公开显示。')+'请勿填写联系方式。'}</p>
    <form ref={form} onSubmit={submit}>
      {target && <div className="replying"><span>回复 {target.nickname} · {target.message.slice(0,32)}</span>
        <button type="button" disabled={busy} onClick={()=>respond(null)}>取消回复</button></div>}
      {!staff && <label>昵称<input autoComplete="off" required maxLength={24} value={nickname} disabled={busy}
        placeholder="怎么称呼你？" onChange={e=>setNickname(e.target.value)}/></label>}
      <input type="text" name="website" hidden tabIndex={-1} autoComplete="off" aria-hidden="true"/>
      <label>评论<textarea ref={input} required rows={3} value={message} maxLength={1000} disabled={busy}
        onChange={e=>setMessage(e.target.value)} placeholder={target?'写下你的回复…':'这篇手记让你想到了什么？'}/></label>
      <div className="send"><small>{message.length} / 1000</small>
        <button disabled={busy}>{target ? (staff?'直接回复':'提交回复') : staff?'直接发表':'提交评论'}</button></div>
      {error && <p role="alert">{error}</p>}
      <p role="status">{notice}</p>
    </form>
    {!threads.length && <p className="comment-hint">{all ? '该讨论暂不可见，请检查审核状态和发布范围。' : '还没有评论。欢迎写下第一条。'}</p>}
    <ol className="threads">{threads.map(item=><li key={item.id}>
      <Note item={item}/>
      <button className="respond" disabled={busy} onClick={()=>respond(item)}>回复<span> {item.nickname}</span></button>
      {!!item.replies.length && <ol>{item.replies.map(child=><li key={child.id}><Note item={child}/></li>)}
        {item.more && <li><button disabled={paging} onClick={()=>load(item)}>更多回复 ↓</button></li>}</ol>}
    </li>)}</ol>
    {more && <button disabled={paging} onClick={()=>load()}>更早的评论 ↓</button>}
    {pagingError && <p role="alert">{pagingError}</p>}
  </section>
}
