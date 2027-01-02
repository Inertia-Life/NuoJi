// Run node tests/drag.e2e.mjs [url] against a fresh deck in an isolated browser.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5193/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  await page.goto(url)
  const title = (name) => page.getByTitle(name, { exact: true })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const key = (k) => page.keyboard.press(k)
  const cards = () => page.locator('.card-list .listing .truncate').allTextContents()
  const revealed = () => page.locator('.prose .answer.uncovered').count()
  const folders = (parent) =>
    (parent ? title(parent).locator('../..') : page.locator('.categories'))
      .locator(':scope > .tree-item > .folder-row .folder-name')
      .allTextContents()

  async function expand(name) {
    const arrow = title(name).locator('..').locator('.tree-arrow')
    if ((await arrow.getAttribute('aria-expanded')) !== 'true') await arrow.click()
  }

  // Use the row body, clear of both expansion controls and hover actions.
  async function point(row, fraction) {
    return row.evaluate((el, yRatio) => {
      const rect = el.getBoundingClientRect()
      const x = rect.left + Math.min(64, rect.width * 0.4)
      const y = rect.top + rect.height * yRatio
      if (!el.contains(document.elementFromPoint(x, y))) throw new Error('Hidden row: ' + el.title)
      return { x, y }
    }, fraction)
  }

  async function drag(from, to, fraction = 0.5) {
    const source = title(from)
    const target = title(to)
    await source.scrollIntoViewIfNeeded()
    await target.scrollIntoViewIfNeeded()
    const start = await point(source, 0.5)
    const end = await point(target, fraction)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(start.x + 10, start.y, { steps: 3 })
    await page.mouse.move(end.x, end.y, { steps: 14 })
    await page.mouse.up()
    await page.evaluate(() => new Promise(requestAnimationFrame))
  }

  await title('贝叶斯定理').waitFor()
  assert.equal(await revealed(), 0)
  await key('Tab')
  assert.equal(await revealed(), 4)
  await key('f')
  assert.equal(await revealed(), 3, 'Tab also reveals the hidden side')
  await key('Tab')
  assert.equal(await revealed(), 0)
  await key('f')
  assert.equal(await revealed(), 0, 'Tab re-covers both sides')
  await click('背诵模式')
  await click('背诵全部')
  await key('Tab')
  assert.equal(await revealed(), 4)
  await key('b')
  assert.equal(await revealed(), 7)
  await key('Tab')
  assert.equal(await revealed(), 0)
  await key('b')
  await key('Escape')
  await title('搜索卡片 (/)').click()
  const search = page.getByPlaceholder('搜索标题和内容')
  await search.focus()
  await key('Tab')
  assert.equal(await search.evaluate((el) => el.matches(':focus')), false)
  assert.equal(await revealed(), 0)
  await key('Escape')
  await click('编辑')
  await title('切换到 Markdown 源码').click()
  const text = page.getByLabel('正面 Markdown')
  const source = await text.inputValue()
  await text.focus()
  await key('Tab')
  assert.equal(await text.evaluate((el) => el.matches(':focus')), false)
  assert.equal(await text.inputValue(), source)
  await click('取消')
  assert.equal(await revealed(), 0)
  console.log('✓ Tab toggles both faces in reading and practice, leaving input navigation intact')

  const original = await cards()
  assert.equal(original.length, 8)
  const [a, b, c, d, ...rest] = original
  await drag(a, c, 0.9)
  assert.deepEqual(await cards(), [b, c, a, d, ...rest], 'Move a card below another')
  await drag(c, b, 0.1)
  assert.deepEqual(await cards(), [c, b, a, d, ...rest], 'Move a card above another')

  async function selectPair() {
    if (await title('退出多选').count()) await title('退出多选').click()
    await title('多选卡片').click()
    // Select out of order and drag from the second member of a disjoint pair.
    await title(d).click()
    await title(b).click()
    assert.equal(await page.locator('.listing.active').count(), 2)
  }
  await selectPair()
  await drag(d, c, 0.1)
  const expected = [b, d, c, a, ...rest]
  assert.deepEqual(await cards(), expected, 'Selected cards move together in their original order')
  await selectPair()
  await drag(b, '聚类分析')
  if (await title('退出多选').count()) await title('退出多选').click()
  await title('聚类分析').click()
  assert.deepEqual(await cards(), [b, d, original.at(-1)], 'Both dragged cards joined the target folder')
  await page.locator('.bucket.all').click()
  assert.deepEqual(await cards(), expected)
  console.log('✓ Single card and non-adjacent selection reorder, bulk category assignment')

  const parent = '贝叶斯决策'
  const child = '生成式模型'
  const moved = '非线性分类'
  await expand(parent)
  assert.deepEqual(await folders(parent), [child])
  await drag(moved, parent)
  assert.deepEqual(await folders(parent), [child, moved], 'Center drop appends as the last child')
  await drag(parent, moved)
  await drag(parent, child, 0.1)
  assert.deepEqual(await folders(), [parent, '线性模型', '聚类分析'], 'A parent cannot enter its own subtree')
  assert.deepEqual(await folders(parent), [child, moved])
  await drag(moved, child, 0.1)
  assert.deepEqual(await folders(parent), [moved, child], 'Top edge inserts before a sibling')
  await drag(child, '线性模型', 0.9)
  assert.deepEqual(
    await folders(),
    [parent, '线性模型', child, '聚类分析'],
    'Bottom edge inserts after a sibling',
  )
  await drag('聚类分析', '线性模型', 0.1)
  const roots = [parent, '聚类分析', '线性模型', child]
  assert.deepEqual(await folders(), roots)
  assert.deepEqual(await folders(parent), [moved])
  console.log('✓ Nested folder reordering, promotion to root and cycle prevention')

  await page.reload()
  await title(a).waitFor()
  assert.deepEqual(await cards(), expected)
  assert.deepEqual(await folders(), roots)
  await expand(parent)
  assert.deepEqual(await folders(parent), [moved])
  await title('聚类分析').click()
  assert.deepEqual(await cards(), [b, d, original.at(-1)])
  assert.deepEqual(errors, [])
  console.log('✓ Card order, membership and category hierarchy survive reload')
} finally {
  await browser.close()
}
