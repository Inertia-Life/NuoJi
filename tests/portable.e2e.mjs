import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5232/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({
    viewport: { width: 393, height: 700 },
    isMobile: true,
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(6000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1')))
  const nav = page.locator('.pagination')
  const handle = nav.locator('.practice-handle')
  const next = button('显示下一处')
  const client = await page.context().newCDPSession(page)
  async function swipe(locator, dy) {
    const box = await locator.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    const touch = (type, offset) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + offset }],
      })
    await touch('touchStart', 0)
    for (let i = 1; i <= 6; i++) await touch('touchMove', (dy * i) / 6)
    await touch('touchEnd', 0)
    // Chrome suppresses immediate taps at the end of a fast swipe.
    await page.waitForTimeout(450)
  }
  await page.goto(url)
  await button('背诵模式').tap()
  await button('背诵全部').tap()
  await handle.waitFor()
  const original = await nav.boundingBox()
  assert.equal(original.y + original.height, 688)
  assert.match(await nav.evaluate((el) => getComputedStyle(el).backgroundColor), /^rgba/)
  await swipe(next, -138)
  assert.equal((await nav.boundingBox()).y, original.y - 138)
  assert.equal(await page.locator('.uncovered').count(), 0, 'dragging should not reveal an answer')
  await swipe(handle, 60)
  assert.equal((await nav.boundingBox()).y, original.y - 78)
  await button('移回底部').tap()
  assert.deepEqual(await nav.boundingBox(), original)
  await swipe(page.locator('.front .math-block'), -150)
  await page.waitForFunction(() => document.querySelector('.workspace').scrollTop > 20)
  assert.deepEqual(await nav.boundingBox(), original)
  await nav.getByTitle('下一张').tap()
  assert.equal(await nav.locator('b').innerText(), '2')
  await nav.getByTitle('上一张').tap()
  assert.equal(await nav.locator('b').innerText(), '1')
  await handle.tap()
  for (let i = 0; i < 4; i++) await next.tap()
  await page.waitForFunction(() => {
    const mark = document.querySelector('.focused')?.getBoundingClientRect()
    return mark && mark.bottom < document.querySelector('.pagination').getBoundingClientRect().top
  })
  assert.equal(await page.locator('.uncovered').count(), 4)
  await button('遮盖上一处').tap()
  assert.equal(await page.locator('.uncovered').count(), 3)
  await swipe(handle, -435)
  assert.ok((await nav.boundingBox()).y >= 56)
  for (const [width, height] of [
    [812, 375],
    [320, 580],
    [393, 700],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(() => {
      const box = document.querySelector('.pagination').getBoundingClientRect()
      return (
        box.top >= document.querySelector('.appbar').getBoundingClientRect().bottom &&
        box.bottom <= innerHeight
      )
    })
    assert.ok(await nav.evaluate((el) => el.scrollWidth <= el.clientWidth))
  }
  await button('退出背诵').click()
  await handle.waitFor({ state: 'hidden' })
  assert.equal(await nav.evaluate((el) => getComputedStyle(el).position), 'static')
  console.log('✓ Touch drag on buttons and handle, tap, scrolling, visible answers and rotation')

  const source = (await library())[0]
  // Continue with a fresh mobile viewport after exercising orientation changes.
  await page.reload()
  await page.locator('.paper').waitFor()
  const [root, target] = source.categories
  const child = source.categories.find((c) => c.parent === root.id)
  const dialog = page.locator('dialog')
  const select = (name) => dialog.getByLabel(name, { exact: true })
  async function open() {
    await button('展开侧边栏').tap()
    await button('数据管理').tap()
  }
  async function download() {
    const pending = page.waitForEvent('download')
    await button('下载备份').tap()
    const file = await pending
    return readFile(await file.path())
  }
  async function upload(buffer) {
    const pending = page.waitForEvent('filechooser')
    await button('导入分类').tap()
    await (await pending).setFiles({ name: 'cards.json', mimeType: 'application/json', buffer })
    await select('来源分类').waitFor()
  }
  await open()
  await button('单个分类').tap()
  await select('导出分类').selectOption(root.id)
  const subtree = await download()
  const [exported] = JSON.parse(subtree)
  assert.deepEqual(exported.categories, [root, child])
  assert.deepEqual(
    exported.cards,
    source.cards.filter((c) => [root.id, child.id].includes(c.category)),
  )
  await select('导出分类').selectOption(child.id)
  const [leaf] = JSON.parse(await download())
  assert.deepEqual(leaf.categories, [{ ...child, parent: null }])
  assert.deepEqual(
    leaf.cards,
    source.cards.filter((c) => c.category === child.id),
  )
  await upload(subtree)
  await select('导入位置').selectOption(target.id)
  await button('确认导入').tap()
  await dialog.waitFor({ state: 'detached' })
  const [result] = await library()
  const [imported, nested] = result.categories.slice(source.categories.length)
  assert.equal(imported.parent, target.id)
  assert.equal(nested.parent, imported.id)
  assert.equal(nested.color, child.color)
  assert.equal(result.cards.length, source.cards.length + exported.cards.length)
  assert.deepEqual(result.cards.slice(0, source.cards.length), source.cards)
  const copy = result.cards[source.cards.length]
  assert.equal(copy.category, imported.id)
  for (const side of ['front', 'back']) {
    assert.equal(copy[side].source, exported.cards[0][side].source)
    assert.notEqual(copy[side].masks[0].id, exported.cards[0][side].masks[0].id)
  }
  await open()
  await button('单个分类').tap()
  assert.equal(await select('导出分类').inputValue(), imported.id)
  const pending = page.waitForEvent('filechooser')
  await button('导入备份').tap()
  await (await pending).setFiles({ name: 'project.json', mimeType: 'application/json', buffer: subtree })
  await dialog.waitFor({ state: 'detached' })
  const [, other] = await library()
  await button('数据管理').tap()
  await button('单个项目').tap()
  await select('导出项目').selectOption(result.id)
  assert.deepEqual(JSON.parse(await download()), [result])
  await button('全部项目').tap()
  await upload(await download())
  await select('来源项目').selectOption(result.id)
  await select('来源分类').selectOption(child.id)
  await button('确认导入').tap()
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  await page.locator('.paper').waitFor()
  const final = await library()
  assert.deepEqual(final[0], result)
  assert.equal(final.length, 2)
  assert.equal(final[1].cards.length, other.cards.length + leaf.cards.length)
  assert.equal(final[1].categories.at(-1).name, child.name)
  assert.equal(final[1].categories.at(-1).parent, null)
  assert.deepEqual(errors, [])
  console.log('✓ Mobile single project and category backups, nested import and selection from full backup')
} finally {
  await browser.close()
}
