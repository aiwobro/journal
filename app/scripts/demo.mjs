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
const bundle = await build({
  entryPoints:['tests/demo.jsx'],write:false,bundle:true,minify:true,charset:'utf8',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},legalComments:'eof',metafile:true,
})
for(const name of Object.keys(bundle.metafile.inputs)){
  assert(/^(node_modules\/(react|react-dom|scheduler|marked)\/|tests\/(demo\.jsx|sketches\.mjs|field-notes\.mjs|structured\.mjs)$|src\/(structure|markdown|commentRules)\.ts$|src\/app\/\(reader\)\/(Browse|Journal|sections|ReadingTools|Prose|Gate|Conversation|Likes|Guestbook|Albums|AudioPlayer|Music|Videos)\.tsx?$)/.test(name),name)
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
<title>山外手记 · V6.3 山外影记</title>
<style>${css}
${await read('src/app/(reader)/audio.css')}
${await read('src/app/(reader)/video.css')}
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
assert(Buffer.byteLength(html)<3000000)
await writeFile('../v6.3.html',html,{flag:'wx'})
console.log('v6.3.html',Buffer.byteLength(html),'bytes; assets:',Object.keys(photos).join(', '),'films:',films.map(f=>Buffer.from(f.video,'base64').length))
