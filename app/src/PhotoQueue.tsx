'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth, useDocumentInfo } from '@payloadcms/ui'
import { batchError } from './writing'
import { relationshipID } from './access'

export function PhotoQueue({ insert, capacity, editable = () => true }: {
  insert: (id: number) => void; capacity?: number; editable?: () => boolean
}) {
  const { user } = useAuth()
  const { data, hasSavePermission, setUploadStatus } = useDocumentInfo()
  const input = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [remaining, setRemaining] = useState<File[]>([])
  const [inserted, setInserted] = useState(0)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => () => controller.current?.abort(), [])
  if (!hasSavePermission || (data?.owner && relationshipID(data.owner) !== user?.id)) return null

  async function append(files: File[], added = 0) {
    if (!files.length || controller.current || !editable()) return
    const error = capacity !== undefined && files.length > capacity ? '每册最多 80 张。' : batchError(files)
    if (error) { setMessage(error); return }
    const task = new AbortController()
    controller.current = task
    setBusy(true)
    setUploadStatus?.('uploading')
    let index = 0
    try {
      // Only one upload/resize at a time. Never replace the user's editor state
      // with an old snapshot taken before the upload started.
      for (; index < files.length; index++) {
        setMessage('正在上传 ' + (index + 1) + ' / ' + files.length)
        const form = new FormData()
        form.append('_payload', '{}')
        form.append('file', files[index])
        const response = await fetch('/api/media?depth=0', {
          method: 'POST', body: form, headers: { 'X-Writer': String(user?.id) },
          signal: AbortSignal.any([task.signal, AbortSignal.timeout(60000)]),
        })
        if (!response.ok) throw new Error()
        const id = relationshipID((await response.json()).doc)
        if (!id || task.signal.aborted || !editable()) throw new Error()
        insert(id)
      }
      setRemaining([])
      setMessage((capacity === undefined ? '已在文末插入 ' : '已添加 ') + (added + files.length) + ' 张照片。')
    } catch {
      if (!task.signal.aborted) {
        setRemaining(files.slice(index))
        setInserted(added + index)
        setMessage('已插入 ' + (added + index) + ' 张，剩余 ' + (files.length-index) + ' 张未确认。请检查网络及图片库。')
      }
    } finally {
      controller.current = null
      if (!task.signal.aborted) { setBusy(false); setUploadStatus?.('idle') }
    }
  }
  return <div className="photo-batch">
    <input ref={input} aria-label="选择多张照片" type="file" multiple hidden
      accept="image/jpeg,image/png,image/webp" onChange={event => {
        const files = Array.from(event.currentTarget.files || [])
        event.currentTarget.value = ''
        void append(files)
      }} />
    {!remaining.length ? <button type="button" disabled={busy}
      onClick={() => input.current?.click()}>{capacity === undefined ? '＋ 批量添加到文末' : '＋ 批量上传'}</button> :
      <><button type="button" disabled={busy} onClick={() => append(remaining, inserted)}>重试剩余照片</button>
        {remaining.length > 1 && <button type="button" disabled={busy}
          onClick={() => append(remaining.slice(1), inserted)}>跳过这张</button>}
        <button type="button" disabled={busy} onClick={() => {setRemaining([]); setMessage('')}}>取消剩余</button></>}
    <span role="status">{message || '最多 8 张，按选择顺序插入'}</span>
  </div>
}
