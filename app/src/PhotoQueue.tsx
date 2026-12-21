'use client'

import { useEffect, useRef, useState } from 'react'
import { useAuth, useDocumentInfo } from '@payloadcms/ui'
import { batchError } from './writing'
import { relationshipID } from './access'

export function PhotoQueue({ insert, scope, limit, left, available, editable = () => true }: {
  insert: (id: number) => void; scope: '封面' | '每篇' | '每册' | '每条时光'; limit: number
  left: number | null; available: () => number | null; editable?: () => boolean
}) {
  const { user } = useAuth()
  const single = scope === '封面'
  const { data, hasSavePermission, setUploadStatus, uploadStatus } = useDocumentInfo()
  const input = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [pending, setPending] = useState<{ files: File[]; added: number; firstID: number | null }>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => () => controller.current?.abort(), [])
  if (!hasSavePermission || (data?.owner && relationshipID(data.owner) !== user?.id)) return null

  async function upload(file: File, signal: AbortSignal) {
    const form = new FormData()
    form.append('_payload', '{}')
    form.append('file', file)
    const response = await fetch('/api/media?depth=0', {
      method: 'POST', body: form, headers: { 'X-Writer': String(user?.id) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    })
    if (response.status === 507) throw new Error('storage')
    if (!response.ok) throw new Error()
    return relationshipID((await response.json()).doc)
  }

  async function append(files: File[], added = 0, firstID: number | null = null) {
    if (!files.length || controller.current || uploadStatus === 'uploading' || !editable()) return
    const room = available()
    const error = room === null ? '请检查封面并等待正文图片上传完成。' :
      files.length > room ? `本次选择了 ${files.length} 张，超过剩余额度。请减少选择或移除已有照片。` :
      batchError(files)
    if (error) { setMessage(error); return }
    const task = new AbortController()
    controller.current = task
    setBusy(true)
    setUploadStatus?.('uploading')
    let index = 0
    let quotaChanged = false
    try {
      // Only one upload/resize at a time. Never replace the user's editor state
      // with an old snapshot taken before the upload started.
      for (; index < files.length; index++) {
        if (index && (available() ?? 0) < files.length - index) {
          quotaChanged = true
          throw new Error()
        }
        setMessage(`正在上传 ${added + index + 1} / ${added + files.length}，请勿离开页面`)
        // Keep a confirmed upload across retries if the last slot was taken in flight.
        firstID ??= await upload(files[index], task.signal)
        if (!firstID || task.signal.aborted || !editable()) throw new Error()
        if ((available() ?? 0) < 1) throw new Error()
        insert(firstID)
        firstID = null
      }
      setPending(undefined)
      setMessage(single ? '' : (scope === '每篇' ? '已在文末插入 ' : '已添加 ') + (added + files.length) + ' 张照片。')
    } catch (error) {
      if (!task.signal.aborted) {
        setPending({ files: files.slice(index), added: added + index, firstID })
        setMessage((single ? '封面未添加。' : `第 ${added + index + 1} 张未插入。已插入 ${added + index} 张，剩余 ${files.length-index} 张未插入。`) +
          (firstID ? '当前照片已上传，请腾出额度后重试，无需重新上传。' :
            error instanceof Error && error.message === 'storage' ? '存储空间不足或暂不可用，请联系管理员后重试。' :
            quotaChanged ? '可用张数已变化，请检查剩余额度。' : '请检查网络及图片库。'))
      }
    } finally {
      controller.current = null
      if (!task.signal.aborted) { setBusy(false); setUploadStatus?.('idle') }
    }
  }
  const disabled = busy || uploadStatus === 'uploading'
  return <div className={single ? 'sw-cover-upload' : 'photo-batch'} aria-busy={busy}>
    <input ref={input} aria-label={single ? '选择封面文件' : '选择多张照片'} type="file" multiple={!single} hidden
      accept="image/jpeg,image/png,image/webp" onChange={event => {
        const files = Array.from(event.currentTarget.files || [])
        event.currentTarget.value = ''
        void append(files)
      }} />
    {!pending ? <button type="button" disabled={disabled} title={single ? '上传封面' : '每批最多 8 张，按选择顺序插入'}
      onClick={() => input.current?.click()}>{single ? '上传封面' : scope === '每篇' ? '＋ 批量添加到文末' : '＋ 批量上传'}</button> :
      <><button type="button" disabled={disabled} onClick={() => append(pending.files, pending.added, pending.firstID)}>{single ? '重试封面' : '重试剩余照片'}</button>
        {pending.files.length > 1 && <button type="button" disabled={disabled}
          onClick={() => append(pending.files.slice(1), pending.added)}>跳过这张</button>}
        <button type="button" disabled={busy} onClick={() => {setPending(undefined); setMessage('')}}>取消剩余</button></>}
    {!single && <span>{left === null ? '等待图片上传完成' : `${scope}最多 ${limit} 张，还可添加 ${Math.max(0, left)} 张`}</span>}
    <span role="status" className={!message ? 'sw-queue-tip' : undefined}>{message || (!single && '每批最多 8 张，按选择顺序插入')}</span>
  </div>
}
