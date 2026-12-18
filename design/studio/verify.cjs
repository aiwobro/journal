// Validate only the generated, self-contained preview. No app or production login.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const out = path.resolve(process.argv[2])
const url = pathToFileURL(path.join(out, '山外手记-创作工作室.html')).href
async function verify() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--disable-dev-shm-usage'],
  })
  try {
    for (const width of [1440, 390, 360, 768, 1024]) {
      const phone = width < 981,
        page = await browser.newPage({
          viewport: { width, height: phone ? 844 : 960 },
          hasTouch: phone,
          isMobile: phone,
          locale: 'zh-CN',
          offline: true,
        })
      const errors = []
      page.setDefaultTimeout(4000)
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('console', (e) => {
        if (e.type() === 'error') errors.push(e.text().slice(0, 110))
      })
      page.on('request', (r) => {
        if (r.url() !== url) errors.push('unexpected request')
      })
      const click = (selector) => page.locator(selector).first().click()
      const act = async (a) =>
        click(((await page.locator('dialog[open]').count()) ? 'dialog ' : '') + `[data-do="${a}"]:visible`)
      async function check(name, screenshot) {
        await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode())))
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width,
          `overflow ${width} ${name}`,
        )
        assert.deepEqual(errors, [])
        await page.mouse.move(0, 0)
        if (screenshot)
          await page.screenshot({
            path: path.join(out, screenshot + '.jpg'),
            quality: 93,
            animations: 'disabled',
          })
      }
      await page.goto(url)
      await page.locator('.drafts').waitFor()
      await check('工作台', width === 1440 ? '02-电脑工作台' : width === 390 ? '05-手机工作台' : null)
      await act('edit:0')
      await check('编辑', width === 1440 ? '04-电脑写手记' : width === 390 ? '06-手机写手记' : null)
      if (phone) {
        await act('settings')
        await act('mobileFocus')
        assert(await page.locator('.cover').isHidden())
        await act('settings')
        await act('mobileFocus')
        await act('settings')
        await page.locator('dialog select[data-field=privacy]').selectOption('仅链接')
        await act('close')
      } else {
        await act('focus')
        assert(await page.locator('.editor aside').isHidden())
        await act('focus')
      }
      await act('pick')
      await act('cover:forest')
      await page.locator('#title').fill('示例 <b>编辑</b>')
      await page.locator('#body').fill('正文仅供体验，测试检索。')
      await act('insert')
      await act('append:boat')
      await act('preview')
      assert.equal(await page.locator('.reading h1').textContent(), '示例 <b>编辑</b>')
      assert.equal(await page.locator('.reading img').count(), 2)
      await act('close')
      await act('save')
      await act('search')
      await page.locator('input[type=search]').fill('检索')
      assert.equal(await page.locator('.post').count(), 1)
      await act('grid')
      await check('网格')
      await act('new')
      await page.locator('#body').fill('草稿')
      await act('back')
      await act('leave')
      await page.reload()
      await act('posts')
      await check('手记', width === 1440 ? '03-电脑手记管理' : null)
      await act('filter:草稿')
      assert.equal(await page.locator('.post').count(), 3)
      await page.locator('#privacy').selectOption('私密')
      assert.equal(await page.locator('.post').count(), 2)
      if (phone) await act('account')
      await act('theme')
      await check('深色')
      if (phone) await act('account')
      await act('theme')
      if (phone) await act('account')
      await act('login')
      await check('登录', width === 1440 ? '01-电脑登录' : null)
      await act('home')
      if (!phone) {
        await act('compact')
        await check('折叠导航')
        await act('compact')
      }
      if (phone) await act('account')
      await act('storage')
      await check('统计示意')
      await act('close')
      await page.close()
      console.log('PASS', width, 'px · offline, layout, workflow, theme, safety')
    }
  } finally {
    await browser.close()
  }
}
verify().catch((e) => {
  console.error(e.message.slice(0, 480))
  process.exitCode = 1
})
