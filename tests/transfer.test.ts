import assert from 'node:assert/strict'
import test from 'node:test'
import { transferCards } from '../src/transfer.ts'
import { parseBackup } from '../src/backup.ts'
import type { Project } from '../src/model.ts'

const projects: Project[] = [
  {
    id: 'p',
    name: '原项目',
    categories: [],
    cards: ['a', 'b', 'c'].map((id) => ({
      id,
      title: id,
      category: null,
      starred: true,
      review: { stage: 3, reviewedAt: 1, dueAt: 100, mastered: false },
      front: {
        source: '内容![题](data:image/png;base64,AA==)',
        masks: [{ id: id + 'm', start: 0, end: 1 }],
        imageMasks: [{ image: 'key', id: id + 'pic', x: 0.1, y: 0.2, width: 0.3, height: 0.4 }],
      },
      back: { source: '答案', masks: [{ id: id + 'n', start: 0, end: 1 }] },
    })),
  },
  {
    id: 'q',
    name: '新项目',
    categories: [{ id: 'k', name: '复习', parent: null, color: '#138462' }],
    cards: [],
  },
]
test('Batch copy preserves progress, image regions and both faces while giving copies independent IDs', () => {
  const { next, firstCardId, count } = transferCards(projects, 'p', ['c', 'a', 'c'], 'q', 'k', true)
  assert.deepEqual(parseBackup(JSON.stringify(next)), next)
  assert.equal(count, 2)
  const [a, c] = next[1].cards
  assert.equal(a.id, firstCardId)
  assert.equal(c.title, 'c')
  assert.equal(a.category, 'k')
  assert.deepEqual(a.review, projects[0].cards[0].review)
  assert.notEqual(a.review, projects[0].cards[0].review)
  assert.equal(a.front.imageMasks![0].image, 'key')
  assert.equal(next[0].cards.length, 3)
  const same = transferCards(projects, 'p', ['b'], 'p', null, true)
  assert.match(same.next[0].cards.at(-1)!.title, /副本/)
})
test('Cross-project batch move keeps IDs and rejects stale destinations and card IDs', () => {
  const { next } = transferCards(projects, 'p', ['b', 'a'], 'q', 'k', false)
  assert.deepEqual(parseBackup(JSON.stringify(next)), next)
  assert.deepEqual(
    next[0].cards.map((c) => c.id),
    ['c'],
  )
  assert.deepEqual(
    next[1].cards.map((c) => c.id),
    ['a', 'b'],
  )
  assert.equal(next[1].cards[0].back.masks[0].id, 'an')
  assert.throws(() => transferCards(projects, 'p', ['a'], 'q', 'missing', false))
  assert.throws(() => transferCards(projects, 'p', ['a', 'missing'], 'q', 'k', false))
  assert.equal(projects[0].cards.length, 3)
})
