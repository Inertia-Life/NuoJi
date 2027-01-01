import type { Card } from './model'

export type SortMode = 'custom' | 'newest' | 'oldest' | 'edited' | 'title' | 'titleDesc'

const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const units: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000, 亿: 100000000 }

// Keep digit strings (〇二, 02) intact for numeric collation. For numbers with
// units, accumulate each section up to 万 or 亿 before adding the next one.
function numeral(token: string): string {
  const digits = token.replace(/[零〇一二两三四五六七八九]/g, (ch) =>
    String(ch === '〇' ? 0 : ch === '两' ? 2 : '零一二三四五六七八九'.indexOf(ch)),
  )
  if (!/[十百千万亿]/.test(digits)) return digits
  let total = 0,
    section = 0,
    n = 0
  for (const ch of digits) {
    const unit = units[ch]
    if (!unit) {
      n = n * 10 + Number(ch)
      continue
    }
    if (unit < 10000) section += (n || 1) * unit
    else {
      if (unit === 10000) total += (section + n || 1) * unit
      else total = (total + section + n || 1) * unit
      section = 0
    }
    n = 0
  }
  const value = total + section + n
  return Number.isSafeInteger(value) ? String(value) : token
}

export function sortCards(cards: Card[], mode: SortMode): Card[] {
  if (mode === 'custom' || cards.length < 2) return cards
  if (mode === 'title' || mode === 'titleDesc') {
    const direction = mode === 'title' ? 1 : -1
    return cards
      .map((card) => ({
        card,
        key: card.title
          .trim()
          .normalize('NFKC')
          .replace(/[0-9零〇一二两三四五六七八九十百千万亿]+/g, numeral),
      }))
      .sort((a, b) => direction * collator.compare(a.key, b.key))
      .map((item) => item.card)
  }

  const time = (card: Card) => (mode === 'edited' ? (card.updatedAt ?? card.createdAt) : card.createdAt)
  const direction = mode === 'oldest' ? 1 : -1
  return [...cards].sort((a, b) => {
    const left = time(a),
      right = time(b)
    // Keep undated legacy cards together in their original project order.
    if (left === undefined || right === undefined)
      return Number(left === undefined) - Number(right === undefined)
    return direction * (left - right)
  })
}
