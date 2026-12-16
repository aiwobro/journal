// Optional probe for nav-video.mjs only. Use its newly initialized, isolated DB.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'

export async function seedCovers(db, dir) {
  assert.match(dir, /^\.runs\/nav-v65-[A-Za-z0-9]+$/)
  assert.equal(db.prepare('SELECT count(*) AS n FROM posts').get().n, 0)
  await mkdir(`${dir}/media`, { recursive: true, mode: 0o700 })
  const media = db.prepare(`INSERT INTO media(owner_id,alt,filename,mime_type,filesize,width,height)
    VALUES(1,?,?,'image/webp',?,?,?)`)
  const post = db.prepare(`INSERT INTO posts(title,category,cover_id,owner_id,_status,visibility)
    VALUES(?,'life',?,1,'published','public')`)
  for (const name of ['lake','italy','forest','coast','peak','road','tent','sun','boat']) {
    const file = `${name}.webp`
    const info = await sharp(`../samples/${name}.jpg`).rotate()
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 }).toFile(`${dir}/media/${file}`)
    const { lastInsertRowid } = media.run(name, file, info.size, info.width, info.height)
    post.run(`摄影样例 · ${name}`, lastInsertRowid)
  }
}

// Fresh context, warm local server. No artificial RSC delay on the first load.
export async function measureHome(browser, base, viewport) {
  const page = await browser.newPage({ ...viewport, reducedMotion: 'reduce' })
  try {
    page.setDefaultTimeout(12000)
    await page.route('**/*', route => new URL(route.request().url()).origin === base
      ? route.continue() : route.abort())
    await page.addInitScript(() => {
      const stats = window.homeStats = { lcpMs: 0, cls: 0 }
      let start = 0, last = 0, score = 0
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) stats.lcpMs = Math.round(e.startTime)
      }).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (e.hadRecentInput) continue
          if (!score || e.startTime - last >= 1000 || e.startTime - start >= 5000) {
            start = e.startTime
            score = 0
          }
          last = e.startTime
          score += e.value
          stats.cls = Math.max(stats.cls, score)
        }
      }).observe({ type: 'layout-shift', buffered: true })
    })
    assert.equal((await page.goto(base)).status(), 200)
    await page.waitForFunction(() => document.documentElement.dataset.readerReady === 'true' &&
      document.querySelector('.cover img.scene')?.naturalWidth > 0 && window.homeStats.lcpMs > 0)
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    await page.waitForLoadState('networkidle')
    assert.equal(await page.locator('.entry img').count(), 9)
    const result = await page.evaluate(() => {
      const [nav] = performance.getEntriesByType('navigation')
      const entries = [nav, ...performance.getEntriesByType('resource')]
      const bytes = rows => rows.reduce((n, e) => n + e.transferSize, 0)
      const covers = entries.filter(e => /^\/p\/\d+\/cover$/.test(new URL(e.name).pathname))
      const thumbs = covers.filter(e => new URL(e.name).searchParams.get('thumb') === '1')
      return {
        fullCovers: covers.length - thumbs.length, thumbs: thumbs.length,
        fullPaths: covers.filter(e => !thumbs.includes(e)).map(e => new URL(e.name).pathname),
        width: innerWidth, ttfbMs: Math.round(nav.responseStart),
        fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0].startTime),
        lcpMs: window.homeStats.lcpMs, cls: +window.homeStats.cls.toFixed(4),
        entries: entries.length, transferBytes: bytes(entries), coverBytes: bytes(covers),
        jsBytes: bytes(entries.filter(e => new URL(e.name).pathname.endsWith('.js'))),
      }
    })
    console.log('PERF home', JSON.stringify(result))
    assert(result.coverBytes > 0 && result.jsBytes > 0)
    assert.equal(result.fullCovers, 1, 'only the lead photo needs a full image on initial load')
    assert(result.thumbs > 0)
    assert(result.coverBytes < 1_800_000, '9-cover local fixture: avoid regression to full-size cards')
  } finally { await page.close() }
}
