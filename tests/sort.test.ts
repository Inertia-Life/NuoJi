import assert from 'node:assert/strict'
import test from 'node:test'
import { parseBackup } from '../src/backup.ts'
import type { Card } from '../src/model.ts'
import { sortCards } from '../src/sort.ts'

function card(title: string, createdAt?: number, updatedAt?: number): Card {
  return {
    id: title,
    title,
    category: null,
    starred: false,
    front: { source: '', masks: [] },
    back: { source: '', masks: [] },
    createdAt,
    updatedAt,
  }
}

const titles = (cards: Card[]) => cards.map((item) => item.title)

test('natural Chinese heading order works both ways without changing custom order', () => {
  const headings = ['第2题', '第九题', '第10题', '第十一题', '第二十题', '第一百零二题']
  const cards = [4, 0, 2, 5, 1, 3].map((i) => card(headings[i]))
  Object.freeze(cards)
  assert.deepEqual(titles(sortCards(cards, 'title')), headings)
  assert.deepEqual(titles(sortCards(cards, 'titleDesc')), [...headings].reverse())
  assert.equal(sortCards(cards, 'custom'), cards)
})

test('multiple counters, mixed digits, larger units, and equal numeric keys', () => {
  const headings = [
    '第2章第3节',
    '第二章第〇三节',
    '第２章第十节',
    '第2章第2十1节',
    '第九章第十节',
    '第一千零八章',
    '第两万章',
    '第20001章',
    '第一亿章',
  ]
  const cards = [7, 5, 3, 0, 1, 8, 2, 6, 4].map((i) => card(headings[i]))
  assert.deepEqual(titles(sortCards(cards, 'title')), headings)
  assert.deepEqual(titles(sortCards(cards, 'titleDesc')).slice(-2), headings.slice(0, 2))
})

test('text uses Chinese collation and Latin titles sort case-insensitively', () => {
  for (const sorted of [
    ['贝叶斯', '聚类', '线性回归'],
    ['Card 2', 'card 10', 'Note 1'],
  ]) {
    const cards = [...sorted].reverse().map((title) => card(title))
    assert.deepEqual(titles(sortCards(cards, 'title')), sorted)
  }
})

test('time order is stable with ties, old cards and new edits of legacy cards', () => {
  const cards = [card('A'), card('B', 0, 5), card('C', undefined, 7), card('D', 3), card('E', 3, 4)]
  Object.freeze(cards)
  assert.deepEqual(titles(sortCards(cards, 'newest')), ['D', 'E', 'B', 'A', 'C'])
  assert.deepEqual(titles(sortCards(cards, 'oldest')), ['B', 'D', 'E', 'A', 'C'])
  assert.deepEqual(titles(sortCards(cards, 'edited')), ['C', 'B', 'E', 'D', 'A'])
  assert.deepEqual(titles(cards), ['A', 'B', 'C', 'D', 'E'])
})

test('timestamps remain optional on old backups and are checked when supplied', () => {
  const cards = [card('old'), card('new', 100, 120), card('edited', undefined, 80)]
  const toJSON = () => JSON.stringify([{ id: 'p', name: '项目', categories: [], cards }])
  const restored = parseBackup(toJSON())[0].cards
  assert.equal('createdAt' in restored[0], false)
  assert.equal(restored[1].createdAt, 100)
  assert.equal(restored[2].updatedAt, 80)
  for (const field of ['createdAt', 'updatedAt']) {
    for (const time of ['2023', null, -1, 5.5, Number.MAX_SAFE_INTEGER]) {
      cards[0] = { ...card('bad'), [field]: time }
      assert.throws(() => parseBackup(toJSON()))
    }
  }
})
