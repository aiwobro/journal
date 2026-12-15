// Browser/HTTP transport experiment only. Pass the directory NAME from video-lab.py.
// Mimic Next's missing Content-Length, without starting the CMS or any public listener.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { lstatSync } from 'node:fs'
import { videoResponse } from '../src/audioStream.ts'

const id = process.argv[2]
assert.match(id, /^video-lab-[\w-]+$/)
const folder = '.runs/' + id
assert(lstatSync(folder).isDirectory())
const sizes = new Map(['/copy.mp4','/convert.mp4'].map(name => {
  const info = lstatSync(folder + name)
  assert(info.isFile() && info.size > 0 && info.size <= 16*1024**2)
  return [name, info.size]
}))
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH)
let granted = true
let slow = false
const requests = []
const server = createServer(async (req, res) => {
  if (req.headers.host !== `127.0.0.1:${server.address().port}`) return res.writeHead(404).end()
  if (req.url === '/') {
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store'})
    return res.end(`<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width, initial-scale=1">
      <button>播放</button><video controls playsinline preload="none" style="display:block;width:100%;height:70vh;object-fit:contain"></video>
      <script>const v=document.querySelector('video');document.querySelector('button').onclick=()=>{
        v.src=location.hash==='#portrait'?'/copy.mp4':'/convert.mp4';v.play()
      }</script></html>`)
  }
  if (!sizes.has(req.url)) return res.writeHead(404).end()
  const abort = new AbortController()
  res.on('close', () => abort.abort())
  const input = new Request('http://localhost'+req.url, { method:req.method, headers:req.headers, signal:abort.signal })
  const response = await videoResponse(input, async () => granted ? {file:folder+req.url,type:'video/mp4'} : null)
  requests.push({range:req.headers.range,status:response.status})
  const headers = Object.fromEntries(response.headers)
  delete headers['content-length']
  res.writeHead(response.status, headers)
  if (!response.body) return res.end()
  // Limit the initial sequential transfer so seek cannot just hit a fully buffered clip.
  const throttle = slow && /^bytes=0-/.test(req.headers.range || '')
  async function* pace(source, {signal}) {
    let sent = 0
    for await (const chunk of source) {
      if (throttle && sent >= 512*1024) await wait(180, undefined, {signal})
      yield chunk
      sent += chunk.byteLength
    }
  }
  try { await pipeline(response.body, pace, res) } catch (error) {
    if (!abort.signal.aborted) throw error
  }
})
server.listen(0, '127.0.0.1')
await once(server,'listening')
const base = `http://127.0.0.1:${server.address().port}`
let browser
try {
  for (const [url, size] of sizes) {
    granted = true
    const head = await fetch(base+url, {method:'HEAD'})
    assert.equal(head.headers.get('x-video-bytes'), String(size))
    assert(!head.headers.has('content-length'))
    const probe = await fetch(base+url, {headers:{range:'bytes=0-1'}})
    assert.equal(probe.status, 206)
    assert.equal(probe.headers.get('content-range'), 'bytes 0-1/'+size)
    assert(!probe.headers.has('content-length'))
    assert.equal((await probe.arrayBuffer()).byteLength, 2)
    granted = false
    for (const method of ['GET','HEAD']) for (const range of ['bytes=2-', 'bytes=10-2']) {
      const denied = await fetch(base+url, {method,headers:{range}})
      assert.equal(denied.status,404)
      for (const h of ['x-video-bytes','accept-ranges','content-type','content-range']) assert(!denied.headers.has(h))
    }
  }
  console.log('PASS loopback MP4 HEAD, 0-1, revoked GET/HEAD and invalid ranges')
  granted = true
  browser = await chromium.launch({executablePath:process.env.CHROME_BIN, args:['--disable-dev-shm-usage','--disable-audio-output']})
  for (const [width,height,portrait] of [[390,844,true],[1366,768,false]]) {
    requests.length = 0
    slow = portrait
    const page = await browser.newPage({viewport:{width,height}, isMobile:portrait, hasTouch:portrait})
    page.setDefaultTimeout(12000)
    await page.goto(base+'/#'+(portrait?'portrait':'landscape'))
    await page.waitForTimeout(350)
    assert.equal(requests.length,0)
    const video = page.locator('video')
    const box = await video.boundingBox()
    const button = page.getByRole('button',{name:'播放'})
    if (portrait) await button.tap(); else await button.click()
    await page.waitForFunction(() => v.error || (v.currentTime > .15 && v.getVideoPlaybackQuality().totalVideoFrames > 0))
    const info = await video.evaluate(el => {
      el.pause()
      return [el.videoWidth, el.videoHeight, el.error?.code || 0]
    })
    assert.deepEqual(info,portrait?[1080,1920,0]:[1280,720,0])
    assert.deepEqual(await video.boundingBox(),box)
    assert(requests.some(r => r.status === 206 && r.range))
    const before = requests.length
    const buffered = await video.evaluate(el => el.buffered.length ? el.buffered.end(el.buffered.length-1) : 0)
    if (slow) assert(buffered < 6.8)
    await video.evaluate(el => {el.currentTime = 6.8})
    await page.waitForFunction(() => !v.seeking && v.paused && Math.abs(v.currentTime-6.8)<.1)
    if (slow) {
      const reads = requests.slice(before).filter(r => r.status === 206 && /^bytes=[1-9]/.test(r.range))
      console.log('buffered before seek',buffered,'new ranges',reads.slice(0,4))
      assert(reads.length > 0)
    }
    await video.evaluate(el => el.play())
    await page.waitForFunction(() => v.ended)
    // currentSrc may still name the last selected resource after load(). Inspect
    // the actual media state, buffered ranges and emptied event instead.
    const released = await video.evaluate(async el => {
      const emptied = new Promise(resolve => el.addEventListener('emptied', resolve, {once:true}))
      el.removeAttribute('src')
      el.load()
      await emptied
      return {lastURL:!!el.currentSrc, network:el.networkState,
        idle:[el.NETWORK_EMPTY, el.NETWORK_NO_SOURCE].includes(el.networkState),
        empty:el.readyState === el.HAVE_NOTHING && el.buffered.length === 0,
        stopped:el.paused && !el.hasAttribute('src') && el.currentTime === 0}
    })
    console.log('after load()',released)
    assert(released.empty && released.idle && released.stopped)
    console.log('PASS Chromium',browser.version(),width,info.slice(0,2),'no preload, decode, pause, seek, end, release; 206 count',requests.filter(r=>r.status===206).length)
    await page.close()
  }
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
