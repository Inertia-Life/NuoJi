import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const url = process.argv[2] || 'http://127.0.0.1:5232/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 790 }, hasTouch: true, isMobile: true })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  const client = await p.context().newCDPSession(p)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const tap = (name) => button(name).tap()
  const title = p.locator('.title-row h1')
  const cards = () => p.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0].cards)
  async function swipe(dx, dy = 0, backTo) {
    const start = dx > 0 ? 90 : 270
    const touch = (type, n) =>
      client.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: start + dx * n, y: 205 + dy * n }],
      })
    await touch('touchStart', 0)
    for (let i = 1; i <= 5; i++) await touch('touchMove', i / 5)
    const feedback = () =>
      p.locator('.paper').evaluate((el) => {
        const workspace = el.closest('.workspace')
        const badge = getComputedStyle(workspace, '::after')
        return {
          grade: el.getAttribute('data-grade'),
          ready: el.hasAttribute('data-ready'),
          progress: parseFloat(workspace.style.getPropertyValue('--swipe-progress')),
          text: badge.content,
          fill: badge.backgroundImage,
          animation: badge.animationName,
        }
      })
    const { grade, ready, progress, text, fill, animation } = await feedback()
    if (Math.abs(dx) >= 150) {
      assert.equal(ready, true)
      assert.equal(progress, 100)
      assert.equal(fill, 'none')
      assert.equal(animation, 'swipe-ready')
      assert.match(text, dx < 0 ? /松手记住/ : /松手标记不确定/)
    } else if (grade) {
      assert.equal(ready, false)
      assert.ok(progress > 0 && progress < 100)
      assert.match(fill, /gradient/)
      assert.match(text, dx < 0 ? /继续左滑/ : /继续右滑/)
    }
    if (backTo !== undefined) {
      await touch('touchMove', backTo / dx)
      const reversed = await feedback()
      assert.ok(!reversed.ready)
      assert.match(reversed.text, /继续/)
    }
    await touch('touchEnd', 1)
    await p.waitForTimeout(460)
    return grade
  }
  await p.goto(url)
  await title.waitFor()
  assert.doesNotMatch(await p.title(), /V\d/)
  const [a, b, c] = await cards()
  await tap('背诵模式')
  await tap('背诵全部')
  assert.equal(await swipe(-22, 6), null)
  assert.equal(await swipe(29), null)
  assert.equal(await swipe(-72), 'yes')
  assert.equal(await swipe(65), 'no')
  assert.equal(await swipe(-155, 0, -63), 'yes')
  assert.equal(await swipe(155, 0, 64), 'no')
  assert.deepEqual((await cards())[0].review, a.review)
  assert.equal(await title.innerText(), a.title)
  assert.equal(await swipe(165), 'no')
  assert.equal(await title.innerText(), b.title)
  assert.equal((await cards())[0].review.stage, 0)
  assert.equal(await swipe(-155), 'yes')
  assert.equal(await title.innerText(), c.title)
  assert.equal((await cards())[1].review.stage, 1)
  await button('退出背诵').click()
  await button('背诵模式').click()
  await p.getByLabel('沉浸模式').check()
  await button('背诵全部').click()
  await p.locator('.app.immersive').waitFor()
  if (await p.evaluate(() => document.fullscreenEnabled))
    await p.waitForFunction(() => !!document.fullscreenElement)
  await button('退出沉浸').click()
  await p.waitForFunction(() => !document.fullscreenElement)
  for (const [width, height] of [
    [320, 620],
    [375, 667],
    [430, 940],
    [768, 1024],
    [820, 1180],
    [1024, 768],
    [1194, 834],
    [912, 420],
    [1366, 1024],
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(120)
    const overflow = await p.evaluate(() =>
      [...document.querySelectorAll('.workspace,.appbar,.pagination,.review-grades,.face,.tools')]
        .filter((el) => el.scrollWidth > el.clientWidth + 2)
        .map((el) => el.className),
    )
    assert.deepEqual(overflow, [], 'overflow at ' + width + ' ' + JSON.stringify(overflow))
    const btn = await button('记住').boundingBox()
    assert.ok(
      btn.x >= 0 && btn.x + btn.width <= width && btn.y + btn.height <= height,
      'reachable controls at ' + width,
    )
  }
  assert.deepEqual(errors, [])
  console.log('✓ Left swipe advances, right defers, optional fullscreen, phone/tablet rotation')
} finally {
  await browser.close()
}
