import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 950 } })
  page.setDefaultTimeout(4800)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(process.argv[2] || 'http://127.0.0.1:5232/')
  await page.locator('.paper').waitFor()
  const key = 'nuoji.library.v1'
  const library = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
  const [first] = await library()
  const other = {
    id: 'second',
    name: '第二个项目',
    categories: [
      { id: 'root', name: '计算', color: '#427e68', parent: null },
      { id: 'child', name: '例题', color: '#347e68', parent: 'root' },
    ],
    cards: [],
  }
  await page.evaluate(
    ([key, items]) => localStorage.setItem(key, JSON.stringify(items)),
    [key, [first, other]],
  )
  await page.reload()
  await page.locator('.paper').waitFor()
  await page.getByTitle('多选卡片').click()
  await page.locator('.listing').first().click()
  await page.locator('.listing').nth(1).click()
  await page.locator('.batch .transfer-trigger').click()
  const dialog = page.locator('.transfer-dialog')
  const click = (name) => dialog.getByRole('button', { name, exact: true }).click()
  await dialog.getByLabel('目标项目').selectOption(other.id)
  await dialog.getByLabel('目标分类').selectOption({ label: '计算 / 例题' })
  await click('确认复制')
  await dialog.waitFor({ state: 'detached' })
  const [preserved, copied] = await library()
  assert.deepEqual(preserved, first)
  assert.equal(copied.cards.length, 2)
  assert.ok(copied.cards.every((c) => c.category === 'child'))
  assert.notEqual(copied.cards[0].id, first.cards[0].id)
  await page.getByRole('button', { name: '宫格', exact: true }).click()
  await page.setViewportSize({ width: 320, height: 680 })
  await page.locator('.grid-check').first().click()
  await page.locator('.grid-check').nth(1).click()
  assert.ok(await page.locator('.grid-selection').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.locator('.grid-selection .transfer-trigger').click()
  await click('移动')
  await dialog.getByLabel('目标项目').selectOption(first.id)
  assert.equal(await dialog.getByLabel('目标分类').inputValue(), '')
  await click('确认移动')
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  await page.locator('.grid-card').first().waitFor()
  const [moved, empty] = await library()
  assert.equal(empty.cards.length, 0)
  assert.deepEqual(
    moved.cards.slice(-2),
    copied.cards.map((c) => ({ ...c, category: null })),
  )
  assert.deepEqual(errors, [])
  console.log('✓ Sidebar batch copy to nested category, mobile grid move to another project and reload')
} finally {
  await browser.close()
}
