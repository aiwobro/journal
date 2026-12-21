import { getPayload } from 'payload'
import config from '@payload-config'
import { categories } from './sections'

// One publication snapshot. Never use a hidden article's category or its
// position among other works as a recommendation signal.
export async function Related({id,revision}:{id:number;revision:string}) {
  const {db}=await getPayload({config})
  const {rows}=await db.drizzle.$client.execute({sql:`
    WITH visible AS NOT MATERIALIZED (
      SELECT id,title,category,updated_at FROM posts
      WHERE _status='published' AND visibility='public' AND owner_id IS NOT NULL
    ), current AS (SELECT * FROM visible WHERE id=? AND updated_at=?),
    older AS (SELECT p.* FROM visible p,current c WHERE (p.updated_at,p.id)<(c.updated_at,c.id)
      ORDER BY p.updated_at DESC,p.id DESC LIMIT 1),
    newer AS (SELECT p.* FROM visible p,current c WHERE (p.updated_at,p.id)>(c.updated_at,c.id)
      ORDER BY p.updated_at,p.id LIMIT 1),
    similar AS (SELECT p.* FROM visible p,current c WHERE p.category=c.category AND p.id<>c.id
      AND p.id NOT IN (SELECT id FROM older UNION ALL SELECT id FROM newer)
      ORDER BY p.updated_at DESC,p.id DESC LIMIT 3)
    SELECT '上一篇' label,id,title,category FROM older
    UNION ALL SELECT '下一篇',id,title,category FROM newer
    UNION ALL SELECT '',id,title,category FROM similar`,args:[id,revision]})
  if(!rows.length)return null
  const neighbors=rows.filter(r=>r.label),similar=rows.filter(r=>!r.label)
  return <nav className="column related" aria-label="延伸阅读">
    <div>{neighbors.map(row=><a key={Number(row.id)} href={'/p/'+row.id}>
      <small>{String(row.label)}</small><strong>{String(row.title)}</strong>
    </a>)}</div>
    {similar.length>0&&<><h2>同栏手记</h2>{similar.map(row=><a key={Number(row.id)} href={'/p/'+row.id}>
      {String(row.title)}<small>{categories[row.category as keyof typeof categories]} →</small>
    </a>)}</>}
  </nav>
}
