'use client'

import { useAuth, useDocumentInfo, useForm, useFormBackgroundProcessing, useFormFields, useFormProcessing, toast } from '@payloadcms/ui'
import { useRef, useState } from 'react'
import { relationshipID } from './access'

export function LetterLink() {
  const { id } = useDocumentInfo()
  const parent = useFormFields(([fields]) => relationshipID(fields.parent?.value))
  return <div className="reading-controls">
    <a href={'/guestbook?thread=' + (parent ?? id) + '#letters'} target="_blank" rel="noopener">前往留言板回复 ↗</a>
    <p>请先通过并保存主留言。只有已通过的留言和回复会公开显示。</p>
  </div>
}

export function CommentLink() {
  const { id } = useDocumentInfo()
  const post = useFormFields(([fields]) => relationshipID(fields.post?.value))
  const parent = useFormFields(([fields]) => relationshipID(fields.parent?.value))
  return post ? <div className="reading-controls">
    <a href={'/p/' + post + '?thread=' + (parent ?? id) + '#comments'} target="_blank" rel="noopener">前往当前发布版回复 ↗</a>
    <p>仅通过的评论可在前台回复。撤稿、关闭评论或更改访问范围后，旧讨论可能不可见。</p>
  </div> : null
}

export function ReadingControls() {
  const { id, hasPublishedDoc, collectionSlug, data } = useDocumentInfo()
  const {user}=useAuth()
  async function record(){
    if(!id||!collectionSlug||!user||!window.confirm('从公开作品创建一份私密时光草稿？只关联作品，不复制内容、日期或地点。'))return
    setSaving(true)
    try{
      const res=await fetch('/api/moments?draft=true&depth=0',{method:'POST',
        headers:{'Content-Type':'application/json','X-Writer':String(user.id)},
        body:JSON.stringify({_status:'draft',title:'待补记的时光',visibility:'private',links:[{kind:collectionSlug,id:Number(id)}]})})
      if(!res.ok)throw Error()
      const draft=(await res.json()).doc.id
      setDraft(draft)
    }catch{toast.error('未确认创建，请核对作品是否公开发布并查看时光草稿。')}
    finally{setSaving(false)}
  }
  const [draft,setDraft]=useState<number>()
  const mode = useFormFields(([fields]) => fields.visibility?.value)
  const { submit } = useForm()
  const processing = useFormProcessing()
  const background = useFormBackgroundProcessing()
  const input = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [link, setLink] = useState('')
  const url = (collectionSlug === 'moments' ? '/timeline/' : collectionSlug === 'places' || collectionSlug === 'trips' ? '/map/'+collectionSlug+'/' : collectionSlug === 'videos' ? '/videos/' : collectionSlug === 'music' ? '/music/' : collectionSlug === 'albums' ? '/albums/' : '/p/') + id

  async function save() {
    const password = input.current?.value ?? ''
    if ([...password.trim()].length < 10 || password.length > 128) {
      return toast.error('请输入 10–128 位阅读密码，首尾空格不计入最小长度。')
    }
    setSaving(true)
    try {
      const result = await submit({
        method: 'PATCH', action: '/api/' + collectionSlug + '/' + id + '?draft=true&depth=0',
        overrides: { _status: 'draft', newReadingPassword: password }, skipValidation: true,
        disableSuccessStatus: true,
      })
      if (!result?.res?.ok) throw Error()
      if (input.current) input.current.value = ''
      toast.success('密码已保存到草稿，发布后生效。')
    } catch { toast.error('未确认保存，请检查草稿版本后再试。') }
    finally { setSaving(false) }
  }

  async function share() {
    setLink('')
    try {
      const result = await fetch(url + '/unlock', { method: 'POST', headers: { 'Content-Type':'application/json' },
        body: JSON.stringify({ action: 'share' }) })
      if (!result.ok) throw Error()
      const value = location.origin + url + '/invite#' + (await result.json()).key
      try {
        await navigator.clipboard.writeText(value)
        toast.success('已复制当前发布版的分享链接。')
      } catch { setLink(value) }
    } catch { toast.error('请先以「仅链接可见」发布，再获取新链接。') }
  }

  return <div className="reading-controls">
    {mode === 'password' && (id ? <>
      <label>新阅读密码（10–128 位）
        <input ref={input} readOnly={saving} type="password" autoComplete="new-password" maxLength={128}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}/>
      </label>
      <button type="button" disabled={saving || processing || background} onClick={save}>保存密码到草稿</button>
      <p>输入不会自动保存。首次设置或改密请先点上方按钮，再发布。改为私密并发布可撤销访问。</p>
    </> : <p>请先保存草稿，再设置阅读密码。</p>)}
    {mode === 'link' && id && <>
      <p>持链接者可阅读和转发。发布后再复制，每次重新发布须重新分享。</p>
      <button type="button" onClick={share}>复制已发布版分享链接</button>
      {link && <><p role="status">未能访问剪贴板，请手动复制完整链接。</p>
        <input aria-label="手动复制链接" autoFocus readOnly value={link} onFocus={e=>e.target.select()}/></>}
    </>}
    {id && hasPublishedDoc && collectionSlug!=='moments' && relationshipID(data?.owner)===user?.id &&
      (draft?<a href={'/admin/collections/moments/'+draft} target="_blank" rel="noopener">继续编辑时光草稿 ↗</a>:
        <button type="button" disabled={saving||processing||background} onClick={record}>记录到时光 · 创建私密草稿</button>)}
    {id && hasPublishedDoc && <a href={url} target="_blank" rel="noopener">查看已发布版 ↗</a>}
  </div>
}
