import assert from 'node:assert/strict'
import test from 'node:test'
import type { Card, Category } from '../src/model.ts'
import { moveCategory, reorderCards } from '../src/ordering.ts'

function category(id: string, parent: string | null = null): Category {
  return Object.freeze({ id, parent, name: id, color: '#8295af' })
}
const groups = [
  category('a1', 'a'),
  category('b'),
  category('a'),
  category('a11', 'a1'),
  category('c'),
  category('a2', 'a'),
  category('b1', 'b'),
]
Object.freeze(groups)
const ids = (items: { id: string }[]) => items.map((item) => item.id).join(' ')

test('category edges adopt the target parent and keep both subtrees intact', () => {
  const moved = moveCategory(groups, 'a1', 'b1', 'after')
  assert.equal(ids(moved), 'b b1 a1 a11 a a2 c')
  assert.equal(moved[2].parent, 'b')
  assert.equal(moved[3], groups[3])
  assert.equal(groups[0].parent, 'a')
  assert.equal(ids(moveCategory(groups, 'b', 'c', 'before')), 'a a1 a11 a2 b b1 c')
  assert.equal(ids(moveCategory(groups, 'c', 'a', 'after')), ids(groups))
})

test('drop inside appends a child, drop at root appends the whole branch', () => {
  const nested = moveCategory(groups, 'b', 'a', 'inside')
  assert.equal(ids(nested), 'a a1 a11 a2 b b1 c')
  assert.equal(nested[4].parent, 'a')
  assert.equal(ids(moveCategory(groups, 'a1', 'a', 'inside')), 'b b1 a a2 a1 a11 c')
  const roots = moveCategory(groups, 'a1', null, 'inside')
  assert.equal(ids(roots), 'b b1 a a2 c a1 a11')
  assert.equal(roots[5].parent, null)
})

test('cycles, missing categories and logical no-ops preserve the input reference', () => {
  for (const position of ['before', 'inside', 'after'] as const) {
    for (const target of ['a', 'a1', 'a11', 'missing']) {
      assert.equal(moveCategory(groups, 'a', target, position), groups)
    }
  }
  assert.equal(moveCategory(groups, 'x', 'b', 'inside'), groups)
  assert.equal(moveCategory(groups, 'b', 'a', 'before'), groups)
  assert.equal(moveCategory(groups, 'a2', 'a1', 'after'), groups)
  assert.equal(moveCategory(groups, 'a2', 'a', 'inside'), groups)
  assert.equal(moveCategory(groups, 'c', null, 'before'), groups)
})

const cards: Card[] = [...'abcdef'].map((id) => ({
  id,
  title: id,
  category: null,
  starred: false,
  front: { source: '', masks: [] },
  back: { source: '', masks: [] },
}))
Object.freeze(cards)

test('a multi-card selection moves as a block in original project order', () => {
  const moved = reorderCards(cards, ['e', 'b', 'e'], 'c', 'after')
  assert.equal(ids(moved), 'a c b e d f')
  assert.equal(moved[2], cards[1])
  assert.equal(moved[3], cards[4])
  assert.equal(ids(reorderCards(cards, ['f', 'a'], 'd', 'before')), 'b c a f d e')
  assert.equal(ids(reorderCards(cards, ['a'], 'f', 'after')), 'b c d e f a')
})

test('selected targets, invalid IDs and same positions leave cards untouched', () => {
  assert.equal(reorderCards(cards, ['a', 'd'], 'd', 'after'), cards)
  assert.equal(reorderCards(cards, [], 'a', 'before'), cards)
  assert.equal(reorderCards(cards, ['a', 'x'], 'd', 'before'), cards)
  assert.equal(reorderCards(cards, ['a'], 'x', 'before'), cards)
  assert.equal(reorderCards(cards, ['b', 'c'], 'd', 'before'), cards)
  assert.equal(reorderCards(cards, ['c', 'b'], 'a', 'after'), cards)
})
