'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { postImageIDs, postPhotoLimit, relationshipID } from './access'
import { Prose } from './app/(reader)/Prose'
import { thumb, usePictures } from './StudioCoverField'
import type { Snapshot } from './StudioEditor'

export function WritingPreview({snapshot, close}: {snapshot: Snapshot; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const { title, body, cover, owner } = snapshot
  const ids = postImageIDs(body, cover)
  const query = ids && ids.size <= postPhotoLimit ? [...ids].join(',') : ''
  const result = usePictures(owner, query)
  const pictures = new Map(result?.docs.map(photo => [photo.id, photo]))
  const hero = cover && pictures.get(cover)
  useEffect(() => { dialog.current?.showModal() }, [])
  return createPortal(<dialog ref={dialog} className="sw-reading" aria-label="阅读预览" onClose={close}>
    <header><b>阅读预览</b><button type="button" onClick={() => dialog.current?.close()}>返回写作</button></header>
    <article>
      <small>本页快照 · 仅预览图文排版，不播放音视频，链接不可点击。{query && !result ? '正在读取图片…' :
        !ids || pictures.size !== ids.size ? '部分图片暂不可用。' : ''}</small>
      <h1>{title || '未命名手记'}</h1>
      {hero && <img src={thumb(hero)} alt={hero.alt || ''}/>}
      <Prose preview nodes={body.root?.children ?? []} resolve={node => {
        const photo = pictures.get(relationshipID(node.value) ?? 0)
        if (!photo) return
        const caption = node.fields?.caption
        return { src: thumb(photo), alt: photo.alt || '', place: '',
          caption: typeof caption === 'string' && caption || photo.alt || '' }
      }}/>
    </article>
  </dialog>, document.body)
}
