import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const url = process.argv[2] || new URL('../糯记卡片.html', import.meta.url).href
let cloud = null,
  writes = 0,
  publicRepo = false,
  collision = false
const errors = []
async function device(mobile = false) {
  const p = await browser.newPage({
    viewport: mobile ? { width: 393, height: 852 } : { width: 1440, height: 950 },
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(6000)
  await p.route('https://api.github.com/**', async (route) => {
    if (mobile && disconnected) return route.abort('internetdisconnected')
    const req = route.request()
    if (req.method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, PUT',
          'Access-Control-Allow-Headers': '*',
        },
      })
    const json = (data, status = 200) =>
      route.fulfill({ status, json: data, headers: { 'Access-Control-Allow-Origin': '*' } })
    if (!req.url().endsWith('nuoji.json'))
      return json({
        private: !publicRepo,
        visibility: publicRepo ? 'public' : 'private',
        full_name: 'demo/cards',
      })
    if (req.method() === 'GET') return cloud ? json(cloud) : json({}, 404)
    const { sha, content } = req.postDataJSON()
    if (collision) {
      collision = false
      return json({}, 409)
    }
    if (sha !== cloud?.sha) return json({}, 409)
    writes++
    cloud = { type: 'file', sha: String(writes).padStart(40, '0'), encoding: 'base64', content }
    return json({ content: cloud })
  })
  await p.goto(url)
  await p.locator('.paper').waitFor()
  return p
}
const btn = (p, name) => p.getByRole('button', { name, exact: true })
const ok = (p) => p.locator('[data-status="ok"].sync-button').waitFor()
const library = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1')))
async function connect(p, remember = false) {
  await btn(p, '云同步').click()
  await p.locator('#sync-repo').fill('demo/cards')
  await p.locator('#sync-token').fill('test-only-not-a-credential')
  if (remember) await p.locator('.sync-remember input').check()
  await btn(p, '连接并同步').click()
  await ok(p)
  await p.locator('dialog .icon').first().click()
}
let disconnected = false
try {
  const a = await device()
  await btn(a, '编辑').click()
  const editor = a.locator('.rich-input')
  const marks = editor.locator('.rich-mask')
  await marks.first().waitFor()
  assert.equal(await marks.count(), 4)
  assert.equal(
    await marks.first().evaluate((el) => getComputedStyle(el).backgroundColor.includes('rgba')),
    true,
  )
  await a.getByTitle('关闭实时预览').click()
  await editor.locator('h3').first().click()
  await a.keyboard.press('Home')
  await a.keyboard.press('Shift+End')
  await a.locator('.rich-cover').click()
  await editor.locator('h3 .rich-mask').first().waitFor()
  assert.equal(await marks.count(), 5)
  await btn(a, '保存卡片').click()
  await connect(a, true)
  assert.equal(writes, 1)
  const b = await device(true)
  await connect(b)
  assert.deepEqual(await library(a), await library(b))
  assert.equal(writes, 1)
  await a.reload()
  await ok(a)
  await b.context().setOffline(true)
  disconnected = true
  await btn(b, '翻转').click()
  await b.locator('.back .math-inline').first().click()
  await btn(b, '遮盖公式').click()
  await a.locator('.front .math-block').click()
  await btn(a, '遮盖公式').click()
  await ok(a)
  collision = true
  disconnected = false
  await b.context().setOffline(false)
  await b.evaluate(() => window.dispatchEvent(new Event('online')))
  await ok(b)
  await a.evaluate(() => window.dispatchEvent(new Event('focus')))
  await ok(a)
  await a.waitForFunction(
    () => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0].cards[0].back.masks.length === 4,
  )
  assert.deepEqual(await library(a), await library(b))
  const sample = (await library(a))[0].cards[0]
  assert.equal(sample.front.masks.length, 6)
  assert.equal(sample.back.masks.length, 4)
  assert.equal(JSON.stringify(await library(a)).includes('test-only-not-a-credential'), false)
  // Review data must travel through the actual serialized GitHub payload.
  const snapshot = () => JSON.parse(Buffer.from(cloud.content, 'base64').toString('utf8'))[0]
  const first = async (p) => (await library(p))[0].cards[0].review
  const pull = async (p, expected) => {
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await p.waitForFunction(
      (value) =>
        JSON.stringify(JSON.parse(localStorage.getItem('nuoji.library.v1'))[0].cards[0].review) ===
        JSON.stringify(value),
      expected,
    )
    await ok(p)
  }
  await btn(a, '背诵模式').click()
  await btn(a, '复习设置').click()
  await a.getByLabel('第 1 次间隔天数', { exact: true }).fill('4')
  await btn(a, '保存设置').click()
  await a.keyboard.press('Escape')
  await btn(a, '记忆状态').click()
  await btn(a, '复习中').click()
  await a.locator('.stage-picker input').nth(3).check()
  await btn(a, '保存状态').click()
  await ok(a)
  const scheduled = await first(a)
  assert.equal(scheduled.stage, 4)
  assert.deepEqual(snapshot().cards[0].review, scheduled)
  await pull(b, scheduled)
  assert.equal((await library(b))[0].reviewDays[0], 4)
  assert.match(await b.locator('.face-progress').innerText(), /第4次/)
  await btn(b, '背诵模式').click()
  await btn(b, '背诵全部').click()
  await btn(b, '不确定').click()
  await btn(b, '退出背诵').click()
  await ok(b)
  const reset = await first(b)
  assert.equal(reset.stage, 0)
  assert.equal(reset.dueAt, null)
  await pull(a, reset)
  assert.match(await a.locator('.face-progress').innerText(), /未复习/)
  await btn(a, '宫格').click()
  await a.locator('.grid-check').first().click()
  await a.locator('.grid-selection .start-selected').click()
  await btn(a, '记住').click()
  await a.locator('.review-sync[data-status=ok]').waitFor()
  const restarted = await first(a)
  assert.equal(restarted.stage, 1)
  const due = new Date(restarted.reviewedAt)
  due.setDate(due.getDate() + 4)
  assert.equal(restarted.dueAt, due.getTime())
  assert.deepEqual(snapshot().cards[0].review, restarted)
  await btn(a, '结束背诵').click()
  await btn(a, '阅读').click()
  // Opening the study picker refreshes the other device without manual sync.
  await btn(b, '背诵模式').click()
  await b.waitForFunction(
    () => JSON.parse(localStorage.getItem('nuoji.library.v1'))[0].cards[0].review.stage === 1,
  )
  await b.keyboard.press('Escape')
  assert.deepEqual(await first(b), restarted)
  // The uncertain action advanced this phone to the second card.
  await b.keyboard.press('ArrowUp')
  assert.equal(await b.locator('.title-row h1').innerText(), sample.title)
  await btn(b, '记忆状态').click()
  await btn(b, '已记住').click()
  await btn(b, '保存状态').click()
  await ok(b)
  const mastered = await first(b)
  assert.ok(mastered.mastered)
  await pull(a, mastered)
  await btn(a, '记忆状态').click()
  await btn(a, '未复习').click()
  await btn(a, '保存状态').click()
  await ok(a)
  const manualReset = await first(a)
  assert.equal(manualReset.stage, 0)
  assert.ok(manualReset.reviewedAt > mastered.reviewedAt)
  await pull(b, manualReset)
  assert.deepEqual(await library(a), await library(b))
  console.log('✓ Two-way review sync, schedules, uncertain reset, completion, mastery and manual reset')
  const before = writes
  publicRepo = true
  await btn(a, '云同步').click()
  await btn(a, '立即同步').click()
  await a.locator('.sync-status[data-status=error]').waitFor()
  assert.equal(writes, before)
  await btn(a, '断开连接').click()
  await a.locator('.sync-button[data-status=off]').waitFor()
  await a.reload()
  assert.equal((await library(a))[0].cards[0].front.masks.length, 6)
  assert.deepEqual(errors, [])
  console.log(
    '✓ Rich text masks, simulated desktop and phone sync, offline merge, retry, private-only guard, disconnect',
  )
} finally {
  await browser.close()
}
