// Explicit, local-only bootstrap. Refuses to operate on an existing database.
import path from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { getPayload } from 'payload'
import { validMemberPassword } from '../src/adminAuth.ts'

const name = process.env.ADMIN_NAME?.trim()
const email = process.env.ADMIN_EMAIL?.trim()
const password = process.env.ADMIN_PASSWORD
if (!name || !email || !password || !validMemberPassword(password)) {
  throw Error('请在本地设置 ADMIN_NAME、ADMIN_EMAIL 和 16～128 位的 ADMIN_PASSWORD')
}
if (existsSync(path.resolve(process.env.SITE_DATA_DIR || 'data', 'site.sqlite'))) {
  throw Error('数据库已经存在，拒绝重复初始化')
}
if (process.env.NODE_ENV === 'production') throw Error('初始化仅用于本地开发')
process.env.SITE_INIT_SCHEMA = '1'
const { default: config } = await import('../src/payload.config.ts')
const cms = await getPayload({ config })
try {
  // Payload already created the two checkbox columns. Keep private tables outside CMS APIs.
  const migration = readFileSync(new URL('../migrations/v5.3.sql', import.meta.url), 'utf8')
  const tables = migration.split('-- private schema')[1]
  if (!tables) throw Error('缺少点赞表定义')
  await cms.db.drizzle.$client.executeMultiple('BEGIN IMMEDIATE;\n' + tables)
  const timeline=readFileSync(new URL('../migrations/v6.5.sql', import.meta.url),'utf8').split('-- public timeline index')[1]
  if(!timeline)throw Error('缺少时光索引')
  await cms.db.drizzle.$client.executeMultiple('BEGIN IMMEDIATE;\n'+timeline)
  await cms.create({
    collection: 'users', overrideAccess: true, context: { provision: true },
    data: { email, password, name, role: 'admin' },
  })
  console.log('本地数据库已初始化，管理员已创建。')
} finally {
  await cms.destroy()
}
