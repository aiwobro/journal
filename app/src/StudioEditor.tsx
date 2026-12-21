'use client'

import { Link, PublishButton, useAuth, useDocumentInfo, useForm, useFormFields, useFormModified } from '@payloadcms/ui'
import { getNearestEditorFromDOMNode } from '@payloadcms/richtext-lexical/lexical'
import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { relationshipID } from './access'
import type { StoryNode } from './structure'
import { Glyph } from './StudioIcons'

const Preview = dynamic(() => import('./WritingPreview').then(m => m.WritingPreview), { ssr: false })
const modes: Record<string,string> = { public: '公开', link: '仅链接可见', password: '密码阅读', private: '私密' }

// Keep Payload's permission/validation checks, submit handler and version bookkeeping.
export function ConfirmPublish() {
  const visibility = useFormFields(([fields]) => fields.visibility?.value)
  const { hasPublishedDoc } = useDocumentInfo()
  return <span className="sw-publish" onClickCapture={event => {
    if (!window.confirm(`确认以「${modes[String(visibility)] ?? '当前权限'}」发布这篇手记？` +
      (hasPublishedDoc ? '将替换当前发布版，旧分享链接和访客授权失效。' : '这不是保存草稿。'))) {
      event.preventDefault()
      event.stopPropagation()
    }
  }}><PublishButton /></span>
}

export function PublishSettings() {
  const { id, data, hasPublishedDoc, unpublishedVersionCount } = useDocumentInfo()
  const modified = useFormModified()
  const newer = modified || data?._status === 'draft' || unpublishedVersionCount > 0
  return <section className="sw-publish-info" tabIndex={-1} aria-label="手记设置">
    <button type="button" onClick={event => {
      const body = event.currentTarget.closest('form')?.querySelector<HTMLElement>('.ContentEditable__root')
      body?.focus({ preventScroll: true })
      const range = window.getSelection()
      if (range?.rangeCount && body?.contains(range.anchorNode)) {
        const rect = range.getRangeAt(0).getBoundingClientRect()
        if (rect.height) { window.scrollBy(0, rect.y - innerHeight / 2); return }
      }
      body?.scrollIntoView()
    }}>回到正文</button>
    <h2>发布设置</h2>
    <strong>{hasPublishedDoc ? newer ? '已发布 · 另有修改' : '已发布' : id ? '草稿' : '尚未发布'}</strong>
    {id && <Link prefetch={false} href={`/admin/collections/posts/${id}/versions`}><Glyph name="clock" size={16}/>历史版本</Link>}
    {hasPublishedDoc && newer && <p>草稿中的权限和内容不会改变线上版本，重新发布后才生效。</p>}
  </section>
}

export type Snapshot = { title: string; owner: number; cover: number | null; body: {root?: StoryNode} }

// Scroll the page, never rewrite a selection. Ignore IME composition and nested block inputs.
function watchCaret(form: HTMLElement) {
  const viewport = window.visualViewport
  let frame = 0, composing = false
  function check() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (composing || !viewport || viewport.scale !== 1 || innerWidth > 1024) return
      const field = form.querySelector('.rich-text-lexical [contenteditable=true]')
      const selection = window.getSelection()
      if (!field || document.activeElement !== field || !selection?.isCollapsed || !selection.rangeCount ||
          !field.contains(selection.anchorNode)) return
      const rect = selection.getRangeAt(0).getBoundingClientRect()
      if (!rect.height) return
      const top = Math.max(viewport.offsetTop, form.querySelector('.fixed-toolbar')?.getBoundingClientRect().bottom ?? 0) + 10
      const end = viewport.offsetTop + viewport.height - 20
      if (top + rect.height >= end) return
      if (rect.bottom > end) window.scrollBy(0, rect.bottom - end)
      else if (rect.top < top) window.scrollBy(0, rect.top - top)
    })
  }
  function resize() {
    if (viewport && viewport.scale === 1) {
      form.style.setProperty('--sw-keyboard', Math.max(0, innerHeight - viewport.height) + 'px')
      check()
    }
  }
  const start = () => { composing = true }
  const finish = () => { composing = false; check() }
  form.addEventListener('compositionstart', start)
  form.addEventListener('compositionend', finish)
  document.addEventListener('selectionchange', check)
  viewport?.addEventListener('resize', resize)
  return () => {
    cancelAnimationFrame(frame)
    form.removeEventListener('compositionstart', start)
    form.removeEventListener('compositionend', finish)
    document.removeEventListener('selectionchange', check)
    viewport?.removeEventListener('resize', resize)
    form.style.removeProperty('--sw-keyboard')
  }
}

export function EditorTools() {
  const tools = useRef<HTMLDivElement>(null)
  const { getDataByPath } = useForm()
  const { data } = useDocumentInfo()
  const { user } = useAuth()
  const [focus, setFocus] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const invalid = useFormFields(([fields]) => ['visibility','category','soundtrack','cover'].some(k => fields[k]?.valid === false))
  useEffect(() => {
    if (invalid) { setFocus(false); setCollapsed(false) }
  }, [invalid])
  useEffect(() => {
    const form = tools.current?.closest('form')
    if (!form) return
    const stop = watchCaret(form)
    function key(e: KeyboardEvent) {
      if (e.isComposing || e.defaultPrevented || !form?.contains(e.target as Node) || document.querySelector('dialog[open]')) return
      if (e.altKey && e.shiftKey && e.code === 'KeyF') {
        e.preventDefault()
        if ((e.target as Element).closest('.document-fields__sidebar-wrap, .sw-write-cover, .photo-batch')) {
          form.querySelector<HTMLElement>('.ContentEditable__root')?.focus()
        }
        setFocus(v => !v)
      }
      else if (e.key === 'Escape' && !document.querySelector('[role="listbox"], [role="menu"]')) setFocus(false)
    }
    document.addEventListener('keydown', key)
    return () => { stop(); document.removeEventListener('keydown', key) }
  }, [])

  function preview() {
    const owner = relationshipID(data?.owner ?? user?.id)
    if (!owner) return
    // Read Lexical directly once: the Payload field update can still be pending.
    const root = tools.current?.closest('form')?.querySelector('.rich-text-lexical [contenteditable=true]')
    const editor = root && getNearestEditorFromDOMNode(root)
    if (editor?.isComposing()) return
    setSnapshot({ owner, title: String(getDataByPath('title') ?? ''), cover: relationshipID(getDataByPath('cover')),
      body: editor?.getEditorState().toJSON() ?? getDataByPath<Snapshot['body']>('body') ?? {} })
  }
  function settings() {
    if (matchMedia('(min-width: 1100px)').matches) { setCollapsed(v => !v); return }
    const panel = tools.current?.closest('form')?.querySelector<HTMLElement>('.sw-publish-info')
    panel?.focus({ preventScroll: true })
    panel?.scrollIntoView({ block: 'start' })
  }
  return <div className="sw-write" ref={tools} data-focus={focus} data-collapsed={collapsed}>
    <Link href="/admin/collections/posts" prefetch={false} aria-label="返回手记" title="返回手记"><Glyph name="arrow"/><span>手记</span></Link>
    <span className="sw-sync" role="status"/>
    <button type="button" onMouseDown={e => e.preventDefault()} onClick={preview} title="阅读预览" aria-label="阅读预览"><Glyph name="book"/><span>预览</span></button>
    <button type="button" aria-pressed={focus} title={focus ? '退出专注' : '专注写作 (Alt+Shift+F)'}
      aria-label={focus ? '退出专注' : '专注写作'} onPointerDown={e => e.preventDefault()} onClick={() => setFocus(!focus)}>
      <Glyph name="focus"/><span>{focus ? '退出专注' : '专注'}</span></button>
    {!focus && <button type="button" aria-label="手记设置" title="手记设置" onClick={settings}><Glyph name="sliders"/><span>设置</span></button>}
    {snapshot && <Preview snapshot={snapshot} close={() => setSnapshot(undefined)}/>}
  </div>
}
