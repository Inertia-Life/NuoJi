import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const p = await browser.newPage({ viewport: { width: 1450, height: 975 } })
  p.setDefaultTimeout(6500)
  const btn = (name) => p.getByRole('button', { name, exact: true })
  await p.goto(process.argv[2] || 'http://127.0.0.1:5193/')
  await btn('数据管理').waitFor()
  const key = await p.evaluate(() =>
    Object.keys(localStorage).find(
      (k) => localStorage.getItem(k).startsWith('[{') && localStorage.getItem(k).includes('"cards"'),
    ),
  )
  const library = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
  const existing = await library()
  const original = existing[0]
  original.cards[0].review = { stage: 1, reviewedAt: 100, dueAt: 200, mastered: false }
  original.reviewDays = [3, 6]
  await p.evaluate(([k, data]) => localStorage.setItem(k, JSON.stringify(data)), [key, existing])
  await p.reload()
  await btn('数据管理').click()
  const next = structuredClone(original)
  next.id = 'revision'
  next.cards.pop()
  next.cards[0].id = 'new-card-id'
  delete next.cards[0].review
  delete next.reviewDays
  next.cards[0].front.source += '更新'
  const chooser = p.waitForEvent('filechooser')
  await btn('导入更新').click()
  await (
    await chooser
  ).setFiles({
    name: 'update.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([next])),
  })
  await btn('确认替换').waitFor()
  await p.setViewportSize({ width: 335, height: 762 })
  assert.equal(await p.getByLabel('替换本机项目').inputValue(), original.id)
  assert.match(await p.locator('.update-summary').innerText(), /移除 1 张/)
  assert.ok(await p.locator('.modal.data').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.deepEqual(await library(), existing)
  const event = p.waitForEvent('download')
  await btn('备份原项目').click()
  assert.deepEqual(JSON.parse(await readFile(await (await event).path(), 'utf8')), [original])
  await btn('确认替换').click()
  await p.locator('.modal.data').waitFor({ state: 'detached' })
  const [after] = await library()
  assert.deepEqual(after.reviewDays, original.reviewDays)
  assert.equal(after.id, original.id)
  assert.deepEqual(after.cards[0].review, original.cards[0].review)
  assert.equal(after.cards[0].front.source, next.cards[0].front.source)
  assert.equal(after.cards.length, next.cards.length)
  console.log('✓ Import update previews removals, backs up originals and carries memory into new edition')
} finally {
  await browser.close()
}
