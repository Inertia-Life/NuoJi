import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5232/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(5500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const by = (name) => page.getByRole('button', { name, exact: true })
  const key = (k) => page.keyboard.press(k)
  const lastCard = () => page.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0].cards[0])
  const panel = page.locator('.image-panel')
  const canvas = panel.locator('.image-canvas')
  const picture = page.locator('.front .card-image')
  const order = () =>
    page
      .locator('.front [data-mask]')
      .evaluateAll((els) => els.map((el) => Number(el.classList.contains('uncovered'))).join(''))
  async function draw(x, y, w, h) {
    await page.waitForFunction(() => document.querySelector('.image-canvas img')?.naturalWidth)
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * (x + w), box.y + box.height * (y + h), { steps: 6 })
    await page.mouse.up()
  }
  await page.goto(url)
  await page.locator('.paper').waitFor()
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 300
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#f4f9f7'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.fillStyle = '#146347'
    ctx.font = '40px sans-serif'
    ctx.fillText('先验概率', 70, 110)
    ctx.fillText('后验概率', 355, 210)
    return c.toDataURL()
  })
  await by('编辑').click()
  const rich = page.locator('.rich-input')
  await rich.locator('h3').first().click()
  await key('Home')
  await key('Enter')
  await key('ArrowUp')
  const chooser = page.waitForEvent('filechooser')
  await by('插入图片').click()
  await (
    await chooser
  ).setFiles({ name: '概率.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') })
  await picture.locator('img').waitFor()
  const embedded = await rich.locator('.rich-picture img').getAttribute('src')
  await rich.locator('.rich-picture img').click()
  await panel.waitFor()
  const left = await page.locator('.paper').boundingBox()
  assert.ok(left.x + left.width <= (await panel.boundingBox()).x)
  await draw(0.07, 0.18, 0.32, 0.26)
  assert.equal(await panel.locator('.image-patch').count(), 1)
  await by('放大').click()
  assert.equal(await panel.locator('output').innerText(), '125%')
  await draw(0.79, 0.78, -0.28, -0.23)
  assert.equal(await panel.locator('.image-patch').count(), 2)
  await by('适应宽度').click()
  await key('ArrowRight')
  assert.equal(await by('图片遮盖 1').getAttribute('aria-pressed'), 'true')
  assert.equal(await by('图片遮盖 2').getAttribute('aria-pressed'), 'false')
  await key('ArrowLeft')
  assert.equal(await by('图片遮盖 1').getAttribute('aria-pressed'), 'false')
  await key('Escape')
  await panel.waitFor({ state: 'detached' })
  assert.equal(await rich.locator('.rich-image-mask').count(), 2)
  assert.equal(await picture.locator('.image-answer').count(), 2)
  await rich.locator('p').first().click()
  await key('Home')
  await page.keyboard.insertText('图示 ')
  await by('保存卡片').click()
  await page.locator('.live-preview').waitFor({ state: 'detached' })
  await page.reload()
  await picture.locator('.image-answer').first().waitFor()
  const card = await lastCard()
  assert.equal(card.front.imageMasks.length, 2)
  assert.ok(Math.abs(card.front.imageMasks[0].x - 0.07) < 0.01)
  assert.ok(Math.abs(card.front.imageMasks[1].x - 0.51) < 0.01)
  assert.ok(card.front.source.includes(embedded))
  assert.equal(await order(), '000000')
  await by('背诵模式').click()
  await by('背诵全部').click()
  await key('ArrowRight')
  await key('ArrowRight')
  assert.equal(await order(), '110000')
  assert.equal(await picture.locator('.uncovered').count(), 1)
  await key('ArrowLeft')
  assert.equal(await order(), '100000')
  await by('全部显示').click()
  assert.equal(await order(), '111111')
  assert.equal(await by('全部显示').count(), 0)
  await by('全部遮盖').click()
  assert.equal(await order(), '000000')
  await key('Tab')
  assert.equal(await order(), '111111')
  await key('Tab')
  await picture.locator('.image-answer').first().click()
  assert.equal(await order(), '010000')
  await picture.locator('img').dblclick()
  await by('删除遮盖 1').click()
  await by('关闭图片遮盖').click()
  assert.equal(await picture.locator('.image-answer').count(), 1)
  await key('Control+z')
  assert.equal(await picture.locator('.image-answer').count(), 2)
  await key('ArrowDown')
  assert.equal(await picture.count(), 0)
  await key('ArrowUp')
  assert.equal(await order(), '000000')
  await key('Escape')
  await by('编辑').click()
  await page.getByTitle('切换到 Markdown 源码').click()
  const md = page.getByLabel('正面 Markdown')
  assert.ok((await md.inputValue()).includes(embedded))
  await md.fill('开头\n\n' + (await md.inputValue()))
  await by('保存卡片').click()
  await page.locator('.live-preview').waitFor({ state: 'detached' })
  assert.equal(await picture.locator('.image-answer').count(), 2)
  await page.setViewportSize({ width: 360, height: 720 })
  const bounds = await picture.locator('img').boundingBox()
  const patch = await picture.locator('.image-answer').first().boundingBox()
  assert.ok(Math.abs((patch.x - bounds.x) / bounds.width - 0.07) < 0.01)
  await picture.locator('img').click()
  await panel.waitFor()
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await by('关闭图片遮盖').click()
  await page.setViewportSize({ width: 1400, height: 900 })
  // A backup containing many embedded images should move to IndexedDB and reopen intact.
  const project = await page.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0])
  project.name = '图片卡库'
  project.cards = [
    card,
    ...Array.from({ length: Math.ceil(1600000 / embedded.length) }, (_, i) => ({
      ...card,
      id: 'large' + i,
      title: '图 ' + i,
      front: { source: '![图](' + embedded + ')', masks: [] },
      back: { source: '', masks: [] },
    })),
  ]
  await by('数据管理').click()
  const added = page.waitForEvent('filechooser')
  await by('导入备份').click()
  await (
    await added
  ).setFiles({
    name: 'large.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([project])),
  })
  await page.waitForFunction(() => !!JSON.parse(localStorage.getItem('nuoji.library.v1')).indexedDB)
  await page.reload()
  await picture.locator('.image-answer').first().waitFor()
  assert.equal(await page.locator('.project').innerText(), '图片卡库')
  assert.equal(await picture.locator('.image-answer').count(), 2)
  assert.equal(await page.locator('.warning').count(), 0)
  assert.deepEqual(errors, [])
  console.log('✓ Image upload, two-way zoomed drawing, mixed recall, undo, one toggle and mobile scaling')
} finally {
  await browser.close()
}
