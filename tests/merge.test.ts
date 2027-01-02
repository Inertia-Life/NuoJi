import assert from 'node:assert/strict'
import test from 'node:test'
import { parseBackup } from '../src/backup.ts'
import { mergeLibraries } from '../src/merge.ts'
import { resetReview } from '../src/review.ts'
import type { Project, Category, Card } from '../src/model.ts'

const card = (id: string, category: string | null = null): Card => ({
  id,
  title: id,
  category,
  starred: false,
  front: { source: '0123456789', masks: [] },
  back: { source: 'answer', masks: [] },
})
const category = (id: string, parent: string | null = null): Category => ({
  id,
  name: id,
  color: '#abcdff',
  parent,
})
const empty = (id: string): Project => ({ id, name: id, categories: [], cards: [] })
const sample = (): Project[] => [
  {
    ...empty('project'),
    categories: [category('root'), category('child', 'root'), category('other')],
    cards: [card('A', 'child'), card('B'), card('C')],
  },
]
const ids = (rows: { id: string }[]) => rows.map((r) => r.id)

test('a cross-project move racing a review edit retains both without duplicate IDs', () => {
  const base = sample()
  base.push(empty('target'))
  const a = structuredClone(base),
    b = structuredClone(base)
  const moved = a[0].cards.shift()!
  a[1].cards.push({ ...moved, category: null })
  b[0].cards[0].review = { stage: 1, reviewedAt: 100, dueAt: 101, mastered: false }
  const { projects, conflicts } = merge(base, a, b)
  assert.ok(conflicts)
  assert.equal(projects[1].cards.length, 1)
  assert.equal(projects[0].cards[0].review?.stage, 1)
})

test('concurrent image rectangles and text masks merge; conflict copies retain regions with distinct ids', () => {
  const base = sample()
  base[0].cards[0].front.source += '![图](data:image/png;base64,AA==)'
  const left = structuredClone(base),
    right = structuredClone(base)
  const rect = { id: 'a', image: '100-1-2-0', x: 0, y: 0, width: 0.25, height: 0.5 }
  left[0].cards[0].front.imageMasks = [rect]
  right[0].cards[0].front.imageMasks = [{ ...rect, id: 'b', x: 0.5 }]
  right[0].cards[0].front.masks = [{ id: 't', start: 0, end: 2 }]
  const both = merge(base, left, right)
  const face = both.projects[0].cards[0].front
  assert.deepEqual(ids(face.imageMasks!), ['a', 'b'])
  assert.equal(face.masks.length, 1)
  left[0].cards[0].front.source += ' changed'
  const conflict = merge(base, left, right)
  const copy = conflict.projects[0].cards.at(-1)!.front
  assert.notEqual(copy.imageMasks![0].id, 'b')
  assert.equal(copy.imageMasks![0].x, 0.5)
})

function merge(base: Project[] | null, local: Project[], remote: Project[]) {
  const before = JSON.stringify([base, local, remote])
  const result = mergeLibraries(base, local, remote)
  assert.equal(JSON.stringify([base, local, remote]), before)
  assert.deepEqual(parseBackup(JSON.stringify(result.projects)), result.projects)
  return result
}

test('first synchronization unions IDs without duplicating shared entries or repeating the upload', () => {
  const left = sample(),
    right = sample()
  left.push(empty('one'))
  right.push(empty('two'))
  left[0].cards.unshift(card('L'))
  right[0].cards.push(card('R'))
  const { projects, conflicts } = merge(null, left, right)
  assert.equal(conflicts, 0)
  assert.deepEqual(ids(projects), ['project', 'one', 'two'])
  assert.deepEqual(ids(projects[0].cards), ['L', 'A', 'B', 'C', 'R'])
  assert.deepEqual(merge(null, projects, right), { projects, conflicts: 0 })
})

test('different faces and independent fields merge along with the newest edit time', () => {
  const left = sample(),
    right = sample()
  const a = left[0].cards[0],
    b = right[0].cards[0]
  a.front.source = 'question'
  a.starred = true
  a.updatedAt = 10
  b.back.source = 'solution'
  b.category = 'other'
  b.updatedAt = 20
  left[0].categories[1].name = 'nested'
  right[0].categories[1].parent = 'other'
  const { projects, conflicts } = merge(sample(), left, right)
  assert.equal(conflicts, 0)
  assert.deepEqual(projects[0].cards[0], { ...a, back: b.back, category: 'other', updatedAt: 20 })
  assert.deepEqual(projects[0].categories[1], { ...left[0].categories[1], parent: 'other' })
  assert.deepEqual(merge(sample(), right, left).projects, projects)
})

test('the most recent review wins independently of edit times, masks and project intervals', () => {
  const base = sample()
  base[0].reviewDays = [1, 2, 3]
  base[0].cards[0].review = { stage: 1, reviewedAt: 60, dueAt: 80, mastered: false }
  const left = structuredClone(base),
    right = structuredClone(base)
  left[0].reviewDays = [1, 3, 5]
  left[0].cards[0].review = { stage: 3, reviewedAt: 100, dueAt: 350, mastered: false }
  left[0].cards[0].title = '新标题'
  left[0].cards[0].updatedAt = 400
  right[0].cards[0].review = { stage: 2, reviewedAt: 150, dueAt: 300, mastered: false }
  right[0].cards[0].updatedAt = 150
  right[0].cards[0].front.masks.push({ id: 'm', start: 0, end: 1 })
  const result = merge(base, left, right)
  assert.equal(result.conflicts, 0)
  assert.deepEqual(result.projects[0].reviewDays, [1, 3, 5])
  const card = result.projects[0].cards[0]
  assert.deepEqual(card.review, right[0].cards[0].review)
  assert.equal(card.updatedAt, 400)
  assert.equal(card.title, '新标题')
  assert.equal(card.front.masks.length, 1)
  assert.deepEqual(merge(base, right, left), result)
})

test('a dated reset beats an older offline grade but a later retry starts a new schedule', () => {
  const base = sample()
  base[0].cards[0].review = { stage: 2, reviewedAt: 50, dueAt: 100, mastered: false }
  const phone = structuredClone(base),
    desktop = structuredClone(base)
  phone[0].cards[0].review = resetReview(200)
  desktop[0].cards[0].review = { stage: 3, reviewedAt: 150, dueAt: 450, mastered: false }
  desktop[0].cards[0].title = '改过的题目'
  const result = merge(base, phone, desktop)
  assert.deepEqual(result.projects[0].cards[0].review, resetReview(200))
  assert.equal(result.projects[0].cards[0].title, '改过的题目')
  assert.deepEqual(merge(base, desktop, phone), result)
  desktop[0].cards[0].review = { stage: 1, reviewedAt: 250, dueAt: 350, mastered: false }
  assert.deepEqual(merge(base, phone, desktop).projects[0].cards[0].review, desktop[0].cards[0].review)
})

test('a one-sided review reset propagates along with unrelated edits, and tied reviews converge', () => {
  const base = sample()
  base[0].cards[0].review = { stage: 2, reviewedAt: 60, dueAt: 80, mastered: false }
  const left = structuredClone(base),
    right = structuredClone(base)
  delete left[0].cards[0].review
  right[0].cards[0].starred = true
  const result = merge(base, left, right)
  assert.equal(result.projects[0].cards[0].review, undefined)
  assert.equal(result.projects[0].cards[0].starred, true)
  assert.deepEqual(merge(base, right, left), result)
  left[0].cards[0].review = { stage: 3, reviewedAt: 100, dueAt: 150, mastered: false }
  right[0].cards[0].review = { stage: 2, reviewedAt: 100, dueAt: null, mastered: true }
  assert.equal(merge(base, left, right).projects[0].cards[0].review?.mastered, true)
  assert.deepEqual(merge(base, right, left), merge(base, left, right))
})

test('one-sided reorder is preserved alongside independent additions, edits and deletions', () => {
  const left = sample(),
    right = sample()
  left[0].cards[0].title = 'changed'
  left[0].cards.splice(1, 1, card('extra'))
  right[0].cards.reverse()
  right[0].categories.reverse()
  right[0].cards.unshift(card('new'))
  const { projects, conflicts } = merge(sample(), left, right)
  assert.equal(conflicts, 0)
  assert.deepEqual(ids(projects[0].cards), ['new', 'extra', 'C', 'A'])
  assert.deepEqual(ids(projects[0].categories), ['other', 'child', 'root'])
  assert.equal(projects[0].cards.at(-1)?.title, 'changed')
})

test('non-overlapping masks combine, removed masks stay deleted and equal new ranges collapse', () => {
  const base = sample()
  base[0].cards[0].front.masks.push({ id: 'old', start: 0, end: 1 })
  const left = structuredClone(base),
    right = structuredClone(base)
  left[0].cards[0].front.masks = [
    { id: 'middle', start: 3, end: 5 },
    { id: 'tail-L', start: 8, end: 9 },
  ]
  right[0].cards[0].front.masks.push({ id: 'early', start: 1, end: 3 }, { id: 'tail-R', start: 8, end: 9 })
  const { projects, conflicts } = merge(base, left, right)
  assert.equal(conflicts, 0)
  assert.deepEqual(ids(projects[0].cards[0].front.masks), ['early', 'middle', 'tail-L'])
  assert.deepEqual(merge(base, projects, right).projects, projects)
})

test('same-face conflicts preserve both versions with unique mask IDs, including retried syncs', () => {
  const base = sample()
  base[0].cards[0].back.masks.push({ id: 'cover', start: 0, end: 3 })
  const left = structuredClone(base),
    right = structuredClone(base)
  left[0].cards[0].front.source = 'local'
  right[0].cards[0].front.source = 'remote'
  const { projects, conflicts } = merge(base, left, right)
  const copy = projects[0].cards.at(-1)!
  assert.equal(conflicts, 1)
  assert.equal(projects[0].cards[0].front.source, 'local')
  assert.equal(copy.front.source, 'remote')
  assert.equal(copy.title, 'A（冲突副本）')
  assert.notEqual(copy.id, 'A')
  assert.notEqual(copy.back.masks[0].id, 'cover')
  assert.deepEqual(merge(base, projects, right), { projects, conflicts: 0 })
  assert.deepEqual(merge(base, right, projects), { projects, conflicts: 0 })
  assert.deepEqual(merge(projects, projects, projects), { projects, conflicts: 0 })
})

test('overlapping masks and incompatible source edits never attach an answer at the wrong offset', () => {
  const left = sample(),
    right = sample()
  left[0].cards[0].front.masks = [{ id: 'a', start: 1, end: 4 }]
  right[0].cards[0].front.masks = [{ id: 'b', start: 2, end: 5 }]
  left[0].cards[1].front.source = 'changed'
  right[0].cards[1].front.masks = [{ id: 'c', start: 2, end: 5 }]
  const { projects, conflicts } = merge(sample(), left, right)
  assert.equal(conflicts, 2)
  assert.deepEqual(projects[0].cards.slice(0, 2), left[0].cards.slice(0, 2))
  assert.deepEqual(
    projects[0].cards.slice(3).map((c) => c.front.masks[0].start),
    [2, 2],
  )
})

test('edits beat concurrent deletions, while one-sided deletions propagate', () => {
  const base = [...sample(), empty('gone'), empty('edited')]
  const left = sample(),
    right = structuredClone(base)
  left[0].cards = []
  right[0].cards[0].title = 'keep'
  right[2].name = 'changed'
  const { projects, conflicts } = merge(base, left, right)
  assert.equal(conflicts, 2)
  assert.deepEqual(ids(projects), ['project', 'edited'])
  assert.deepEqual(ids(projects[0].cards), ['A'])
  assert.equal(projects[0].cards[0].title, 'keep')
  assert.equal(projects[1].name, 'changed')
})

test('concurrently added cards recover a removed category path without reviving deleted cards', () => {
  const left = sample(),
    right = sample()
  left[0].categories.splice(0, 2)
  left[0].cards.shift()
  right[0].cards.push(card('added', 'child'))
  const { projects } = merge(sample(), left, right)
  assert.deepEqual(ids(projects[0].cards), ['B', 'C', 'added'])
  assert.equal(projects[0].categories.find((c) => c.id === 'child')?.parent, 'root')
  assert.equal(projects[0].cards.at(-1)?.category, 'child')
})

test('opposite folder moves cannot create a cycle, and both new project names are retained', () => {
  const left = sample(),
    right = sample()
  left[0].categories[0].parent = 'other'
  right[0].categories[2].parent = 'child'
  left[0].name = '数学'
  right[0].name = '期末复习'
  const { projects, conflicts } = merge(sample(), left, right)
  assert.equal(conflicts, 2)
  assert.equal(projects[0].categories.length, 3)
  assert.equal(projects[0].categories.filter((c) => c.parent === null).length, 1)
  assert.equal(projects[0].name, '数学 / 期末复习')
})

test('cross-deleting the last projects leaves a usable library', () => {
  const base = [empty('first'), empty('second')]
  const result = merge(base, [base[0]], [base[1]])
  assert.equal(result.projects.length, 1)
  assert.equal(result.conflicts, 1)
})
