import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { audio } from './music.mjs'

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')

// Use real protected media, including an automatically generated poster.
export async function clips(base, folder, phone) {
  const headers = {
    authorization: 'JWT ' + phone.token,
    origin: base,
    'content-type': 'application/octet-stream',
    'x-writer': String(phone.user.id),
  }
  const song = await fetch(base + '/studio-audio', {
    method: 'POST',
    headers: { ...headers, 'x-audio-format': 'mp3' },
    body: audio(folder, 'mp3'),
  })
  assert.equal(song.status, 201)
  const movie = path.join(folder, 'short.mp4')
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-filter_threads',
    '1',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=12:duration=2',
    '-threads',
    '1',
    '-c:v',
    'libx264',
    '-n',
    movie,
  ])
  const bytes = readFileSync(movie)
  const digest = (data) => createHash('sha256').update(data).digest('hex')
  const hash = digest(bytes),
    key = digest(bytes.length + ':' + hash)
  for (const [action, body] of [
    ['start', hash],
    ['chunk&index=0', bytes],
    ['finish', ''],
  ]) {
    const res = await fetch(base + '/studio-video?action=' + action, {
      method: 'POST',
      body,
      headers: { ...headers, 'x-video-key': key, 'x-video-size': String(bytes.length) },
    })
    assert.equal(res.status, action === 'finish' ? 201 : 200, action)
  }
  return { song: (await song.json()).key, key }
}

export async function studioContentTest({
  base,
  folder,
  request,
  phone,
  bob,
  admin,
  image,
  boat,
  forest,
  unpublished,
  content,
}) {
  const make = async (slug, data, draft = false, user = phone) =>
    (
      await request(
        '/api/' + slug + '?depth=0&draft=' + draft,
        user.token,
        'POST',
        {
          visibility: 'private',
          _status: draft ? 'draft' : 'published',
          ...data,
        },
        201,
      )
    ).doc
  const post = (title, cover, category = 'life', visibility = 'private', draft = false, user = phone) =>
    make(
      'posts',
      {
        title,
        cover: cover?.id,
        category,
        visibility,
        commentsEnabled: true,
        body: content('只允许出现在编辑器的测试正文'),
      },
      draft,
      user,
    )
  const other = await post('另一作者的独立手记', null, 'tech', 'public', false, bob)
  for (let i = 0; i < 8; i++) await post('旧日散步 · ' + (i + 1))
  const original = await post('在湖边住了三天', image, 'travel', 'public')
  await post('把雨声录进夏天', null, 'life', 'private', true)
  await post('海岸线以南', unpublished, 'travel', 'link')
  const live = await post('林间，光落下来的地方', forest, 'life', 'public')
  await post('一间木屋的清晨', image, 'life', 'private', true)
  const revised = await request('/api/posts/' + original.id + '?draft=true&autosave=true', phone.token, 'PATCH', {
    updatedAt: original.updatedAt,
    _status: 'draft',
    title: '划向群山之间',
    cover: boat.id,
    visibility: 'private',
  })
  for (const [p, message] of [
    [live, '也想沿着这条小路，慢慢走到山顶。'],
    [other, '不属于本作者的评论'],
  ]) {
    await request(
      '/p/' + p.id + '/comments',
      null,
      'POST',
      { identity: 'visitor', nickname: '远山', message, version: p.updatedAt },
      201,
      { origin: base },
    )
  }
  await request('/guestbook/letters', null, 'POST', { nickname: '鹿鸣', message: '寄给山外的一封信。' }, 201, {
    origin: base,
  })
  for (const [title, cover] of [
    ['山林漫步', forest],
    ['海边的留白', unpublished],
    ['湖上行舟', boat],
  ]) {
    await make(
      'albums',
      {
        title,
        photos: [
          { id: image.id, caption: '非封面照片的图注' },
          { id: cover.id, cover: true },
        ],
      },
      cover === forest,
    )
  }
  const { song, key } = await clips(base, folder, phone)
  await make('music', { title: '山风与暮色', artist: '林舟', cover: forest.id, sourceKey: song })
  await make('videos', { title: '落日短片', sourceKey: key })
  const place = await make('places', { title: '北岸码头', position: { mode: 'text' } })
  await make('trips', { title: '环湖骑行', stops: [{ place: place.id, arrival: '2012-02-28' }] })
  await make(
    'moments',
    {
      title: '折纸船的清晨',
      summary: '我们把纸船放进水里。',
      dates: { start: '2012-02-29T16:37', display: 4 },
      photos: [{ id: boat.id }],
    },
    true,
  )
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--disable-dev-shm-usage'] })
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 940 }, locale: 'zh-CN' })
    const as = (user) =>
      ctx.addCookies([{ name: 'shanwai-token', value: user.token, url: base, httpOnly: true, sameSite: 'Strict' }])
    await as(phone)
    const page = await ctx.newPage()
    page.setDefaultTimeout(10000)
    const errors = [],
      unexpected = []
    page.on('pageerror', (err) => errors.push(err.name))
    page.on('request', (r) => {
      const url = new URL(r.url())
      if (
        /^\/studio-(audio|storage)/.test(url.pathname) ||
        (url.pathname === '/studio-video' && !url.searchParams.has('poster')) ||
        (url.pathname.startsWith('/api/media/file/') && url.searchParams.get('studio') !== 'thumb') ||
        (url.pathname.startsWith('/api/') &&
          r.method() !== 'GET' &&
          !url.pathname.startsWith('/api/payload-preferences'))
      )
        unexpected.push(url.pathname.split('/')[1])
    })
    const catalog = page.locator('.sw-catalog'),
      rows = catalog.locator('.sw-entry')
    const ready = async () => {
      await catalog.locator('[aria-busy=false]').waitFor()
    }
    const go = async (slug) => {
      const res = await page.goto(base + '/admin/collections/' + slug)
      assert.equal(res.status(), 200, slug)
      await ready()
      const html = await res.text()
      for (const privateField of [
        '只允许出现在编辑器的测试正文',
        '非封面照片的图注',
        '2012-02-29T16:37',
        song,
        'originals/',
        'SecretSoundTag',
      ])
        assert(!html.includes(privateField), 'unexpected field ' + slug)
    }
    async function layout(name) {
      await page.locator('.sw-nav.nav--nav-hydrated').waitFor({ state: 'attached' })
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        await Promise.allSettled(
          document
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished),
        )
      })
      assert(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth + 1 &&
            [...document.querySelectorAll('.sw-catalog :is(button,select,input,a)')].every(
              (el) => el.getBoundingClientRect().right <= innerWidth + 1,
            ),
        ),
        'overflow ' + name,
      )
      if (name) {
        await page.mouse.move(0, 0)
        await page.screenshot({ path: path.join(folder, name + '.jpg'), quality: 92, animations: 'disabled' })
      }
    }
    const click = async (name) => {
      await catalog.getByRole('button', { name, exact: true }).click()
      await ready()
    }
    const filter = async (name, value) => {
      await catalog.getByLabel(name, { exact: true }).selectOption(value)
      await ready()
    }
    const text = () => catalog.innerText()
    await go('posts')
    await page.locator('.sw-nav.nav--nav-hydrated').waitFor({ state: 'attached' })
    if (!(await page.locator('.sw-nav.nav--nav-open').count()))
      await page.locator('.template-default__nav-toggler').click()
    await page.locator('.sw-nav.nav--nav-open').waitFor()
    assert.equal(await rows.count(), 12)
    assert.match(await text(), /共 13 项/)
    assert.doesNotMatch(await text(), /另一作者|在湖边住了三天/)
    const first = rows.first()
    assert.match(await first.innerText(), /已发布 · 另有草稿/)
    assert.match(await first.innerText(), /发布：公开 · 草稿：私密/)
    assert((await first.locator('img').getAttribute('src')).includes(boat.filename + '?studio=thumb'))
    assert.equal(await rows.filter({ hasText: '把雨声录进夏天' }).locator('img').count(), 0)
    await page.waitForFunction(() => document.querySelector('.sw-entry img')?.naturalWidth > 0)
    await layout('01-手记管理')
    await click('下一页')
    assert.equal(await rows.count(), 1)
    await page.goBack()
    await page.waitForFunction(() => document.querySelectorAll('.sw-entry').length === 12)
    await click('已发布')
    assert.match(await text(), /在湖边住了三天/)
    assert.doesNotMatch(await text(), /划向群山之间/)
    assert.match(await rows.filter({ hasText: '在湖边住了三天' }).innerText(), /另有草稿/)
    await filter('栏目', 'travel')
    await filter('阅读权限', 'link')
    assert.equal(await rows.count(), 1)
    assert.match(await text(), /海岸线以南/)
    await click('清除筛选')
    await filter('时间排序', 'asc')
    assert.match(await first.innerText(), /旧日散步 · 1/)
    const input = catalog.getByRole('searchbox')
    await input.fill('划向')
    await input.press('Enter')
    await ready()
    assert.equal(await rows.count(), 1)
    await click('卡片')
    await catalog.locator('.sw-grid').waitFor()
    assert.match(await text(), /划向群山之间/)
    await input.fill('不存在的标题')
    await input.press('Enter')
    await ready()
    assert.match(await text(), /没有匹配/)
    await click('清除筛选')
    console.log('PASS server search, filters, sorting, paging, history, latest/live editions, thumbnails')
    await go('albums')
    assert.equal(await rows.count(), 3)
    assert.match(await text(), /2 张照片/)
    assert((await first.locator('img').getAttribute('src')).includes(boat.filename))
    await page.waitForFunction(() => [...document.querySelectorAll('.sw-entry img')].every((i) => i.naturalWidth))
    await layout('02-摄影相册')
    await click('列表')
    await catalog.locator('.sw-lines').waitFor()
    await go('music')
    assert.match(await text(), /林舟 · 1:15/)
    await go('videos')
    assert.match(await text(), /已处理/)
    await page.waitForFunction(() => document.querySelector('.sw-entry img[src*="poster=1"]')?.naturalWidth > 0)
    await go('places')
    assert.match(await text(), /仅地点文字/)
    await go('trips')
    assert.match(await text(), /1 站 · 2012-02-28/)
    await go('moments')
    assert.match(await text(), /2012年/)
    assert.doesNotMatch(await text(), /29日|16:37/)
    await go('comments')
    assert.match(await text(), /待审核 1/)
    assert.doesNotMatch(await text(), /不属于本作者/)
    await click('待审核 1')
    assert.match(await text(), /林间，光落下来的地方/)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await ready()
    await layout('03-手机评论审核')
    await go('media')
    assert.equal(await rows.count(), 4)
    assert.doesNotMatch(await text(), /存储空间/)
    await page.waitForFunction(() => [...document.querySelectorAll('.sw-entry img')].every((i) => i.naturalWidth))
    await layout('04-手机图片库')
    await page.setViewportSize({ width: 320, height: 780 })
    await layout()
    await page.setViewportSize({ width: 390, height: 844 })
    await go('posts')
    await layout('05-手机手记')
    for (const width of [320, 360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 920 })
      await layout()
    }
    await page.locator('.sw-actions button[aria-label="切换深色外观"]').click()
    await page.locator('html[data-theme=dark]').waitFor()
    await click('卡片')
    await layout('06-深色卡片')
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    console.log('PASS 7 collections, media & moderation, widths 320–1440, dark mode, no scans, streams or writes')
    await page.goto(base + '/admin/collections/letters')
    assert(!(await page.content()).includes('寄给山外的一封信'))
    await page.goto(base + '/admin')
    await page.locator('.sw-heading a').first().click()
    await ready()
    assert.equal(await rows.count(), 3)
    assert.match(await text(), /续写/)
    await first.click()
    await page.locator('input[name=title]').waitFor()
    assert.equal(await page.inputValue('input[name=title]'), '划向群山之间')
    assert.equal(
      (await request('/api/posts/' + original.id + '?draft=true&depth=0', phone.token)).updatedAt,
      revised.doc.updatedAt,
    )
    await go('posts')
    await catalog.locator('.sw-add').click()
    await page.locator('input[name=title]').waitFor()
    assert.equal(await page.inputValue('input[name=title]'), '')
    assert.equal((await request('/api/posts?draft=true&limit=1', phone.token)).totalDocs, 13)
    await page.goto(base + '/admin/collections/posts?native=1')
    await page.locator('.collection-list--posts').waitFor()
    await as(admin)
    await go('letters')
    assert.match(await text(), /寄给山外的一封信/)
    await go('comments')
    assert.match(await text(), /待审核 2/)
    await page.goto(base + '/admin/collections/users')
    await page.locator('.collection-list--users').waitFor()
    await go('media')
    assert.match(await text(), /存储空间/)
    await go('posts?search=另一作者')
    assert.match(await text(), /另一作者的独立手记/)
    await page.goto(base + '/admin')
    await page.locator('.sw-heading a').last().click()
    await ready()
    assert.equal(await rows.count(), 0)
    console.log('PASS dashboard scoped links, edit/create, author isolation and administrator review')
  } finally {
    await browser.close()
  }
}
