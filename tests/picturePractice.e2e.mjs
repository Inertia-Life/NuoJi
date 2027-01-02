import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5232/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const p = await browser.newPage({ viewport: { width: 1300, height: 900 }, hasTouch: true })
  p.setDefaultTimeout(4500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const by = (name, root = p) => root.getByRole('button', { name, exact: true })
  const panel = p.locator('.image-panel')
  const canvas = panel.locator('.image-canvas')
  const img = p.locator('.front .card-image img')
  const mask = p.locator('.front .image-answer')
  const study = p.locator('.image-study')
  const revealed = () => panel.locator('.image-patch[aria-pressed=true]').count()
  await p.goto(url)
  await by('编辑').click()
  await p.getByTitle('切换到 Markdown 源码').click()
  const png = await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 600
    c.height = 300
    const g = c.getContext('2d')
    g.fillStyle = '#aacebb'
    g.fillRect(0, 0, 600, 300)
    g.fillStyle = '#235533'
    g.font = '40px sans-serif'
    g.fillText('图示', 80, 110)
    return c.toDataURL()
  })
  await p.getByLabel('正面 Markdown').fill('![图示](' + png + ')')
  await by('保存卡片').click()
  await img.click()
  await p.waitForFunction(() => document.querySelector('.image-canvas img')?.naturalWidth)
  const box = await canvas.boundingBox()
  await p.mouse.move(box.x + 0.1 * box.width, box.y + 0.1 * box.height)
  await p.mouse.down()
  await p.mouse.move(box.x + 0.32 * box.width, box.y + 0.35 * box.height, { steps: 5 })
  await p.mouse.up()
  await by('关闭图片遮盖').click()
  await by('背诵模式').click()
  await by('背诵全部').click()
  await mask.click()
  assert.equal(await mask.getAttribute('aria-pressed'), 'true')
  assert.equal(await panel.count(), 0)
  await mask.click()
  await img.click()
  await study.waitFor()
  assert.equal(await panel.locator('.danger').count(), 0)
  await by('显示下一处', panel).click()
  assert.equal(await revealed(), 1)
  await by('遮盖上一处', panel).click()
  assert.equal(await revealed(), 0)
  await by('全部显示', panel).click()
  assert.equal(await revealed(), 1)
  await by('全部遮盖', panel).click()
  await p.keyboard.press('ArrowRight')
  assert.equal(await revealed(), 1)
  await p.keyboard.press('ArrowLeft')
  assert.equal(await revealed(), 0)
  await canvas.dblclick()
  await by('框选').waitFor()
  assert.equal(await panel.locator('.image-patch').count(), 1)
  await by('返回背诵').click()
  await p.keyboard.press('Escape')
  await img.dblclick()
  await by('框选').waitFor()
  assert.equal(await study.count(), 0)
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 390, height: 780 })
  await img.tap()
  await study.waitFor()
  await canvas.locator('.image-patch').tap()
  assert.equal(await revealed(), 1)
  const cdp = await p.context().newCDPSession(p)
  const rect = await canvas.boundingBox()
  const x = rect.x + rect.width * 0.5,
    y = rect.y + rect.height * 0.6
  const touch = (type, d) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: d
        ? [
            { id: 1, x: x - d, y },
            { id: 2, x: x + d, y },
          ]
        : [],
    })
  await touch('touchStart', 35)
  await touch('touchMove', 52)
  await touch('touchMove', 70)
  await touch('touchEnd')
  await p.waitForFunction(() => parseInt(document.querySelector('.image-panel output').textContent) > 130)
  assert.equal(await panel.locator('.image-patch').count(), 1)
  await by('适应宽度').tap()
  await canvas.tap()
  await canvas.tap()
  await by('框选').waitFor()
  assert.deepEqual(errors, [])
  console.log('✓ Picture practice, double click and double tap, image-only recall and mobile pinch zoom')
} finally {
  await browser.close()
}
