// Entry for the isolated static build; no Payload, session data or server modules.
import { createRoot } from 'react-dom/client'
import { useLayoutEffect, useState } from 'react'
import {Timeline,MomentPage} from '../src/app/(reader)/Timeline'
import {batch,selection} from '../src/timeline'
import { Travel, TravelDetail } from '../src/app/(reader)/Travel'
import { VideosPage, VideoDetail } from '../src/app/(reader)/Videos'
import { AlbumIndex, AlbumView } from '../src/app/(reader)/Albums'
import { Likes } from '../src/app/(reader)/Likes'
import { Guestbook } from '../src/app/(reader)/Guestbook'
import { Conversation } from '../src/app/(reader)/Conversation'
import { PasswordGate } from '../src/app/(reader)/Gate'
import { Journal, Reading } from '../src/app/(reader)/Journal'
import { MusicPage, MusicRoom, TrackCard } from '../src/app/(reader)/Music'
import { sketch, durations } from './sketches.mjs'
import { rememberListing, sections } from '../src/app/(reader)/sections'
import { notes } from './field-notes.mjs'
import { extras, gallery, intro, markdown, title } from './structured.mjs'
import { importMarkdown } from '../src/markdown'
import { minutes, Prose } from '../src/app/(reader)/Prose'

const root = location.href.split(/[?#]/)[0]
const photos = Object.fromEntries(Object.entries(window.demoPhotos).map(([key,data]) => {
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  return [key, URL.createObjectURL(new Blob([bytes], {type:'image/webp'}))]
}))
const entries = notes.map(({title,category,cover},i) => ({
  title, category, url: root+'?post='+(i+1), image: photos[cover],
  date: '2026-06-'+String(24-3*i).padStart(2,'0'),
}))

entries[0].title=title
const line=(text,type='paragraph',format=0)=>({type,children:[{type:'text',text,format}]})
function story(index) {
  if (index===0) {
    const {nodes}=importMarkdown(markdown,()=> 'demo')
    nodes.splice(1,0,...gallery.map(([key,caption,place])=>({type:'upload',key,caption,place})))
    return [line(intro),...nodes,...extras.map(fields=>({type:'block',fields}))]
  }
  return notes[index].blocks.map(value=>{
    if (typeof value === 'string') return line(value)
    if (value.heading) return {...line(value.heading,'heading'),tag:'h2'}
    if (value.quote) return line(value.quote,'quote')
    if (value.code) return line(value.code,'paragraph',16)
    if (value.list) return {type:'list',listType:'number',children:value.list.map(item=>line(item,'listitem'))}
    return {type:'upload',key:value.photo,caption:value.caption}
  })
}

const letters = {more:false, items:[
  {id:2,nickname:'松间客',kind:'visitor',date:'2026-06-26',message:'水边那条小路，清晨走起来一定很安静。你在那里等了多久？',
    more:false,replies:[{id:3,nickname:'林舟',kind:'author',date:'2026-06-26',message:'在岸边坐了差不多半小时，直到第一班船开过来。'}]},
  {id:1,nickname:'六月的风',kind:'visitor',date:'2026-06-25',message:'最喜欢北岸的那张照片，像是能听见风声。',more:false,replies:[]},
]}

const guestLetters = {more:false,items:[
  {id:4,nickname:'青苔',kind:'visitor',date:'2026-06-28',message:'从一篇山行手记走到这里。今天小城下了一场雨，窗外的香樟树又绿了一层。',
    more:false,replies:[{id:5,nickname:'林舟',kind:'author',date:'2026-06-28',message:'谢谢你捎来的雨声。山里也刚放晴，正适合去走走。'}]},
  {id:2,nickname:'北岸',kind:'visitor',date:'2026-06-25',message:'很喜欢这里的照片。下次出门，我也要试试在同一个地方多停一会儿。',
    more:false,replies:[{id:3,nickname:'小溪',kind:'admin',date:'2026-06-26',message:'慢下来会看见不一样的风景。欢迎常来坐坐。'}]},
  {id:1,nickname:'木格窗',kind:'visitor',date:'2026-06-22',message:'路过，留一个傍晚的问候。',more:false,replies:[]},
]}

const captions={
  lake:['晨雾慢慢退到对岸。','湖畔','05:35'],forestPrint:['光从树梢落下来。','北岸小径','06:20'],
  boatPrint:['风停了一会儿。','渡口','07:10'],italy:['山的另一边还是山。','山口','09:15'],
  forest:['午后，走进一片深绿。','林间','14:30'],sun:['最后一缕日光。','西坡','18:45'],
  tent:['在山脚下度过一晚。','营地','19:20'],coast:['浪花退去，露出一小片沙滩。','海湾','16:10'],
  kyoto:['从小巷一直走到屋檐下。','旧街','10:00'],boat:['想把这片水色带回去。','栈桥','08:20'],
}
const albums=[
  ['雾散之前，沿湖走走','从湖边的木屋出发，穿过一小片树林。到渡口时，山的轮廓已经清晰了。','lake forestPrint boatPrint italy forest boat'],
  ['山谷里的黄昏','走到日落，才想起来支帐篷。','sun tent forestPrint'],
  ['在海与山之间','沿着水的方向走，找一条回山里的路。','coast boat italy'],
  ['穿过旧街','避开热闹的大路，听檐下的风铃。','kyoto forest lake'],
].map(([title,summary,keys],i)=>{
  const date=['2026-06-30','2026-06-18','2026-05-12','2026-04-08'][i]
  const items=keys.split(' ').map(key=>{
    const [caption,place,time]=captions[key], [width,height]=window.dimensions[key]
    return {src:photos[key],thumb:photos[key],alt:caption,caption,place,taken:date+' '+time,width,height}
  })
  return {photos:items,entry:{title,summary,author:i===2?'小溪':'林舟',date,count:items.length,
    url:root+'?album='+(i+1),image:items[0].src}}
})

const localBlob=(data,type)=>URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type}))
const films=window.filmSketches.map(({width,height,seconds,poster,video},i)=>{
  const cover=localBlob(poster,'image/webp')
  return {id:i+1,width,height,seconds,cover,thumb:cover,src:localBlob(video,'video/mp4'),url:root+'?film='+(i+1),
    title:i?'蓝调时刻，归帆':'朝雾散去，一叶小舟',artist:'山外 · 原创短片',place:i?'西湾':'湖畔',taken:i?'日暮':'清晨',
    summary:i?'山色一点点暗下来，远处的帆还亮着。竖屏无声短片。':'听见第一声鸟鸣的时候，小船已经驶过了半座山。横屏配乐短片。'}
})

const music=[
  ['湖面微光','lake','天色慢慢亮起来，第一只船离开岸边。'],
  ['松间晚风','forest','走到林子的尽头，把一小段暮色带回家。'],
].map(([title,cover,summary],i)=>({title,cover:photos[cover],summary,artist:'山外 · 原创合成小曲',
  src:String(i),seconds:durations[i],url:root+'?track='+(i+1)}))

// Fictional recollections only. Reuse photo blobs rather than embedding new files.
const memories=[
  ['2026-04-03','雾散的时候，我们出发了','travel','lake','天没亮就往码头走。船夫递给我一杯热茶，说雪线就在雾后面。第四天，在松林的尽头，我终于看见那条白色的线。','2026-04-09',true],
  ['2026-03-25T17:12','窗台上的第一片新叶','life','','出门前还只是一点绿，回来时，叶子已经舒展开了。'],
  ['2026-02','听见晚风','growth','forest','试着用几个音符，记下松林里风穿过枝梢的声音。'],
  ['2025-12','这一年的十二张照片','review','boat','每个月选一张。翻到最后，才发现最喜欢的还是有人的风景。','',true],
  ['2025-10-03','在白崖，等一场日落','travel','coast','原以为是去看海，回来时记住的却是路边的小花。'],
  ['2025-06','写给自己的相册','tech','','试着写了一个小程序，把散落的照片按颜色排列。'],
  ['2025-03-19','第一次拍到飞鸟','photo','boatPrint','拍了很多张空空的水面，终于有一只飞进画框。'],
  ['2024-10','每周走一条新路','life','forestPrint','周末，带着相机出门，不设目的地。','至今',true],
  ['2024-07-08','把夏天装进玻璃瓶','life','','梅子、冰糖，还有耐心。'],
  ['2024-01','一个人的山路','growth','italy','走得很慢，但没有回头。'],
  ['2023-12','留住这一年','review','','把没寄出的明信片收进木盒。'],
  ['2023-05','我们的第一顶帐篷','travel','tent','半夜醒来，雨点落在头顶，像一场小小的演奏。'],
  ['2022','开始学摄影','photo','sun','从一台旧相机开始，学习看见。','2023',true],
  ['2020','离开熟悉的小镇','growth','','只记得那一年，窗外都是没见过的树。'],
  ['2025-04','海边来信','life','coast','在潮岛的邮局，给未来的自己寄一封信。'],
].map(([date,title,topic,key,summary,until='',featured=false],i)=>({id:i+1,date,title,topic,summary,until,featured,
  image:photos[key],approx:date.length===4,author:i===14?'2':''}))

function timeView(query){
  const s=selection(query),authors=[{key:'',name:'林舟'},{key:'2',name:'小禾'}]
  const item=memories.find(m=>m.id===Number(query.get('moment')))
  if(item){
    const links=item.id===1?[
      ['trips',{title:'从雾湖到雪线',url:root+'?trips=1'}],['places',{title:'雾湖初醒',url:root+'?places=1'}],
      ['albums',albums[0].entry],['posts',entries[0]],['music',music[0]],['videos',films[0]]
    ]:item.id===3?[['music',music[1]]]:item.id===5?[['trips',{title:'向南，去看海',url:root+'?trips=2'}]]:[]
    return <MomentPage root={root} item={{...item,author:authors.find(a=>a.key===item.author).name,
      links:links.map(([kind,w])=>({kind,url:w.url,title:w.title})),
      photos:[item.image,...item.id===1?[photos.forest,photos.italy]:[]].filter(Boolean).map(src=>({src,thumb:src,alt:item.title,caption:''}))}}/>
  }
  const all=memories.filter(m=>m.author===s.author&&(!s.topic||m.topic===s.topic)&&(!s.featured||m.featured))
    .sort((a,b)=>(s.asc?1:-1)*(a.date.localeCompare(b.date)||a.id-b.id))
  const filtered=all.filter(m=>m.date.startsWith(s.year))
  return <Timeline root={root} data={{authors,selection:s,years:[...new Set(all.map(m=>m.date.slice(0,4)))],
    count:filtered.length,cards:filtered.slice((s.page-1)*batch,s.page*batch)}}/>
}

function Demo({search, restoreY}) {
  const query = new URLSearchParams(search)
  const section = sections.find(key => key === query.get('category'))
  useLayoutEffect(() => {
    const main = document.querySelector('#demo main')
    if (main) {
      main.tabIndex = -1
      main.focus({preventScroll:true})
    }
    const target = document.getElementById(location.hash.slice(1))
    if (restoreY != null) window.scrollTo({top:restoreY,behavior:'instant'})
    else if (target) target.scrollIntoView({behavior:'instant'})
    else window.scrollTo({top:0,behavior:'instant'})
  }, [search, restoreY])
  const [opened, setOpened] = useState(false)
  if(query.has('timeline')||query.has('moment'))return timeView(query)
  if(['map','places','trips'].some(k=>query.has(k))){
    const places=[
      ['雾湖初醒','风屿','浅湾',604,632,'lake','木船划过湖面，水杉的影子碎成一片一片。'],
      ['松径的午后','风屿','松丘',1160,1100,'forest','树荫将山路剪成一段段。我们把野餐布铺在最后一片光里。'],
      ['云上有雪','风屿','云顶',1780,480,'italy','刚走出林线，风把雪沫带到了脸上。'],
      ['晚风经过白崖','潮岛','远岸',2450,920,'coast','潮水退去，石滩上多出一条通往灯塔的小路。'],
      ['暮色里的小港','潮岛','星港',2980,500,'boat','等到天际只剩最后一线橘色，归帆才从远处出现。'],
      ['日落以南','潮岛','南汀',2950,1400,'sun','写在旅程的最后一晚，愿下一次相见，仍有星空。'],
    ].map(([title,country,city,x,y,key,summary],i)=>({id:i+1,title,country,city,point:{lon:x/10-180,lat:90-y/10},precision:'city',image:photos[key],summary}))
    const trips=[
      {id:1,title:'从雾湖到雪线',summary:'沿着群岛向东，一路经过水面的薄雾、松针的香气和山巅未融的雪。',stops:[[1,'2026-04-03','2026-04-04'],[2,'2026-04-06'],[3,'2026-04-09']]},
      {id:2,title:'向南，去看海',summary:'从旧日的湖畔出发，走到有海鸟盘旋的白色山崖。',stops:[[1,'2025-10-01'],[4,'2025-10-03'],[5,'2025-10-06'],[6,'2025-10-08']]}
    ].map(t=>({...t,stops:t.stops.map(([place,arrival,departure=''])=>({place,arrival,departure}))}))
    const place=places.find(p=>String(p.id)===query.get('places'))
    const trip=trips.find(t=>String(t.id)===query.get('trips'))
    const work=place||trip
    if(!work)return <Travel atlas={{places,trips}} root={root}/>
    const visits=place?trips.flatMap(t=>t.stops.filter(s=>s.place===place.id).map(s=>({...s,id:t.id,title:t.title}))):[]
    const works=[{...entries[0],kind:'posts'},{...albums[0].entry,kind:'albums'},{...films[0],kind:'videos'}]
    return <TravelDetail root={root} item={{...work,kind:place?'places':'trips',stops:trip?.stops||[],visits,works,
      memories:work.id===1?[memories[0]]:trip?.id===2?[memories[4]]:[],
      places:place?[place]:trip.stops.map(s=>places[s.place-1])}}/>
  }
  if(query.has('videos'))return <VideosPage entries={films} root={root}/>
  const film=films[Number(query.get('film'))-1]
  if(film)return <VideoDetail film={film} root={root}/>
  if(query.has('music'))return <MusicPage entries={music} root={root}/>
  const song=music[Number(query.get('track'))-1]
  if(song)return <MusicPage entries={[song]} root={root} detail/>
  if (query.has('albums')) return <AlbumIndex entries={albums.map(a=>a.entry)} root={root} page={1} pages={1}/>
  const album=albums[Number(query.get('album'))-1]
  if (album) return <AlbumView {...album} track={music[albums.indexOf(album)%2]} root={root}/>
  if (query.has('guestbook')) return <Guestbook demoRoot={root} initial={guestLetters}/>
  if (query.has('gate')) {
    if (!opened) return <PasswordGate id="example" demo={{root:root+'?home=1',open:()=>setOpened(true)}}/>
    return <Reading post={{title:'半山夜宿 · 雾起之前',category:'travel',image:photos.lake,
      url:root+'?gate=1',date:'2026-06-24'}} root={root} author="林舟" duration={1}>
      <Prose nodes={[line('木窗外只听见山溪的声音。'),line('借宿的木屋藏在山坳里。天还没亮，我提着鞋走到岸边，薄雾正从水面慢慢升起来。'),
        {type:'upload',key:'forest',caption:'回程的山径。'},line('这是虚构的阅读示例，离线文件不提供真实访问保护。')]}
        resolve={n=>({src:photos[n.key],alt:n.caption,caption:n.caption})}/>
    </Reading>
  }
  const index = Number(query.get('post')) - 1
  if (entries[index]) {
    const nodes=story(index)
    if(index===0)nodes.splice(1,0,{type:'block',fields:{blockType:'film',video:1}})
    return <Reading post={entries[index]} soundtrack={index<2?<TrackCard track={music[index]}/>:undefined} author="林舟" root={root} duration={minutes(nodes)}
      likes={<Likes demo={index===0 ? 26 : 8}/>}
      comments={<Conversation demo initial={index === 0 ? letters : {more:false,items:[]}}/>}>
      <Prose films={films} nodes={nodes} resolve={n=>({src:photos[n.key],alt:n.caption,caption:n.caption,place:n.place})}/>
    </Reading>
  }
  return <Journal entries={entries.filter(item => !section || section === item.category)}
    section={section} page={1} pages={1} root={root}/>
}

// This file is a single self-contained document. Keep the photo blobs and
// JS runtime alive across internal views, but reset each view's demo inputs.
const app = createRoot(document.getElementById('demo'))
let search = location.search
function render(restoreY) {
  search = location.search
  app.render(<MusicRoom demoSource={sketch}>
    <Demo key={search} search={search} restoreY={restoreY}/>
    <div className="previewCredit">V6.5 设计预览 · 时光为虚构示例，互动及解锁仅模拟 · 虚构群岛与旅程，非真实地图 · 原创短片与合成音乐 · 人物、文字和相册信息均为虚构 · 摄影来自 Unsplash</div>
  </MusicRoom>)
}
render()
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target.closest?.('a[href]')
  if (!link || link.target || link.hasAttribute('download') || link.href.split(/[?#]/)[0] !== root) return
  // Native fragment links (TOC, back to top) don't need a new view.
  if (link.search === search && link.hash) return
  if (link.search === search) {
    event.preventDefault()
    if (location.hash) history.replaceState(null,'',link.href)
    window.scrollTo({top:0,behavior:'instant'})
    return
  }
  try {
    rememberListing(link)
    history.replaceState({y:scrollY},'',location.href)
    history.pushState(null,'',link.href)
  } catch {
    // Some local file viewers disallow history changes. Keep normal links usable.
    return
  }
  event.preventDefault()
  render()
})
window.addEventListener('popstate', event => {
  if (location.search !== search) render(event.state?.y)
})
