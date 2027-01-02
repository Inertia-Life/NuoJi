// Run against the local dev server with node tests/content.e2e.mjs [url].
// Use CHROME_PATH to point to a non-standard Chrome / Chromium install.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5193/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const sourceMode = page.getByTitle('切换到 Markdown 源码', { exact: true })
  const title = '贝叶斯更新 · 端到端测试'
  const front = String.raw`每次观测后更新后验分布。

$$x = \frac{a + b}{c}$$

| 符号 | 含义 |
| --- | --- |
| $P(A|B)$ | 更新后的条件概率 |`
  const back = '背面用于记录观测过程。'
  const prose = page.locator('.front .prose')
  const equation = prose.locator('.math-block .katex')
  const answers = page.locator('.prose [data-mask]')
  const previousTitle = page.locator('.title-row h1').first()

  // Derive real pointer coordinates from glyph bounds. This tests browser
  // selection, the floating action and article scrolling, including inside cells.
  async function selectText(locator, text) {
    await locator.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await locator.evaluate(async (el, value) => {
      await document.fonts.ready
      const node = el.firstChild
      const start = node.textContent.indexOf(value)
      if (start < 0) throw new Error('Missing text: ' + value)
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + value.length)
      return range.getBoundingClientRect().toJSON()
    }, text)
    await page.mouse.move(x + 2, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width - 2, y + height / 2, { steps: 10 })
    await page.mouse.up()
    assert.equal(await page.evaluate(() => getSelection().toString()), text)
    await button('添加遮盖').click()
    await locator.locator('[data-mask]').waitFor()
    assert.equal(await locator.locator('[data-mask]').textContent(), text)
  }

  async function state(expected, active = -1) {
    const actual = await answers.evaluateAll((items) => ({
      aria: items.map((item) => Number(item.getAttribute('aria-pressed') === 'true')).join(''),
      revealed: items.map((item) => Number(item.classList.contains('uncovered'))).join(''),
      painted: items
        .map((item) => Number(getComputedStyle(item).webkitTextFillColor !== 'rgba(0, 0, 0, 0)'))
        .join(''),
      focus: items.findIndex((item) => item.classList.contains('focused')),
    }))
    assert.deepEqual(actual, { aria: expected, revealed: expected, painted: expected, focus: active })
  }

  await page.goto(url)
  const nextTitle = await previousTitle.textContent()
  await page.locator('.add-card').click()
  await sourceMode.click()
  await page.getByPlaceholder('输入卡片标题').fill(title)
  await page.getByLabel('正面 Markdown').fill(front)
  await page.locator('.live-preview .prose td .math-inline').waitFor()
  await button('翻转').click()
  const editor = page.getByLabel('背面 Markdown')
  await editor.fill(back)
  await editor.evaluate((el) => el.setSelectionRange(4, 8))
  await button('遮盖').click()
  await page.locator('.live-preview .prose [data-mask]').waitFor()
  await button('翻转').click()
  await button('保存卡片').click()
  await prose.waitFor()
  assert.equal(await previousTitle.textContent(), title)
  assert.equal(await prose.locator('td').count(), 2)
  assert.equal(await prose.locator('td .math-inline').getAttribute('data-tex'), 'P(A|B)')
  await selectText(prose.locator('p').first(), '后验分布')
  await state('0')
  await answers.click()
  await state('1')
  await answers.click()
  await state('0')
  console.log('✓ Created a two-sided card, selected prose and toggled its answer')

  await equation.click()
  await button('遮盖公式').click()
  assert.equal(await equation.locator('.frac-line').count(), 1)
  assert.ok(await equation.getAttribute('data-mask'))
  await state('00')
  assert.equal(
    await equation.locator('.frac-line').evaluate((el) => getComputedStyle(el).visibility),
    'hidden',
  )
  await equation.click()
  await state('01')
  assert.equal(
    await equation.locator('.frac-line').evaluate((el) => getComputedStyle(el).visibility),
    'visible',
  )
  await equation.click({ button: 'right' })
  await button('移除遮盖').click()
  assert.equal(await equation.getAttribute('data-mask'), null)
  await state('0')
  await equation.click()
  await button('遮盖公式').click()
  await selectText(prose.locator('td').last(), '条件概率')
  await state('000')
  await selectText(prose.locator('td .mathnormal').filter({ hasText: /^A$/ }), 'A')
  await state('0000')
  await page.keyboard.press('Control+z')
  await state('000')
  console.log('✓ Covered and removed a fraction, selected part of a table cell and part of inline math')

  await button('全部显示').click()
  await state('111')
  await page.keyboard.press('f')
  await state('1')
  assert.equal(await answers.textContent(), back.slice(4, 8))
  await page.keyboard.press('b')
  await state('1111')
  await button('全部遮盖').click()
  await state('0000')
  await page.keyboard.press('b')
  await state('000')
  const ids = await answers.evaluateAll((items) => items.map((el) => el.dataset.mask))
  await button('编辑').click()
  await page.locator('.rich-input td .rich-mask').waitFor()
  assert.equal(await page.locator('.rich-input td .rich-mask').textContent(), '条件概率')
  await selectText(page.locator('.live-preview td .mathnormal').filter({ hasText: /^A$/ }), 'A')
  assert.equal(
    await page.evaluate(() => Array.from(CSS.highlights.get('nuoji-front'), (r) => r.toString()).join('')),
    'A',
  )
  await page
    .locator('.live-preview td [data-mask]')
    .first()
    .click({ modifiers: ['Shift'] })
  await sourceMode.click()
  await page.getByLabel('正面 Markdown').fill('### 新增标题\n\n' + front)
  await page.keyboard.press('Control+s')
  await page.locator('.live-preview').waitFor({ state: 'hidden' })
  await prose.locator('h3').waitFor()
  await page.reload()
  await prose.locator('h3').waitFor()
  assert.equal(await previousTitle.textContent(), title)
  assert.equal(await prose.locator('h3').textContent(), '新增标题')
  await state('000')
  assert.deepEqual(await answers.evaluateAll((items) => items.map((el) => el.dataset.mask)), ids)
  assert.equal(await answers.first().textContent(), '后验分布')
  assert.equal(await equation.getAttribute('data-mask'), ids[1])
  assert.equal(await answers.last().textContent(), '条件概率')
  console.log('✓ Both faces, bulk actions, edited text and stable masks survived reload')

  await button('全部显示').click()
  await button('背诵模式').click()
  await button('背诵全部').click()
  await state('000')
  for (const [key, visible, active] of [
    ['ArrowRight', '100', 0],
    ['ArrowRight', '110', 1],
    ['ArrowLeft', '100', 1],
    ['ArrowLeft', '000', 0],
    ['ArrowRight', '100', 0],
  ]) {
    await page.keyboard.press(key)
    await state(visible, active)
  }
  await page.keyboard.press('ArrowDown')
  await page.getByRole('heading', { name: nextTitle, exact: true }).first().waitFor()
  assert.equal(await page.locator('.answer.uncovered').count(), 0)
  await page.keyboard.press('ArrowUp')
  await prose.locator('h3').waitFor()
  await state('000')
  await page.keyboard.press('ArrowRight')
  await selectText(prose.locator('h3'), '新增')
  await state('0100', 0)
  await page.keyboard.press('ArrowRight')
  await state('1100', 0)
  await page.keyboard.press('Control+z')
  await state('100')
  await equation.click({ button: 'right' })
  await button('移除遮盖').click()
  await state('10')
  await equation.click()
  await button('遮盖公式').click()
  await state('100', 1)
  await selectText(prose.locator('td .mathnormal').filter({ hasText: /^A$/ }), 'A')
  await state('1000', 2)
  await page.keyboard.press('b')
  await state('10000')
  await page.locator('.back p').evaluate((el) => {
    const selection = window.getSelection()
    const range = document.createRange()
    range.setStart(el.firstChild, 0)
    range.setEnd(el.firstChild, 2)
    selection.removeAllRanges()
    selection.addRange(range)
  })
  await button('添加遮盖').click()
  await state('100000', 4)
  await page.keyboard.press('Tab')
  await state('111111')
  await page.keyboard.press('Tab')
  await state('000000')
  await page.keyboard.press('Escape')
  await button('背诵模式').waitFor()
  await page.reload()
  await prose.locator('h3').waitFor()
  await page.keyboard.press('b')
  await state('000000')
  assert.equal(await page.locator('.back .answer').first().textContent(), '背面')
  assert.deepEqual(errors, [])
  console.log('✓ Practice mode arrows, both faces, masking text, formulas and cells, undo, Tab and reload')
} finally {
  await browser.close()
}
