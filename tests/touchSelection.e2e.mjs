import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 790 },
    hasTouch: true,
    isMobile: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const client = await page.context().newCDPSession(page)
  const tap = (name) => page.getByRole('button', { name, exact: true }).tap()
  const tool = page.locator('.selection-tool')
  const paragraph = page.locator('.front .prose p').first()
  const text = () => page.evaluate(() => getSelection().toString())
  await page.goto(process.argv[2] || new URL('../糯记卡片.html', import.meta.url).href)
  await tap('快捷键与帮助')
  await page.getByLabel('隐藏浏览器划词工具').check()
  await page.keyboard.press('Escape')
  await page.reload()
  await page.locator('.quiet-selection .prose').waitFor()
  const point = await paragraph.evaluate((el) => {
    const range = document.createRange()
    range.setStart(el.firstChild, 2)
    range.setEnd(el.firstChild, 3)
    const r = range.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await page.waitForTimeout(750)
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(300)
  assert.ok((await text()).length > 0, 'long-press should leave the native selection intact')
  await tool.waitFor()
  // Model successive changes from dragging native handles, including a scroll.
  async function adjust(end) {
    await paragraph.evaluate(
      (el, n) => getSelection().setBaseAndExtent(el.firstChild, 0, el.firstChild, n),
      end,
    )
    await page.waitForTimeout(220)
    await tool.waitFor()
    assert.equal(await text(), '贝叶斯定理'.slice(0, end))
  }
  await adjust(3)
  await adjust(5)
  await page.locator('.workspace').evaluate((el) => el.scrollBy(0, 35))
  await page.waitForTimeout(250)
  assert.equal(await text(), '贝叶斯定理')
  await tap('添加遮盖')
  assert.equal(await paragraph.locator('.answer').first().textContent(), '贝叶斯定理')
  assert.equal(await text(), '')
  await page.keyboard.press('Control+z')
  await tap('背诵模式')
  await tap('背诵全部')
  await adjust(5)
  const box = await tool.boundingBox()
  const bar = await page.locator('.pagination').boundingBox()
  assert.ok(box.y + box.height <= bar.y)
  await tap('添加遮盖')
  assert.equal(await paragraph.locator('.answer').first().textContent(), '贝叶斯定理')
  assert.deepEqual(errors, [])
  console.log('✓ Touch selection survives long press, adjustment and scrolling with quiet mode enabled')
} finally {
  await browser.close()
}
