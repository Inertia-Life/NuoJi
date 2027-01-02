import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:5232/'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 940 },
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const project = () => page.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0])
  const title = page.locator('.title-row h1')
  const reward = page.locator('dialog.study-complete[open]')
  const day = 86_400_000
  const initial = Date.parse('2027-01-18T09:34:17+08:00')
  async function time(ms) {
    await page.clock.setFixedTime(new Date(ms))
    // Restoring a background tab must update due indicators without a reload.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await page.clock.setFixedTime(new Date(initial))
  await page.goto(url)
  await title.waitFor()
  const [first, second] = (await project()).cards
  await page.locator('.folder-name[title="贝叶斯决策"]').click()
  await click('背诵模式')
  assert.equal(await button('背诵过期').isDisabled(), true)
  assert.equal(await button('背诵全部').locator('b').innerText(), '2 张')
  await click('背诵全部')
  assert.equal(await title.innerText(), first.title)
  await page.keyboard.press('Tab')
  await click('不确定')
  assert.equal(await title.innerText(), second.title)
  assert.equal((await project()).cards[0].review.stage, 0)
  await click('记住')
  assert.equal(await reward.count(), 0)
  assert.equal(await title.innerText(), first.title)
  assert.equal(await page.locator('.uncovered').count(), 0)
  assert.match(await page.locator('.progress strong').innerText(), /第 2 轮/)
  assert.deepEqual((await project()).cards[1].review, {
    stage: 1,
    reviewedAt: initial,
    dueAt: initial + day,
    mastered: false,
  })
  const retryTime = initial + 120_000
  await time(retryTime)
  await page.keyboard.press('2')
  await reward.waitFor()
  assert.match(await reward.innerText(), /完成 2 张卡片，加练了 1 次/)
  assert.ok(await reward.evaluate((el) => el.getAnimations({ subtree: true }).length > 0))
  await click('结束背诵')
  await page.reload()
  await title.waitFor()
  assert.deepEqual((await project()).cards[0].review, {
    stage: 1,
    reviewedAt: retryTime,
    dueAt: retryTime + day,
    mastered: false,
  })
  console.log('✓ Deferred cards return after the first pass, and celebration waits for every card')

  await click('背诵模式')
  await click('复习设置')
  const field = (n) => page.getByLabel('第 ' + n + ' 次间隔天数', { exact: true })
  assert.equal(await page.locator('#review-length option').count(), 15)
  await click('艾宾浩斯')
  assert.equal(await field(3).inputValue(), '4')
  await click('递增')
  assert.equal(await field(15).inputValue(), '15')
  await page.getByLabel('复习次数', { exact: true }).selectOption('2')
  await field(2).fill('5')
  await click('保存设置')
  await page.keyboard.press('Escape')
  await page.reload()
  await title.waitFor()
  assert.deepEqual((await project()).reviewDays, [1, 5])
  await time(initial + day - 1000)
  assert.equal(await page.locator('.due-count').count(), 0)
  await time(initial + day)
  await page.locator('.due-count').waitFor()
  assert.equal(await page.locator('.due-count').innerText(), '1')
  const due = page.locator('.listing .review-tag.overdue')
  assert.equal(await due.innerText(), '第1次 · 到期')
  const [r, g, b] = await due.evaluate((el) => getComputedStyle(el).color.match(/\d+/g).map(Number))
  assert.ok(r > g && r > b)
  await click('宫格')
  assert.equal(await page.locator('.grid-foot .review-tag.overdue').count(), 1)
  await click('背诵模式')
  assert.equal(await button('背诵过期').locator('b').innerText(), '1 张')
  await click('背诵过期')
  assert.equal(await title.innerText(), second.title)
  assert.equal(await button('记住').locator('small').innerText(), '5 天后')
  await click('记住')
  await reward.waitFor()
  assert.match(await reward.innerText(), /完成 1 张卡片/)
  await click('结束背诵')
  assert.deepEqual((await project()).cards[1].review, {
    stage: 2,
    reviewedAt: initial + day,
    dueAt: initial + 6 * day,
    mastered: false,
  })
  assert.equal((await project()).cards[0].review.dueAt, retryTime + day)
  console.log('✓ Saved custom plan, exact due boundary, red labels, and due-only practice')

  await click('记忆状态「' + first.title + '」')
  await click('已记住')
  await click('保存状态')
  await time(initial + 6 * day)
  await click('背诵模式')
  assert.equal(await button('背诵过期').locator('b').innerText(), '1 张')
  await click('背诵过期')
  assert.equal(await title.innerText(), second.title)
  await page.keyboard.press('1')
  assert.equal((await project()).cards[1].review.stage, 0)
  assert.equal(await title.innerText(), second.title)
  assert.equal(await reward.count(), 0)
  await click('记住')
  await reward.waitFor()
  await click('再来一轮')
  assert.equal(await title.innerText(), second.title)
  await page.keyboard.press('Escape')
  await button('背诵模式').waitFor()
  await page.reload()
  await button('背诵模式').waitFor()
  const [mastered, restarted] = (await project()).cards
  assert.equal(mastered.review.mastered, true)
  assert.equal(mastered.review.dueAt, null)
  assert.equal(restarted.review.stage, 1)
  assert.equal(restarted.review.mastered, false)
  await click('背诵模式')
  assert.equal(await button('背诵过期').isDisabled(), true)
  assert.deepEqual(errors, [])
  console.log('✓ Manual mastery and stage reset, single-card retries, replay and persistence')
} finally {
  await browser.close()
}
