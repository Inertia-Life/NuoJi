import assert from 'node:assert/strict'
import test from 'node:test'
import { categoryBackup, importCategory, importProjects, parseBackup, projectUpdate } from '../src/backup.ts'
import type { Project } from '../src/model.ts'

test('replace preserves recent progress and custom schedule, respecting ID priority and unique titles', () => {
  const [p, q] = sample()
  p.cards[1].title = '旧标题'
  p.reviewDays = [4, 8]
  const a = { stage: 1, reviewedAt: 10, dueAt: 20, mastered: false }
  const b = { stage: 2, reviewedAt: 30, dueAt: null, mastered: true }
  p.cards[0].review = b
  p.cards[1].review = a
  const next = structuredClone(p)
  next.reviewDays = [1, 5]
  next.cards[0].id = 'elsewhere'
  next.cards[0].review = a
  next.cards[1].title = '新标题'
  next.cards[1].review = b
  next.cards[0].back.source = '新版习题内容'
  const r = projectUpdate(next, p, [p, q])
  assert.equal(r.matched, 2)
  assert.equal(r.carried, 1)
  assert.equal(r.project.cards[0].id, p.cards[0].id)
  assert.deepEqual(r.project.reviewDays, p.reviewDays)
  assert.deepEqual(
    r.project.cards.map((c) => c.review),
    [b, b],
  )
  assert.equal(r.project.cards[0].back.source, '新版习题内容')
  assert.notEqual(p.cards[0].back.source, '新版习题内容')
  const copy = projectUpdate(next, q, [p, q]).project
  assert.equal(copy.id, q.id)
  parseBackup(JSON.stringify([p, copy]))
})

test('do not transfer progress on ambiguous titles or when exact id already claimed', () => {
  const [p] = sample()
  p.cards[0].review = { stage: 1, reviewedAt: 10, dueAt: 20, mastered: false }
  const next = structuredClone(p)
  delete next.cards[0].review
  next.cards[0].id = 'other'
  next.cards[1].title = next.cards[0].title
  assert.equal(projectUpdate(next, p, [p]).carried, 0)
  next.cards[1].id = p.cards[0].id
  next.cards[1].title = 'rename'
  const r = projectUpdate(next, p, [p])
  assert.equal(r.removed, 1)
  assert.equal(r.added, 1)
  assert.equal(r.project.cards[0].review, undefined)
  assert.deepEqual(r.project.cards[1].review, p.cards[0].review)
})

test('image regions survive partial backups, get new IDs on import and reject invalid bounds', () => {
  const [p, q] = sample()
  const face = p.cards[0].front
  face.source += '![图](data:image/png;base64,AA==)'
  const rect = { id: 'picture', image: '123-4-5-0', x: 0, y: 0.1, width: 0.6, height: 0.3 }
  face.imageMasks = [rect]
  const raw = JSON.stringify([categoryBackup(p, 'a')])
  assert.deepEqual(parseBackup(raw)[0].cards[0].front.imageMasks, [rect])
  const imported = importCategory(p, 'c', q, null).project.cards[0].front.imageMasks![0]
  assert.notEqual(imported.id, rect.id)
  assert.deepEqual({ ...imported, id: rect.id }, rect)
  for (const bad of [{ x: -1 }, { width: 0 }, { height: 0.92 }, { image: '' }, { id: 'm' }, { y: '0' }]) {
    face.imageMasks = [{ ...rect, ...bad } as typeof rect]
    assert.throws(() => parseBackup(JSON.stringify([p])))
  }
})

function sample(): Project[] {
  return [
    {
      id: 'p',
      name: '复习',
      categories: [
        { id: 'c', name: '概率论', parent: 'a', color: '#Aed812' },
        { id: 'a', name: '数学', parent: null, color: '#123abc' },
      ],
      cards: [
        {
          id: 'card',
          title: '贝叶斯',
          category: 'c',
          starred: true,
          front: {
            source: '后验概率',
            masks: [
              { id: 'm', start: 0, end: 2 },
              { id: 'n', start: 2, end: 4 },
            ],
          },
          back: { source: '$P(B)$', masks: [{ id: 'k', start: 0, end: 4 }] },
        },
        {
          id: 'empty',
          title: '',
          category: null,
          starred: false,
          front: { source: '', masks: [] },
          back: { source: '', masks: [] },
        },
      ],
    },
    { id: 'q', name: '英语', categories: [], cards: [] },
  ]
}

test('a backup round-trips without requiring a browser', () => {
  const data = sample()
  assert.deepEqual(parseBackup(JSON.stringify(data)), data)
})

test('review settings and due dates survive export while imported branches use the target schedule', () => {
  const [project, target] = sample()
  project.reviewDays = [1, 2, 5, 9]
  target.reviewDays = [3]
  project.cards[0].review = { stage: 4, reviewedAt: 1200, dueAt: 5000, mastered: false }
  project.cards[1].review = { stage: 0, reviewedAt: 2400, dueAt: null, mastered: true }
  const [full] = importProjects(JSON.stringify([project]))
  assert.deepEqual(full.reviewDays, project.reviewDays)
  assert.deepEqual(
    full.cards.map((c) => c.review),
    project.cards.map((c) => c.review),
  )
  const [partial] = parseBackup(JSON.stringify([categoryBackup(project, 'a')]))
  assert.deepEqual(partial.reviewDays, project.reviewDays)
  const result = importCategory(partial, 'a', target, null)
  assert.deepEqual(result.project.reviewDays, target.reviewDays)
  assert.deepEqual(result.project.cards[0].review, project.cards[0].review)
  assert.deepEqual(parseBackup(JSON.stringify([result.project])), [result.project])
})

test('review backups validate day intervals, stages and timestamps', () => {
  const data = sample()
  const project = data[0]
  const parse = () => parseBackup(JSON.stringify(data))
  for (const reviewDays of [null, '1', [], [0], [1.1], ['2'], [3651], Array(16).fill(1)]) {
    Object.assign(project, { reviewDays })
    assert.throws(parse)
  }
  project.reviewDays = Array(15).fill(3650)
  const record = { stage: 15, reviewedAt: 100, dueAt: 1000, mastered: false }
  project.cards[0].review = record
  assert.deepEqual(parse(), data)
  for (const invalid of [
    { stage: 0 },
    { stage: -1, mastered: true, dueAt: null },
    { stage: 1.2 },
    { stage: 16 },
    { reviewedAt: -1 },
    { reviewedAt: null },
    { dueAt: null },
    { dueAt: 100 },
    { dueAt: '500' },
    { dueAt: Number.MAX_SAFE_INTEGER },
    { mastered: 'true' },
    { mastered: true },
  ]) {
    Object.assign(project.cards[0], { review: { ...record, ...invalid } })
    assert.throws(parse)
  }
})

test('reject broken structure, duplicates, cycles and dangling or cross-project references', () => {
  for (const raw of ['{', 'null', '{}', '[]', '[{}]']) assert.throws(() => parseBackup(raw))
  for (const change of [
    (p: Project) => {
      p.categories[0].color = 'red'
    },
    (p: Project) => {
      p.categories[0].parent = 'missing'
    },
    (p: Project) => {
      p.categories[1].parent = 'c'
    },
    (p: Project) => {
      p.cards[0].category = 'bad'
    },
    (p: Project) => {
      p.cards[0].id = 'empty'
    },
    (p: Project) => {
      p.cards[0].back.masks[0].id = 'm'
    },
    (p: Project) => {
      p.cards[0].back.source = '  '
    },
    (p: Project) => {
      Object.assign(p.cards[0], { starred: 'true' })
    },
    (p: Project) => {
      p.id = 'q'
    },
  ]) {
    const data = sample()
    change(data[0])
    assert.throws(() => parseBackup(JSON.stringify(data)))
  }
  const data = sample()
  data[1].cards.push(data[0].cards.shift()!)
  assert.throws(() => parseBackup(JSON.stringify(data)))
})

test('reject negative, fractional, empty, reversed, overlapping or unordered masks', () => {
  for (const [start, end] of [
    [-1, 1],
    [2.1, 3],
    [2, 2],
    [3, 2],
    [1, 4],
    [2, Number.MAX_SAFE_INTEGER + 1],
  ]) {
    const data = sample()
    Object.assign(data[0].cards[0].front.masks[1], { start, end })
    assert.throws(() => parseBackup(JSON.stringify(data)))
  }
  const data = sample()
  data[0].cards[0].front.masks.reverse()
  assert.throws(() => parseBackup(JSON.stringify(data)))
})

test('multiple imports append safely, preserving nested relationships and both sides', () => {
  const original = sample()
  const raw = JSON.stringify(original)
  const first = importProjects(raw),
    second = importProjects(raw)
  const all = [...original, ...first, ...second]
  assert.deepEqual(parseBackup(JSON.stringify(all)), all)
  for (const [p] of [first, second]) {
    assert.equal(p.categories[0].parent, p.categories[1].id)
    assert.equal(p.categories[1].parent, null)
    assert.equal(p.cards[0].category, p.categories[0].id)
    assert.equal(p.cards[1].category, null)
    assert.equal(p.cards[0].back.source, '$P(B)$')
    assert.equal(p.cards[0].front.masks[1].start, 2)
  }
})

test('a nested category exports as a standalone tree, without ancestors, siblings or unrelated cards', () => {
  const [project] = sample()
  project.categories.unshift({ id: 'd', name: '公式', parent: 'c', color: '#436591' })
  project.categories.push({ id: 'e', name: '几何', parent: 'a', color: '#123abc' })
  project.cards.push(
    { ...project.cards[1], id: 'formula', category: 'd' },
    { ...project.cards[1], id: 'parent', category: 'a' },
    { ...project.cards[1], id: 'other', category: 'e' },
  )
  const original = structuredClone(project)
  const subset = categoryBackup(project, 'c')
  assert.deepEqual(
    subset.categories.map((c) => [c.id, c.parent]),
    [
      ['d', 'c'],
      ['c', null],
    ],
  )
  assert.deepEqual(
    subset.cards.map((c) => c.id),
    ['card', 'formula'],
  )
  assert.deepEqual(parseBackup(JSON.stringify([subset])), [subset])
  assert.deepEqual(project, original)
  assert.throws(() => categoryBackup(project, 'unknown'))
})

test('importing a branch into an existing category remaps all ids, retaining order and masks', () => {
  const [project] = sample()
  project.cards[0].createdAt = 100
  project.cards[0].updatedAt = 200
  const original = structuredClone(project)
  const first = importCategory(project, 'a', project, 'c')
  const second = importCategory(project, 'a', first.project, 'c')
  const again = importCategory(project, 'a', second.project, 'c')
  assert.deepEqual(project, original)
  assert.equal(first.root.parent, 'c')
  assert.equal(second.root.name, '数学（2）')
  assert.equal(again.root.name, '数学（3）')
  assert.equal(again.project.cards.length, 5)
  assert.deepEqual(parseBackup(JSON.stringify([again.project])), [again.project])
  const child = first.project.categories.find((c) => c.parent === first.root.id)!
  assert.equal(child.color, original.categories[0].color)
  const added = first.project.cards.at(-1)!
  assert.equal(added.category, child.id)
  assert.equal(added.createdAt, 100)
  assert.equal(added.updatedAt, 200)
  assert.equal(added.starred, true)
  for (const face of ['front', 'back'] as const) {
    assert.equal(added[face].source, original.cards[0][face].source)
    assert.deepEqual(
      added[face].masks.map(({ start, end }) => [start, end]),
      original.cards[0][face].masks.map(({ start, end }) => [start, end]),
    )
  }
  assert.throws(() => importCategory(project, 'a', project, 'unknown'))
})

test('a single category can be imported at the root of another project, even if empty', () => {
  const [project, target] = sample()
  project.cards = []
  const saved = parseBackup(JSON.stringify([categoryBackup(project, 'c')]))
  const result = importCategory(saved[0], 'c', target, null)
  assert.equal(result.root.name, '概率论')
  assert.equal(result.root.parent, null)
  assert.equal(result.project.id, target.id)
  assert.deepEqual(result.project.cards, [])
  assert.equal(result.project.categories.length, 1)
  assert.equal(target.categories.length, 0)
})
