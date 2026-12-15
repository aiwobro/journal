// Isolated transport + player harness. Run under a limited scope, never on the public site.
// No CMS, real media, credentials or persistent server. One generated 180 s MP3.
import { createServer } from 'node:http'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
import { audioResponse } from '../src/audioStream.ts'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const folder = mkdtempSync('.runs/player-')
const file = folder + '/tone.mp3'
const fixture = spawnSync('ffmpeg', ['-v','error','-nostdin','-filter_threads','1','-threads','1',
  '-f','lavfi','-i','sine=frequency=330:duration=180','-threads','1','-c:a','libmp3lame','-b:a','128k',
  '-id3v2_version','0','-fs','3000000','-n',file], {timeout:15000,killSignal:'SIGKILL'})
assert.equal(fixture.status,0)
const reader = 'src/app/(reader)/'
const css = ['reader.css','audio.css'].map(f => readFileSync(reader+f,'utf8')).join('\n')
const bundle = await build({ stdin: { contents: `
  import { createRoot } from 'react-dom/client'
  import { AudioPlayer } from './src/app/(reader)/AudioPlayer'
  const root = createRoot(document.querySelector('main'))
  root.render(<>
    <AudioPlayer title="山间 · 试音" artist="合成音" seconds={180} src="/first"/>
    <AudioPlayer title="渡口 · 试音" seconds={180} src="/second"/>
    <button onClick={()=>root.unmount()}>离开</button>
  </>)`, loader:'jsx',resolveDir:process.cwd() },jsx:'automatic',bundle:true,write:false,minify:true,
  define:{'process.env.NODE_ENV':'"production"'} })
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+
  '</style><main class="column"></main><script src="/bundle"></script></html>'
let blocked = true
const reads = []
const server = createServer(async (req,res) => {
  if (req.url==='/') return res.writeHead(200,{'content-type':'text/html'}).end(html)
  if (req.url==='/bundle') return res.writeHead(200,{'content-type':'text/javascript'}).end(bundle.outputFiles[0].contents)
  if (!['/first','/second'].includes(req.url)) return res.writeHead(404).end()
  const controller = new AbortController()
  res.once('close',()=>controller.abort())
  const response = await audioResponse(new Request('http://localhost'+req.url,{
    headers:req.headers,method:req.method,signal:controller.signal,
  }),async()=> blocked ? null : {file,type:'audio/mpeg'})
  reads.push(response.status)
  res.writeHead(response.status,Object.fromEntries(response.headers))
  if (!response.body) return res.end()
  try { await pipeline(Readable.fromWeb(response.body),res) }
  catch (error) { if (!controller.signal.aborted) throw error }
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = 'http://127.0.0.1:'+server.address().port+'/'
let browser
try {
  browser = await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--disable-dev-shm-usage','--disable-audio-output']})
  for (const width of [320,390,1366]) {
    const touch = width < 500
    const page = await browser.newPage({viewport:{width,height:820},isMobile:touch,hasTouch:touch,
      reducedMotion:'reduce',colorScheme:width===390?'dark':'light',locale:'zh-CN'})
    const errors = []
    page.on('pageerror',e=>errors.push(e.message))
    page.setDefaultTimeout(9000)
    blocked = true
    reads.length = 0
    await page.goto(url)
    const first = page.locator('.audioPlayer').first()
    const button = first.locator('.trackPlay')
    await button.waitFor()
    assert.deepEqual(reads,[])
    assert(await page.evaluate(()=>Array.from(document.querySelectorAll('audio')).every(a=>a.paused&&!a.currentSrc)))
    if (touch) await button.tap()
    else await button.press('Enter')
    await first.getByText('播放失败，请重试').waitFor()
    assert(reads.includes(404))
    blocked = false
    await first.getByRole('button',{name:/重试/}).click()
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>0.1).catch(async error=>{
      console.log('play diagnostics', reads, errors, await page.locator('audio').first().evaluate(a=>({
        support:a.canPlayType('audio/mpeg'),state:a.readyState,network:a.networkState,
        paused:a.paused,error:a.error?.message,status:a.parentElement.querySelector('[role=status]').textContent,
      })))
      throw error
    })
    assert(reads.includes(206))
    await button.click()
    await first.getByText('已暂停').waitFor()
    const seek = first.getByLabel('播放进度')
    const bounds = await seek.boundingBox()
    await seek.click({position:{x:bounds.width*0.65,y:bounds.height/2}})
    await page.waitForFunction(()=>document.querySelector('audio').currentTime>95)
    const time = await page.locator('audio').first().evaluate(a=>a.currentTime)
    await seek.press('ArrowRight')
    await page.waitForFunction(t=>document.querySelector('audio').currentTime>t,time)
    await first.getByText('静音',{exact:true}).click()
    await first.getByText('取消静音').waitFor()
    await first.getByLabel('音量').press('ArrowLeft')
    await page.waitForFunction(()=>{const a=document.querySelector('audio');return !a.muted && a.volume<1})
    await button.click()
    await first.getByText('播放中').waitFor()
    await page.locator('.trackPlay').last().click()
    await page.waitForFunction(()=>{const [a,b]=document.querySelectorAll('audio');return a.paused && b.currentTime>0})
    await page.locator('audio').last().evaluate(a=>{a.currentTime=a.duration-0.3})
    await page.getByText('已结束').waitFor()
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await button.click()
    await first.getByText('播放中').waitFor()
    const old = await page.locator('audio').first().elementHandle()
    await page.getByText('离开').click()
    await first.waitFor({state:'detached'})
    await page.waitForFunction(a=>a.paused && !a.hasAttribute('src'),old)
    assert.deepEqual(errors,[])
    await page.close()
    console.log('PASS',width,'no preload, reject/retry, MP3, pause, seek, keyboard, mute, volume, exclusive playback, end, release')
  }
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
}
