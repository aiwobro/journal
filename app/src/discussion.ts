import config from '@payload-config'
import { getPayload } from 'payload'
import type { Post } from './payload-types'
import type { Discussion, Identity, Thread } from './commentRules'
import { relationshipID } from './access'

type Article = Pick<Post, 'id' | 'owner' | 'visibility' | 'updatedAt'>

// A public edition never inherits comments written under a narrower audience.
// Link and password editions start fresh with each rotation of reader grants.
export function scopeOf(post: Article) {
  return ['link','password'].includes(post.visibility) ? post.visibility + ':' + post.updatedAt : post.visibility
}

// Call only after checking reading access. Repeat the edition check and select
// parents and children in the same SQLite statement, including reply pagination.
async function threads(post: Article, before: number, focus?: number, after = 0): Promise<Discussion> {
  const owner = relationshipID(post.owner)
  if (!owner) return {items:[], more:false}
  const {db} = await getPayload({config})
  const {rows} = await db.drizzle.$client.execute({
    sql:`WITH roots AS (
      SELECT id,nickname,kind,message,created_at FROM comments
      WHERE post_id=? AND owner=? AND scope=? AND status='approved' AND parent IS NULL
        AND id<? AND ${focus ? 'id=?' : '1'}
        AND EXISTS (SELECT 1 FROM posts WHERE id=? AND owner_id=? AND visibility=?
          AND updated_at=? AND _status='published' AND comments_enabled=1)
      ORDER BY id DESC LIMIT 9
    )
    SELECT r.*, c.id AS child,c.nickname AS name,c.kind AS badge,c.message AS reply,c.created_at AS sent
    FROM roots r LEFT JOIN comments c ON c.id IN (
      SELECT id FROM comments WHERE post_id=? AND owner=? AND scope=? AND status='approved'
        AND parent=r.id AND id>? ORDER BY id LIMIT 5
    ) ORDER BY r.id DESC,c.id`,
    args:[post.id,owner,scopeOf(post),before,...(focus ? [focus] : []),post.id,owner,post.visibility,
      post.updatedAt,post.id,owner,scopeOf(post),after],
  })
  const items: Thread[] = []
  for (const row of rows) {
    let root = items.at(-1)
    if (!root || root.id !== row.id) {
      if (items.length === 8) return {items,more:true}
      root = {id:Number(row.id), nickname:String(row.nickname), kind:row.kind as Identity,
        message:String(row.message), date:String(row.created_at).slice(0,10), replies:[], more:false}
      items.push(root)
    }
    if (!row.child) continue
    if (root.replies.length === 4) root.more = true
    else root.replies.push({id:Number(row.child), nickname:String(row.name), kind:row.badge as Identity,
      message:String(row.reply), date:String(row.sent).slice(0,10)})
  }
  return {items,more:false}
}

export function discussion(post: Article, before = Number.MAX_SAFE_INTEGER, focus?: number) {
  return threads(post,before,focus)
}

export async function replies(post: Article, parent: number, after = 0) {
  const [root] = (await threads(post,Number.MAX_SAFE_INTEGER,parent,after)).items
  return root ? {replies:root.replies,more:root.more} : null
}

// The caller holds the same write queue as moderation until insertion completes.
export async function visibleRoot(post: Article, id: number) {
  return !!await replies(post,id,Number.MAX_SAFE_INTEGER)
}
