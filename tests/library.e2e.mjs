// Start Vite on port 5193, then run node tests/library.e2e.mjs [url].
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)

try {
  const context = await browser.newContext({ viewport: { width: 1536, height: 1024 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5500)
  await page.goto(process.argv[2] || 'http://127.0.0.1:5193/')

  const sidebar = page.locator('aside')
  const dialog = page.getByRole('dialog')
  const title = (name) => page.getByTitle(name, { exact: true })
  const button = (scope, name) => scope.getByRole('button', { name, exact: true })
  const row = (name) => sidebar.locator('.folder-row').filter({ has: button(page, name) })
  const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('nuoji.library.v1')))
  async function named(name, color, submit = '创建') {
    await dialog.getByRole('textbox').fill(name)
    if (color) await button(dialog, color).click()
    await button(dialog, submit).click()
    await dialog.waitFor({ state: 'detached' })
  }
  async function counts(all, parent, child) {
    assert.equal(await sidebar.locator('.bucket.all .count').innerText(), String(all))
    assert.equal(await row('概率').locator('.count').innerText(), String(parent))
    assert.equal(await row('贝叶斯').locator('.count').innerText(), String(child))
  }
  async function createCard(name, front, answer) {
    await sidebar.locator('.add-card').click()
    await title('切换到 Markdown 源码').click()
    await page.getByPlaceholder('输入卡片标题').fill(name)
    await page.getByLabel('正面 Markdown').fill(front)
    await page.locator('.flip').click()
    const back = page.getByLabel('背面 Markdown')
    await back.fill(answer)
    await back.selectText()
    await title('选中内容后添加或移除遮盖').click()
    await button(page, '保存卡片').click()
    await page.getByRole('heading', { name, exact: true }).waitFor()
  }

  await title('新建项目').click()
  await named('复习')
  await sidebar.locator('.project').click()
  await button(sidebar, '重命名当前项目').click()
  await named('期末复习', null, '保存')
  assert.equal(await sidebar.locator('.project').innerText(), '期末复习')
  assert.equal(await sidebar.locator('.listing').count(), 0)
  await title('新建分类').click()
  await named('概率', '紫色')
  await row('概率').hover()
  await title('在「概率」下新建子分类').click()
  assert.equal(await dialog.locator('option:checked').innerText(), '概率')
  await named('条件概率', '黄色')
  await row('条件概率').waitFor({ state: 'visible' })
  await row('概率').getByTitle('收起子分类').click()
  assert.equal(await row('条件概率').count(), 0)
  await row('概率').getByTitle('展开子分类').click()
  await row('条件概率').hover()
  await title('编辑分类「条件概率」').click()
  assert.equal(await button(dialog, '黄色').getAttribute('aria-pressed'), 'true')
  await named('贝叶斯', '蓝色', '保存')
  await row('概率').hover()
  await title('编辑分类「概率」').click()
  assert.equal(await button(dialog, '紫色').getAttribute('aria-pressed'), 'true')
  assert.equal(
    await dialog.locator('option').count(),
    1,
    'A parent cannot move beneath itself or a descendant',
  )
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await counts(0, 0, 0)

  await button(sidebar, '概率').click()
  await createCard('第一题', '求 **先验概率** $P(A)$', '二分之一')
  await counts(1, 1, 0)
  assert.equal(await sidebar.locator('.listing').count(), 1)
  await button(page, '编辑').click()
  await title('切换到 Markdown 源码').click()
  const preview = page.locator('.live-preview .prose')
  await preview.waitFor()
  await page.locator('.layout-toggle').click()
  await preview.waitFor({ state: 'hidden' })
  assert.equal(await page.getByLabel('正面 Markdown').inputValue(), '求 **先验概率** $P(A)$')
  assert.equal(await page.getByLabel('背面 Markdown').inputValue(), '二分之一')
  await page.getByLabel('正面 Markdown').fill('已知 $P(A)=0.5$，求 $P(A)$ 的分数形式。')
  await title('设置卡片分类').click()
  await dialog.getByRole('combobox').selectOption({ label: '概率 / 贝叶斯' })
  await button(dialog, '移动').click()
  await page.keyboard.press('Control+s')
  await page.locator('.back [data-mask]').first().waitFor()
  await counts(1, 1, 1)
  await page.locator('.layout-toggle').click()
  await button(sidebar, '概率').click()
  await createCard('第二题', '求 $P(B)$', '三分之一')
  await counts(2, 2, 1)

  await title('多选卡片').click()
  await button(sidebar, '全选').click()
  await button(sidebar, '批量分类 (2)').click()
  await dialog.getByRole('combobox').selectOption({ label: '概率 / 贝叶斯' })
  await button(dialog, '移动').click()
  await counts(2, 2, 2)
  await button(sidebar, '贝叶斯').click()
  assert.equal(await sidebar.locator('.listing').count(), 2)

  await button(sidebar, '数据管理').click()
  const pending = page.waitForEvent('download')
  await button(dialog, '下载备份').click()
  const download = await pending
  const buffer = await readFile(await download.path())
  const backup = JSON.parse(buffer.toString('utf8'))
  assert.deepEqual(backup, await library())
  assert.equal(backup.length, 2)
  const saved = backup.find((p) => p.name === '期末复习')
  assert.equal(saved.cards.length, 2)
  assert.equal(saved.categories[1].parent, saved.categories[0].id)
  assert.ok(saved.cards.every((c) => c.category === saved.categories[1].id && c.back.masks.length === 1))
  assert.equal(
    saved.cards.find((c) => c.title === '第一题').front.source,
    '已知 $P(A)=0.5$，求 $P(A)$ 的分数形式。',
  )

  const upload = async (content) => {
    const chooser = page.waitForEvent('filechooser')
    await button(dialog, '导入备份').click()
    await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: content })
  }
  await upload(Buffer.from('[]'))
  await dialog.getByRole('alert').waitFor()
  assert.deepEqual(await library(), backup)
  await upload(buffer)
  await dialog.waitFor({ state: 'detached' })
  await page.reload()
  await sidebar.locator('.project').waitFor()
  const restored = await library()
  assert.equal(restored.length, 4)
  assert.deepEqual(restored.slice(0, 2), backup)
  assert.equal(await sidebar.locator('.project').innerText(), restored[2].name)
  const imported = restored.slice(2).find((p) => p.name === saved.name)
  assert.notEqual(imported.id, saved.id)
  assert.equal(imported.categories[1].parent, imported.categories[0].id)
  for (const [i, c] of imported.cards.entries()) {
    const origin = saved.cards[i]
    assert.notEqual(c.id, origin.id)
    assert.equal(c.createdAt, origin.createdAt)
    assert.equal(c.updatedAt, origin.updatedAt)
    assert.equal(c.category, imported.categories[1].id)
    assert.deepEqual(c.front, origin.front)
    assert.equal(c.back.source, origin.back.source)
    assert.notEqual(c.back.masks[0].id, origin.back.masks[0].id)
  }
  await sidebar.locator('.project').click()
  await sidebar.locator('.projects button').filter({ hasText: '期末复习' }).last().click()
  await row('贝叶斯').waitFor({ state: 'visible' })
  await counts(2, 2, 2)
  await row('概率').hover()
  await title('编辑分类「概率」').click()
  await button(dialog, '删除分类').click()
  await button(dialog, '确认删除').click()
  assert.equal(await row('概率').count(), 0)
  assert.equal(await row('贝叶斯').locator('.count').innerText(), '2')
  await sidebar.locator('.project').click()
  await button(sidebar, '删除当前项目').click()
  await button(dialog, '确认删除').click()
  await dialog.waitFor({ state: 'detached' })
  assert.deepEqual(
    await library(),
    restored.filter((p) => p.id !== imported.id),
  )
  assert.deepEqual(errors, [])
  console.log('PASS 项目、父子分类、配色、双面卡计数、编辑、批量分类、备份恢复、删除分类上提')
} finally {
  await browser.close()
}
