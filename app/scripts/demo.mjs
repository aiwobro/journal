// Run from app/. Only the explicitly listed public design assets and fictional notes enter this file.
import {execFileSync} from 'node:child_process'
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import assert from 'node:assert/strict'

const read = name => readFile(name,'utf8')
const photos = {}, dimensions = {}
const credits = JSON.parse(await read('../samples/credits.json'))
const sizes = {lake:1600,kyoto:1440,italy:1100,forest:1100,coast:1280,sun:1000,tent:1280,boat:1100}
sharp.concurrency(1)
for(const [key,width] of Object.entries(sizes)){
  const bytes = await sharp('../samples/'+key+'.jpg').resize({width,withoutEnlargement:true}).webp({quality:81}).toBuffer()
  photos[key] = bytes.toString('base64')
  const info = await sharp(bytes).metadata()
  dimensions[key]=[info.width,info.height]
}
// Two independent crops of already public samples for the portrait and square layouts.
for (const [key,width,height] of [['forest',600,800],['boat',680,680]]) {
  const bytes = await sharp('../samples/'+key+'.jpg').resize(width,height).webp({quality:78}).toBuffer()
  photos[key+'Print']=bytes.toString('base64')
  dimensions[key+'Print']=[width,height]
}
const films=JSON.parse(execFileSync('/usr/bin/python3',['-IB','scripts/film_sketches.py'],{timeout:90000,encoding:'utf8'}))
assert.equal(films.length,2)
for(const f of films)assert(/^[a-zA-Z0-9+/=]+$/.test(f.video)&&/^[a-zA-Z0-9+/=]+$/.test(f.poster))
// An explicitly fictional archipelago for the public preview. Never bundle
// real geography, the server city catalogue or any user location records.
const islands=[[604,632,400,350],[1160,1100,340,410],[1780,480,350,325],
  [2450,920,420,325],[2980,500,220,310],[2950,1400,290,170],[1850,1340,200,260],
  [1350,350,78,106],[880,1500,105,72],[2600,360,85,90],[428,1170,126,110]]
const drawing=islands.map(([x,y,w,h],i)=>'M'+Array.from({length:144},(_,j)=>{
  const a=j*Math.PI/72,r=.85+.13*Math.sin(3*a+i)+.09*Math.sin(8*a+i)+.04*Math.cos(19*a)+.022*Math.sin(41*a+i)
  return Math.round(x+w*r*Math.cos(a))+','+Math.round(y+h*r*Math.sin(a))
}).join(' ')+'Z').join('')
const bundle = await build({
  plugins:[{name:'fictional-islands',setup(b){
    b.onResolve({filter:/^\.\/timeline\.css$/},()=>({path:'timeline.css',namespace:'inline-css'}))
    b.onLoad({filter:/^timeline\.css$/,namespace:'inline-css'},()=>({contents:'',loader:'empty'}))
    b.onLoad({filter:/[\\/]src[\\/]land\.json$/},()=>({contents:JSON.stringify(drawing),loader:'json'}))
  }}],
  entryPoints:['tests/demo.jsx'],write:false,bundle:true,minify:true,charset:'utf8',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof',metafile:true,
})
for(const name of Object.keys(bundle.metafile.inputs)){
  if(name==='inline-css:timeline.css')continue
  assert(/^(node_modules\/(react|react-dom|scheduler|marked)\/|tests\/(demo\.jsx|sketches\.mjs|field-notes\.mjs|structured\.mjs)$|src\/land\.json$|src\/(structure|markdown|commentRules|travelRules|momentRules|timeline)\.ts$|src\/app\/\(reader\)\/(Browse|Journal|sections|ReadingTools|Prose|Gate|Conversation|Likes|Guestbook|Albums|AudioPlayer|Music|Videos|Travel|AtlasMap|Timeline)\.tsx?$)/.test(name),name)
}
const js = bundle.outputFiles[0].text
const font = (await readFile('public/fonts/shanwai.ttf')).toString('base64')
const css = (await read('src/app/(reader)/reader.css')).replace('/fonts/shanwai.ttf','data:font/ttf;base64,'+font)
const attribution = Object.keys(sizes).map(key=>'https://images.unsplash.com/photo-'+credits[key]).join('\n')
const license = await read('public/fonts/mashanzheng-license.txt')
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>山外手记 · V6.5 山外时光</title>
<style>${css}
${await read('src/app/(reader)/audio.css')}
${await read('src/app/(reader)/video.css')}
${await read('src/app/(reader)/travel.css')}
${await read('src/app/(reader)/timeline.css')}
#demo>div:first-child{min-height:100svh}
#demo main[tabindex="-1"]:focus{outline:none}
.previewLoading{display:grid;place-content:center;text-align:center;background:linear-gradient(140deg,var(--wash),var(--page));color:var(--sub)}
.previewLoading b{font:36px var(--inkfont);color:var(--ink)}
.previewCredit{text-align:center;color:var(--sub);padding:12px 16px 32px;font-size:13px}
</style></head>
<body><div id="demo"><div class="previewLoading" role="status"><b>山外手记</b>正在加载预览…</div></div>
<noscript>请使用启用了 JavaScript 的浏览器打开本预览。</noscript>
<script>window.filmSketches=${JSON.stringify(films)};window.demoPhotos=${JSON.stringify(photos)};window.dimensions=${JSON.stringify(dimensions)};</script>
<script>${js.replace(/<\/script/gi,'<\\/script')}</script>
<!-- Photos: Unsplash
${attribution}
${license.replaceAll('--','—')} -->
</body></html>`
assert(!/\/api\/|\/admin\b|\.runs\/|PAYLOAD_SECRET|@example\.test|localhost|127\.0\.0\.1|\/root\/|site\.sqlite|sourceMappingURL/i.test(html))
assert(html.includes(drawing)&&!html.includes('1808926')&&!html.includes('cities.dat'))
assert(Buffer.byteLength(html)<3000000)
const trial=process.env.DEMO_TRIAL
if(trial)assert.match(trial,/^\.runs\/demo-v65-[A-Za-z0-9]+$/)
const output=trial?trial+'/v6.5.html':'../v6.5.html'
await writeFile(output,html,{flag:'wx'})
console.log(output,Buffer.byteLength(html),'bytes; assets:',Object.keys(photos).join(', '),'films:',films.map(f=>Buffer.from(f.video,'base64').length))
