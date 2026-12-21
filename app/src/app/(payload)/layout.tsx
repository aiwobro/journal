import type { ReactNode } from 'react'
import type { ServerFunctionClient } from 'payload'
import config from '@payload-config'
import { RootLayout, handleServerFunctions } from '@payloadcms/next/layouts'
import '@payloadcms/next/css'
import './studio.css'
import './workspace.css'
import './catalog.css'
import './editor.css'
import { importMap } from './admin/importMap.js'

export const dynamic = 'force-dynamic'

const serverFunction: ServerFunctionClient = async args => {
  'use server'
  return handleServerFunctions({ ...args, config, importMap })
}

export default function Layout({ children }: { children: ReactNode }) {
  return <RootLayout config={config} importMap={importMap} serverFunction={serverFunction}>
    {children}
  </RootLayout>
}
