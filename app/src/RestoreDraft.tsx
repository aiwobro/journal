'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast, useAuth } from '@payloadcms/ui'

// The built-in restore control does not submit the revision the author reviewed.
export function RestoreDraft({ slug, id, version }: { slug: string; id: string; version: string }) {
  const router = useRouter()
  const { user } = useAuth()
  const [target, setTarget] = useState<Element | null>(null)
  const [revision, setRevision] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setTarget(document.querySelector('.view-version__version-to-version'))
    const controller = new AbortController()
    // Capture once when opening the comparison, never just before confirming.
    void fetch(`/api/${slug}/${id}?draft=true&depth=0&select[updatedAt]=true`, {
      cache: 'no-store', signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw Error()
      const doc = await response.json()
      if (!doc.updatedAt || String(doc.id) !== id) throw Error()
      if (!controller.signal.aborted) setRevision(doc.updatedAt)
    }).catch(() => { if (!controller.signal.aborted) setError('无法确认最新版本，请重新打开。') })
    return () => controller.abort()
  }, [slug, id])

  async function restore() {
    if (!revision || busy || error || !user || !confirm('将此版本恢复为新草稿？不会直接发布，也不会恢复旧密码和旧授权。')) return
    setBusy(true)
    try {
      const res = await fetch(`/api/${slug}/versions/${version}?draft=true`, {
        method: 'POST', headers: { 'X-Restore-Base': revision, 'X-Writer': String(user.id) },
      })
      if (res.status === 409) {
        setError('已有人保存新版，未恢复。请重新打开并核对。')
        return
      }
      if (!res.ok) throw Error()
      toast.success('已恢复为草稿，请核对内容和权限后再发布。')
      router.push(`/admin/collections/${slug}/${id}`)
    } catch {
      setError('未确认恢复结果，请重新打开核对。')
    }
  }
  const action = error ? <span role="alert">{error}</span> :
    <button type="button" className="btn btn--style-primary btn--size-small" disabled={!user || !revision || busy} onClick={restore}>
      {busy ? '正在恢复…' : '恢复为新草稿'}
    </button>
  return <>
    <style>{'.view-version__restore { display: none !important; }'}</style>
    {target ? createPortal(action, target) : action}
  </>
}
