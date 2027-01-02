import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5193/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 960 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4500)
  await page.goto(url)
  const title = (name) => page.getByTitle(name, { exact: true })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const key = (k) => page.keyboard.press(k)
  const divider = page.getByRole('separator', { name: '调节正反面宽度' })
  const count = (selector) => page.locator(selector).count()
  await title('收起侧边栏').click()
  assert.ok(await page.locator('aside').isHidden())
  await title('展开侧边栏').click()
  await title('收起分类').click()
  assert.ok(await page.locator('.categories').isHidden())
  await title('展开分类').click()
  await key('/')
  await page.getByPlaceholder('搜索标题和内容').fill('逻辑回归')
  assert.equal(await count('.listing'), 1)
  await key('Escape')
  assert.equal(await count('.listing'), 8)
  await page.locator('.listing').first().click()
  await click('双面并排')
  const box = await divider.boundingBox()
  const midX = box.x + box.width / 2
  const midY = box.y + box.height / 2
  await page.mouse.move(midX, midY)
  await page.mouse.down()
  await page.mouse.move(midX + 110, midY, { steps: 8 })
  await page.mouse.up()
  const ratio = Number(await divider.getAttribute('aria-valuenow'))
  assert.ok(ratio > 57 && ratio < 64, 'dragging resized the faces')
  await click('收起背面')
  assert.equal(await count('.back'), 0)
  await page.reload()
  await click('双面并排')
  assert.equal(Number(await divider.getAttribute('aria-valuenow')), ratio)
  await divider.dblclick()
  assert.equal(await divider.getAttribute('aria-valuenow'), '50')
  await click('背诵模式')
  await click('背诵全部')
  for (let i = 0; i < 5; i++) await key('ArrowRight')
  assert.equal(await count('.front .uncovered'), 4)
  assert.equal(await count('.back .uncovered'), 1)
  await key('ArrowLeft')
  assert.equal(await count('.back .uncovered'), 0)
  await key('ArrowDown')
  assert.equal(await count('.uncovered'), 0)
  await key('ArrowUp')
  await key('Escape')
  await click('收起背面')
  await click('编辑')
  const preview = page.locator('.live-preview .prose')
  await title('切换到 Markdown 源码').waitFor()
  await preview.waitFor()
  assert.equal(await preview.locator('.answer').count(), 4)
  await preview.locator('.math-block .katex').click()
  await click('遮盖公式')
  await preview.locator('.math-block [data-mask]').waitFor()
  assert.equal(await preview.locator('.answer').count(), 5)
  await title('关闭实时预览').click()
  await preview.waitFor({ state: 'hidden' })
  await title('打开实时预览').click()
  await preview.waitFor()
  assert.equal(await preview.locator('.answer').count(), 5)
  await click('取消')
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await count('.front .answer'), 4)
  console.log('✓ Sidebar and search, resize / reset / reload, split-mode recall, preview and cancel')

  for (const width of [320, 390, 768, 920, 1366, 1920]) {
    await page.setViewportSize({ width, height: 810 })
    for (const label of ['双面并排', '收起背面']) {
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('.appbar,.toolbar,.workspace,.pages,.face,.pagination')]
          .filter((el) => el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.className, el.scrollWidth - el.clientWidth]),
      )
      assert.deepEqual(
        overflow,
        [],
        'Unexpected horizontal overflow at ' + width + ' ' + JSON.stringify(overflow),
      )
      await click(label)
    }
  }
  assert.deepEqual(errors, [])
  console.log('✓ No horizontal page overflow at six viewport widths')
} finally {
  await browser.close()
}
