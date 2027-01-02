import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const path = new URL(process.argv[2] || '../糯记卡片.html', import.meta.url)
const html = await readFile(path)
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const site = 'https://inertia-life.github.io/NuoJi/'
const api = 'https://countapi.mileshilliard.com/api/v1/'
const totals = { visits: 0, browsers: 0, study: 0 }
const requests = []
const errors = []
let fail = false
try {
  const page = await browser.newPage({ serviceWorkers: 'block' })
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  // Exercise the locally packaged site at its production origin. Nothing goes out.
  await page.route('**/*', async (route) => {
    const req = route.request()
    const url = req.url()
    if (url.startsWith(site)) return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' })
    if (url.startsWith('file:')) return route.continue()
    if (!url.startsWith(api)) return route.abort()
    const match = /^(hit|get)\/nuoji_30c7de8_(visits|browsers|study)$/.exec(url.slice(api.length))
    if (!match) {
      errors.push(url)
      return route.abort()
    }
    const [, action, metric] = match
    requests.push(req)
    if (action === 'hit') totals[metric]++
    return route.fulfill({
      status: fail && metric === 'study' ? 503 : totals[metric] ? 200 : 404,
      json: { value: totals[metric] },
      headers: { 'Access-Control-Allow-Origin': '*' },
    })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.locator('.usage-dialog')
  const panel = page.locator('.usage-consent')
  const start = async () => {
    await button('背诵模式').click()
    await button('背诵全部').click()
    await page.locator('.practice').waitFor()
  }
  async function navigate(url) {
    await page.goto(url)
    await page.locator('.paper').waitFor()
  }
  const values = async () => {
    await dialog.locator('dl[aria-busy=false]').waitFor()
    return dialog.locator('dd').allTextContents()
  }
  await navigate(path.href)
  assert.equal(await panel.count(), 0)
  await navigate(site)
  await panel.waitFor()
  await page.keyboard.press('Escape')
  assert.ok(await panel.isVisible())
  assert.ok(await panel.evaluate((d) => d.matches(':modal')))
  assert.equal(requests.length, 0)
  await navigate(site + '?stats=1')
  assert.deepEqual(await values(), ['0', '0', '0'])
  await dialog.getByRole('switch').check()
  assert.deepEqual(totals, { visits: 0, browsers: 0, study: 0 })
  await page.evaluate(() => localStorage.removeItem('nuoji.usage.consent'))
  await navigate(site)
  const first = page.waitForResponse((r) => r.url().endsWith('_browsers'))
  await button('同意并继续').click()
  await first
  const studying = page.waitForResponse((r) => r.url().endsWith('_study'))
  await start()
  await studying
  await navigate(site)
  await start()
  await navigate(site + '?stats=1')
  assert.deepEqual(await values(), ['2', '1', '1'])
  fail = true
  await button('刷新').click()
  await dialog.getByText('部分统计暂不可用').waitFor()
  assert.deepEqual(await values(), ['2', '1', '—'])
  fail = false
  await dialog.getByRole('switch').uncheck()
  await navigate(site)
  await panel.waitFor()
  assert.deepEqual(totals, { visits: 2, browsers: 1, study: 1 })
  const count = requests.length
  await page.addInitScript(() => {
    localStorage.setItem('nuoji.usage.consent', 'yes')
    if (location.search.includes('dnt')) Object.defineProperty(navigator, 'doNotTrack', { value: '1' })
    if (location.search.includes('gpc'))
      Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
  })
  for (const blocked of ['?dnt', '?gpc']) {
    await navigate(site + blocked)
    assert.equal(await panel.count(), 0)
    await start()
  }
  assert.equal(requests.length, count)
  for (const r of requests) {
    const headers = await r.allHeaders()
    assert.equal(r.method(), 'GET')
    assert.equal(headers.referer, undefined)
    assert.equal(headers.cookie, undefined)
    assert.equal(headers.authorization, undefined)
    assert.equal(r.postData(), null)
  }
  assert.deepEqual(errors, [])
  console.log(
    '✓ Explicit consent gate, public counters, browser deduplication, read-only viewer, offline mode, DNT and GPC',
  )
} finally {
  await browser.close()
}
