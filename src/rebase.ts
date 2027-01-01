export type Span = { start: number; end: number }

type Match = { a: number; b: number; size: number }
type Trail = Match & { previous?: Trail }

// Keep only matching runs in a bounded Myers diff. Even when a large rewrite
// exhausts the budget, the identical prefix and suffix are still usable.
function matches(a: string | string[], b: string | string[], budget: { left: number }): Match[] {
  let head = 0,
    xEnd = a.length,
    yEnd = b.length
  while (head < xEnd && head < yEnd && a[head] === b[head]) head++
  while (xEnd > head && yEnd > head && a[xEnd - 1] === b[yEnd - 1]) {
    xEnd--
    yEnd--
  }
  const runs: Match[] = []
  if (head) runs.push({ a: 0, b: 0, size: head })

  const limit = 384
  if (typeof a === 'string' && typeof b === 'string' && Math.abs(xEnd - yEnd) > limit) {
    // A large paste around intact text does not need a full edit script.
    const shorter = xEnd < yEnd ? a.slice(head, xEnd) : b.slice(head, yEnd)
    const longer = xEnd < yEnd ? b.slice(head, yEnd) : a.slice(head, xEnd)
    const at = shorter ? longer.indexOf(shorter) : -1
    if (at >= 0 && at === longer.lastIndexOf(shorter)) {
      runs.push({ a: head + (xEnd > yEnd ? at : 0), b: head + (yEnd > xEnd ? at : 0), size: shorter.length })
    }
  } else if (head < xEnd && head < yEnd && Math.abs(xEnd - yEnd) <= limit) {
    const front = new Map<number, { x: number; trail?: Trail }>()
    front.set(0, { x: head })
    search: for (let d = 1; d <= limit; d++) {
      for (let k = -d; k <= d; k += 2) {
        if (--budget.left < 0) break search
        const l = front.get(k - 1),
          r = front.get(k + 1)
        const del = k === d || (k !== -d && l!.x >= r!.x)
        let { x, trail } = (del ? l : r)!
        if (del) x++
        const start = x
        while (x < xEnd && x - k < yEnd && a[x] === b[x - k]) {
          if (--budget.left < 0) break search
          x++
        }
        if (x > start) trail = { a: start, b: start - k, size: x - start, previous: trail }
        if (x === xEnd && x - k === yEnd) {
          const middle: Match[] = []
          for (let t = trail; t; t = t.previous) middle.push(t)
          runs.push(...middle.reverse())
          break search
        }
        front.set(k, { x, trail })
      }
    }
  }
  if (xEnd < a.length) runs.push({ a: xEnd, b: yEnd, size: a.length - xEnd })
  return runs
}

// Anchor unchanged paragraphs and table cells first. Otherwise a common
// prefix in two similar rows can steal a mask from a row that was deleted.
function anchors(before: string, after: string): Match[] {
  const budget = { left: 500_000 }
  const oldLines = before.split('\n'),
    newLines = after.split('\n')
  const lines = matches(oldLines, newLines, budget)
  lines.push({ a: oldLines.length, b: newLines.length, size: 0 })
  const result: Match[] = []
  let i = 0,
    j = 0,
    x = 0,
    y = 0
  for (const line of lines) {
    const from = x,
      to = y
    while (i < line.a) x += oldLines[i++].length + 1
    while (j < line.b) y += newLines[j++].length + 1
    if (from < x && to < y) {
      for (const m of matches(before.slice(from, x), after.slice(to, y), budget)) {
        result.push({ a: from + m.a, b: to + m.b, size: m.size })
      }
    }
    if (line.size) {
      let size = 0
      while (i < line.a + line.size) size += oldLines[i++].length + 1
      result.push({ a: x, b: y, size: Math.min(size, before.length - x, after.length - y) })
      j += line.size
      x += size
      y += size
    }
  }
  return result
}

/** Move half-open UTF-16 ranges, excluding insertions at either boundary. */
export function rebaseMasks<T extends Span>(before: string, after: string, masks: readonly T[]): T[] {
  if (!masks.length || !before || !after) return []
  if (before === after) return masks.map((m) => ({ ...m }))

  const runs = anchors(before, after)
  const result: T[] = []
  let i = 0
  for (const mask of [...masks].sort((a, b) => a.start - b.start)) {
    const { start, end } = mask
    while (i < runs.length && runs[i].a + runs[i].size <= start) i++
    let j = i,
      kept = 0
    while (j < runs.length && runs[j].a < end) {
      const run = runs[j++]
      kept += Math.min(end, run.a + run.size) - Math.max(start, run.a)
    }
    if (!kept || kept * 2 < end - start) continue
    const first = runs[i],
      last = runs[j - 1]
    let left = first.b + Math.max(0, start - first.a)
    let right = last.b + Math.min(last.size, end - last.a)

    // Include a small replacement at an edge only when its entire old
    // extent belonged to the mask. A pure adjacent insertion stays outside.
    const prev = runs[i - 1],
      next = runs[j]
    if (start < first.a && start === (prev ? prev.a + prev.size : 0)) {
      const p = prev ? prev.b + prev.size : 0
      if (!after.slice(p, left).includes('\n')) left = p
    }
    if (end > last.a + last.size && end === (next?.a ?? before.length)) {
      const p = next?.b ?? after.length
      if (!after.slice(right, p).includes('\n')) right = p
    }
    if (right - left > 3 * (end - start) + 8 || !after.slice(left, right).trim()) continue
    if (/[\uDC00-\uDFFF]/.test(after[left]) || /[\uD800-\uDBFF]/.test(after[right - 1])) continue
    result.push({ ...mask, start: left, end: right })
  }
  return result
}
