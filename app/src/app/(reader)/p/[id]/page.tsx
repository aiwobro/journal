import { notFound } from 'next/navigation'
import {storyFilms} from '../../../../publishedVideo'
import { soundtrack } from '../../../../publishedMusic'
import { TrackCard } from '../../Music'
import { publishedStory } from '../../../../published'
import { relationshipID } from '../../../../access'
import { discussion } from '../../../../discussion'
import { Likes } from '../../Likes'
import { Conversation } from '../../Conversation'
import { PasswordGate } from '../../Gate'
import { Related } from '../../Related'
import { Reading } from '../../Journal'
import { minutes, Prose } from '../../Prose'

export default async function Story({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{thread?:string}>
}) {
  const { id } = await params
  const post = await publishedStory(id)
  if (post === 'locked') return <PasswordGate id={id}/>
  if (!post) notFound()
  const url = '/p/' + post.id
  const nodes = post.body.root.children
  const focus = post.staff ? relationshipID((await searchParams).thread) ?? undefined : undefined
  const comments = post.commentsEnabled ? <Conversation initial={await discussion(post,undefined,focus)}
    all={focus ? url + '#comments' : undefined}
    staff={post.staff} url={url + '/comments'} version={post.updatedAt} restricted={post.visibility !== 'public'}/> : null
  const likes = post.likesEnabled ? <Likes key={post.updatedAt} url={url + '/likes'} version={post.updatedAt}/> : null
  const track=await soundtrack(post.soundtrack,post.owner)
  return <Reading related={post.visibility==='public' && <Related id={post.id} revision={post.updatedAt}/>}
    restricted={post.visibility!=='public'} soundtrack={track && <TrackCard track={track}/>} likes={likes} comments={comments} post={{
    url, title: post.title, category: post.category, date: post.updatedAt.slice(0, 10),
    image: relationshipID(post.cover) ? url + '/cover' : undefined,
  }} author={post.byline} duration={minutes(nodes)}>
    <Prose bookmark={post.visibility==='public' ? post.id+':'+Date.parse(post.updatedAt) : undefined} films={await storyFilms(post.body,post.owner)} nodes={nodes} resolve={node => {
      const id = relationshipID(node.value)
      const photo = id && post.pictures.get(id)
      if (!photo) return
      const caption = typeof node.fields?.caption === 'string' && node.fields.caption || photo.alt || ''
      return {
        src:url + '/photos/' + id, alt:photo.alt || caption, caption,
        place:typeof node.fields?.place === 'string' ? node.fields.place : '',
        width:photo.width ?? undefined, height:photo.height ?? undefined,
      }
    }}/>
  </Reading>
}
