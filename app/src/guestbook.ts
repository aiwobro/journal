import { headers } from 'next/headers'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { Discussion, Identity, Thread } from './commentRules'

export async function letterWriter() {
  const incoming = await headers()
  if (!incoming.has('authorization') && !incoming.get('cookie')?.includes('shanwai-token=')) return null
  const cms = await getPayload({config})
  const {user} = await cms.auth({headers:incoming})
  return user ? { id:user.id, kind:user.role, nickname:user.name } : null
}

// Fetch approved parents and a bounded page of their approved replies in one
// snapshot. The composite index also orders matching rows by SQLite rowid.
export async function readLetters(parent?:number, before = Number.MAX_SAFE_INTEGER):Promise<Discussion> {
  const {db} = await getPayload({config})
  const {rows} = await db.drizzle.$client.execute({
    sql:`WITH roots AS (
      SELECT id,nickname,message,created_at FROM letters
      WHERE status='approved' AND parent IS NULL AND ${parent ? 'id=?' : 'id<?'}
      ORDER BY id DESC LIMIT 9
    )
    SELECT r.id,r.nickname,r.message,r.created_at,
      c.id AS child,c.nickname AS name,c.kind,c.message AS reply,c.created_at AS sent
    FROM roots r LEFT JOIN letters c ON c.id IN (
      SELECT id FROM letters WHERE status='approved' AND parent=r.id AND id<?
      ORDER BY id DESC LIMIT 5
    ) ORDER BY r.id DESC,c.id DESC`,
    args:parent ? [parent,before] : [before,Number.MAX_SAFE_INTEGER],
  })
  const items:Thread[] = []
  for (const row of rows) {
    let root = items.at(-1)
    if (!root || root.id !== row.id) {
      if (items.length === 8) return {items,more:true}
      root = {id:Number(row.id),nickname:String(row.nickname),kind:'visitor',message:String(row.message),
        date:String(row.created_at).slice(0,10),replies:[],more:false}
      items.push(root)
    }
    if (!row.child) continue
    if (root.replies.length === 4) root.more = true
    else root.replies.unshift({id:Number(row.child),nickname:String(row.name),kind:row.kind as Identity,
      message:String(row.reply),date:String(row.sent).slice(0,10)})
  }
  return {items,more:false}
}

// Both predicates run in the INSERT itself. A simultaneous moderation action
// cannot slip between checking the parent and creating the public reply.
export async function insertLetter(nickname:string, message:string, kind:Identity, parent?:number) {
  const {db} = await getPayload({config})
  const result = await db.drizzle.$client.execute(parent ? {
    sql:`INSERT INTO letters(status,nickname,kind,message,parent)
      SELECT 'approved',?,?,?,id FROM letters WHERE id=? AND status='approved' AND parent IS NULL RETURNING id,created_at`,
    args:[nickname,kind,message,parent],
  } : {
    sql:`INSERT INTO letters(status,nickname,kind,message)
      SELECT 'pending',?,'visitor',? WHERE (SELECT count(*) FROM letters WHERE status='pending') < 200 RETURNING id,created_at`,
    args:[nickname,message],
  })
  const row = result.rows[0]
  if (!row) return null
  return {id:Number(row.id),kind,nickname,message,date:String(row.created_at).slice(0,10)}
}
