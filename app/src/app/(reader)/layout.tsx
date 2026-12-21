import type { ReactNode } from 'react'
import './reader.css'
import './audio.css'
import './video.css'
import './discovery.css'
import { ReaderShell } from './ReaderShell'

export const dynamic = 'force-dynamic'
export const metadata = { title: '山外手记', robots: { index: false, follow: false } }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="zh-CN"><body><ReaderShell>{children}</ReaderShell></body></html>
}
