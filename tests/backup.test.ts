import assert from 'node:assert/strict'
import test from 'node:test'
import { importProjects, parseBackup } from '../src/backup.ts'
import type { Project } from '../src/model.ts'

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
