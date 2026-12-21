import type { ReactNode } from 'react'
import { Back, Header, Cover, Icon } from './Browse'
import { categories, sections, listing, type Category, type Entry } from './sections'

const anchor = (post: Entry) => 'entry-' + post.url.split(/[=/]/).at(-1)

export function Footer({ root }: {root: string}) {
  return <footer className="wrap"><a href={root}>山外手记</a><a href="#top">返回页首 ↑</a></footer>
}

type JournalProps = { entries: Entry[]; section?: Category; page: number; pages: number; root?: string }

export function Journal({ entries, section, page, pages, root = '/' }: JournalProps) {
  const front = !section && page === 1
  const Heading = front ? 'h2' : 'h1'
  return <div id="top">
    <Header root={root} section={section} overlay={front}/>
    <main>
      {front && <Cover entries={entries}/>}
      <section id="notes" className={front ? 'glow' : 'glow archive'}>
        <div className="wrap">
          <div className="heading">
            <Heading>{section ? categories[section] : front ? '最近更新' : '全部手记'}</Heading>
            <nav aria-label="筛选栏目">
              <a href={listing(root)} aria-current={!section ? 'true' : undefined}>全部</a>
              {sections.map(key => <a key={key} href={listing(root, key)}
                aria-current={section === key ? 'true' : undefined}>{categories[key].slice(0, 2)}</a>)}
            </nav>
          </div>
          {!entries.length && <p className="empty">{section ? '这个栏目还没有手记。' : '还没有公开的手记。'}</p>}
          <div className="cards">
            {/* Request the lead card with the hero, not after its no-store response completes. */}
            {entries.map((post, index) => <a id={anchor(post)} href={post.url} key={post.url}
              className={'entry ' + post.category + (post.image ? ' photo' : '')}>
              {post.image ? <img src={post.image} srcSet={index === 0 ? undefined : post.thumb} alt=""
                loading={front && index === 0 ? 'eager' : 'lazy'} /> :
                <span className="motif" aria-hidden="true">{post.category === 'tech' ? '</>' : '山外'}</span>}
              <div>
                <small>{categories[post.category]}　/　<time dateTime={post.date}>{post.date.replaceAll('-', '.')}</time></small>
                <h3>{post.title}</h3>
              </div>
              <i><Icon name="open"/></i>
            </a>)}
          </div>
          {pages > 1 && <nav className="pages" aria-label="手记分页">
            {page > 1 && <a href={listing(root, section, page - 1)}>← 上一页</a>}
            <span>{page} / {pages}</span>
            {page < pages && <a href={listing(root, section, page + 1)}>下一页 →</a>}
          </nav>}
        </div>
      </section>
    </main>
    <Footer root={root}/>
  </div>
}

export function Reading({ post, author, duration, children, likes, comments, related, root = '/', soundtrack, restricted }: {
  soundtrack?:ReactNode; restricted?:boolean; related?:ReactNode
  post: Entry; author: string; duration: number; children: ReactNode; likes?: ReactNode; comments?: ReactNode; root?: string
}) {
  return <div id="top">
    <Header root={root} section={post.category}/>
    <main className="reader" data-restricted={restricted || undefined}>
      <article>
        <div className={'storyHead landscape' + (post.image ? '' : ' plain')}>
          {post.image && <img src={post.image} className="scene" alt="" fetchPriority="high"/>}
          <div className="column">
            <Back root={root} id={anchor(post)}/>
            <a className="eyebrow" href={listing(root, post.category)}>{categories[post.category]}</a>
            <h1>{post.title}</h1>
            <div className="meta">{author && <span>{author}</span>}
              <time dateTime={post.date}>更新于 {post.date.replaceAll('-', '.')}</time>
              <span>约 {duration} 分钟</span>
            </div>
          </div>
        </div>
        {soundtrack && <div className="column soundtrack">{soundtrack}</div>}
        <div className="column prose">{children}</div>
      </article>
      {likes}
      {related}
      {comments}
      <nav className="column end" aria-label="继续阅读">
        <a href={listing(root)}>← 全部手记</a><a href={listing(root, post.category)}>更多{categories[post.category]} →</a>
      </nav>
    </main>
    <Footer root={root}/>
  </div>
}
