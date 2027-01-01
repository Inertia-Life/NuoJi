import assert from 'node:assert/strict'
import test from 'node:test'
import { rebaseMasks } from '../src/rebase.ts'

function at(text: string, part: string, id: string, from = 0) {
  const start = text.indexOf(part, from)
  assert.notEqual(start, -1)
  return { start, end: start + part.length, id }
}

test('independent insertions, deletions, repeated terms and UTF-16 shifts', () => {
  const before = '甲：🐈 猫，乙：🐈 猫，丙：🐕 狗'
  const after = '新甲：🐈 猫，乙🐈 猫，丙：🐕 大狗！'
  const locate = (s: string) => [at(s, '🐈 猫', 'a'), at(s, '🐈 猫', 'b', s.indexOf('乙')), at(s, '狗', 'c')]
  const originals = locate(before).map((m) => Object.freeze(m))
  assert.deepEqual(rebaseMasks(before, after, Object.freeze(originals)), locate(after))
})

test('boundary insertions stay out, internal edits stay in', () => {
  const before = '内容为机器学习。'
  const mask = at(before, '机器学习', '1')
  for (const [after, expected] of [
    ['内容为「机器学习」！', '机器学习'],
    ['内容为机器自主学习。', '机器自主学习'],
    ['内容为机械学习。', '机械学习'],
    ['内容为深度学习。', '深度学习'],
    ['内容为机器学。', '机器学'],
  ]) {
    assert.deepEqual(rebaseMasks(before, after, [mask]), [at(after, expected, '1')])
  }
})

test('similar deleted paragraphs do not donate masks to the retained one', () => {
  const before = '概念\n求解：先验概率\n求解：后验概率\n结论'
  const masks = [at(before, '求解', 'a'), at(before, '求解', 'b', before.lastIndexOf('求解'))]
  for (const [after, id] of [
    ['概念\n求解：后验概率\n结论', 'b'],
    ['概念\n求解：先验概率\n结论', 'a'],
  ]) {
    assert.deepEqual(rebaseMasks(before, after, masks), [at(after, '求解', id)])
  }
})

test('several table cells and a multi-line mask', () => {
  const before = '分类\n回归\n连续值\n决策树\n支持向量机'
  const after = '标题\n分类\n线性回归\n连续值\n决策树\n尾注'
  const locate = (s: string) => [at(s, '分类', 'a'), at(s, '回归\n连续值', 'b'), at(s, '决策树', 'c')]
  assert.deepEqual(
    rebaseMasks(before, after, [...locate(before), at(before, '支持向量机', 'd')]),
    locate(after),
  )
})

test('empty states, untouched text and deleted ranges', () => {
  const before = '解：答案。'
  const masks = [at(before, '答案', 'a')]
  for (const after of ['', '解：。', '解：未知。']) assert.deepEqual(rebaseMasks(before, after, masks), [])
  assert.deepEqual(rebaseMasks(before, before, masks), masks)
  assert.deepEqual(rebaseMasks(before, 'abc', []), [])
})

test('large changes keep intact regions without quadratic work', () => {
  const before = '序章\n' + '甲'.repeat(100_000) + '\n结果'
  const after = '序章\n' + '乙'.repeat(98_000) + '\n结果'
  const locate = (s: string) => [at(s, '序章', 'a'), at(s, '结果', 'b')]
  assert.deepEqual(rebaseMasks(before, after, locate(before)), locate(after))
  const answer = '贝叶斯公式'
  const expanded = '补充内容'.repeat(5_000) + answer + '。'
  assert.deepEqual(rebaseMasks(answer, expanded, [at(answer, answer, 'a')]), [at(expanded, answer, 'a')])
  assert.deepEqual(rebaseMasks(expanded, answer, [at(expanded, answer, 'a')]), [at(answer, answer, 'a')])
})
