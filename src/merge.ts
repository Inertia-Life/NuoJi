import type { Card, Category, Project } from './model'

type Row = { id: string }
type Face = Card['front']
const copySuffix = '（冲突副本）'
const index = <T extends Row>(rows: T[]) => new Map(rows.map((row) => [row.id, row]))

// Compare JSON records independently of property insertion order.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every((key) => Object.hasOwn(right, key) && same(left[key], right[key]))
  )
}

function mergeReview(base: Card['review'], left: Card['review'], right: Card['review']) {
  // A reset on one device must survive an unrelated content edit on the other.
  if (same(left, base)) return right
  if (same(right, base)) return left
  if (!left || !right) return left ?? right
  // Never combine a stage from one review with the due date from another.
  const newer =
    left.reviewedAt - right.reviewedAt ||
    Number(left.mastered) - Number(right.mastered) ||
    left.stage - right.stage ||
    (left.dueAt ?? 0) - (right.dueAt ?? 0)
  return newer >= 0 ? left : right
}

// Compare only IDs present in all three lists so an insertion or deletion
// doesn't disguise a reorder. Attach new runs just before their next anchor.
function order<T extends Row>(base: Map<string, T>, local: Map<string, T>, remote: Map<string, T>) {
  const common = new Set([...base.keys()].filter((id) => local.has(id) && remote.has(id)))
  const changed = (rows: Map<string, T>) =>
    !same(
      [...common],
      [...rows.keys()].filter((id) => common.has(id)),
    )
  const [primary, secondary] = !changed(local) && changed(remote) ? [remote, local] : [local, remote]
  const insertions = new Map<string, string[]>()
  let run: string[] = []
  for (const id of secondary.keys()) {
    if (!primary.has(id)) run.push(id)
    else if (run.length) {
      insertions.set(id, run)
      run = []
    }
  }
  return [...primary.keys()].flatMap((id) => [...(insertions.get(id) ?? []), id]).concat(run)
}

function duplicate(card: Card): Card {
  const clone = (side: Face) => ({
    source: side.source,
    masks: side.masks.map((mask) => ({ ...mask, id: crypto.randomUUID() })),
    ...(side.imageMasks && { imageMasks: side.imageMasks.map((m) => ({ ...m, id: crypto.randomUUID() })) }),
  })
  return {
    ...card,
    id: crypto.randomUUID(),
    title: card.title + copySuffix,
    front: clone(card.front),
    back: clone(card.back),
  }
}

// Retrying a push after a failed response can present the same conflict twice.
function alreadyCopied(cards: Card[], card: Card) {
  const equivalent = (a: Face, b: Face) =>
    a.source === b.source &&
    same(a.imageMasks?.map(({ id, ...m }) => m) ?? [], b.imageMasks?.map(({ id, ...m }) => m) ?? []) &&
    a.masks.length === b.masks.length &&
    a.masks.every((m, i) => m.start === b.masks[i].start && m.end === b.masks[i].end)
  return cards.some(
    (c) =>
      c.title === card.title + copySuffix &&
      c.category === card.category &&
      c.starred === card.starred &&
      equivalent(c.front, card.front) &&
      equivalent(c.back, card.back),
  )
}

export function mergeLibraries(
  base: Project[] | null,
  local: Project[],
  remote: Project[],
): {
  projects: Project[]
  conflicts: number
} {
  let conflicts = 0
  function rows<T extends Row>(
    before: T[],
    left: T[],
    right: T[],
    combine: (b: T | undefined, l: T, r: T) => T,
  ): T[] {
    const old = index(before),
      mine = index(left),
      theirs = index(right)
    const result: T[] = []
    for (const id of order(old, mine, theirs)) {
      const b = old.get(id),
        l = mine.get(id),
        r = theirs.get(id)
      if (!l || !r) {
        const kept = (l || r)!
        if (same(kept, b)) continue
        if (b) conflicts++ // A deletion raced with an edit. Keep the edit.
        result.push(kept)
      } else if (same(l, r) || same(b, r)) result.push(l)
      else if (same(b, l)) result.push(r)
      else result.push(combine(b, l, r))
    }
    return result
  }

  function metadata<T>(b: T | undefined, l: T, r: T): T {
    if (same(l, r) || same(r, b)) return l
    if (same(l, b)) return r
    conflicts++
    return l
  }
  function name(b: string | undefined, l: string, r: string) {
    if (l === r || r === b || l.split(' / ').includes(r)) return l
    if (l === b || r.split(' / ').includes(l)) return r
    conflicts++
    return l + ' / ' + r
  }

  function project(b: Project | undefined, l: Project, r: Project): Project {
    const copies: Card[] = []
    const cards = rows(b?.cards ?? [], l.cards, r.cards, (old, mine, theirs) => {
      let clash = false
      function field<T>(original: T | undefined, left: T, right: T): T {
        if (same(left, right) || same(original, right)) return left
        if (same(original, left)) return right
        clash = true
        return left
      }
      function face(original: Face | undefined, left: Face, right: Face): Face {
        // Offsets refer to rendered text. Never transfer masks between
        // different sources when both devices have changed this face.
        if (left.source !== right.source) return field(original, left, right)
        const masks = rows(original?.masks ?? [], left.masks, right.masks, field)
        const result: Face = { source: left.source, masks: [] }
        if (left.imageMasks || right.imageMasks)
          result.imageMasks = rows(
            original?.imageMasks ?? [],
            left.imageMasks ?? [],
            right.imageMasks ?? [],
            field,
          )
        for (const mask of masks.sort((a, b) => a.start - b.start)) {
          const prev = result.masks.at(-1)
          if (prev && prev.start === mask.start && prev.end === mask.end) continue
          if (prev && prev.end > mask.start) {
            clash = true
            return left
          }
          result.masks.push(mask)
        }
        return result
      }
      const merged: Card = {
        ...mine,
        title: field(old?.title, mine.title, theirs.title),
        starred: field(old?.starred, mine.starred, theirs.starred),
        category: field(old?.category, mine.category, theirs.category),
        front: face(old?.front, mine.front, theirs.front),
        back: face(old?.back, mine.back, theirs.back),
      }
      const review = mergeReview(old?.review, mine.review, theirs.review)
      if (review) merged.review = review
      else delete merged.review
      if (theirs.createdAt !== undefined)
        merged.createdAt = Math.min(mine.createdAt ?? theirs.createdAt, theirs.createdAt)
      if (theirs.updatedAt !== undefined)
        merged.updatedAt = Math.max(mine.updatedAt ?? theirs.updatedAt, theirs.updatedAt)
      if (clash) {
        if (alreadyCopied(l.cards, theirs)) return merged
        if (alreadyCopied(r.cards, mine)) {
          const kept = { ...theirs }
          if (review) kept.review = review
          else delete kept.review
          return kept
        }
        copies.push(duplicate(theirs))
        conflicts++
      }
      return merged
    })
    const categories = rows(b?.categories ?? [], l.categories, r.categories, (old, mine, theirs) => ({
      ...mine,
      name: name(old?.name, mine.name, theirs.name),
      color: metadata(old?.color, mine.color, theirs.color),
      parent: metadata(old?.parent, mine.parent, theirs.parent),
    }))
    const all = cards.concat(copies)
    // A new card or child can still refer to a concurrently deleted folder.
    // Bring back only its missing ancestors, preserving the full path.
    const available = index([...l.categories, ...r.categories])
    const tree = index(categories.map((c) => ({ ...c })))
    function restore(id: string | null) {
      if (id === null || tree.has(id)) return
      const folder = available.get(id)
      if (folder) {
        tree.set(id, { ...folder })
        conflicts++
      }
    }
    for (const card of all) restore(card.category)
    for (const category of tree.values()) restore(category.parent)

    // Concurrent legal moves can form a cycle. Break just the closing edge.
    const resolved = new Set<string>()
    for (const start of tree.values()) {
      const path = new Set<string>()
      let node: Category | undefined = start
      while (node && !resolved.has(node.id)) {
        path.add(node.id)
        if (node.parent === null) break
        if (path.has(node.parent)) {
          node.parent = null
          conflicts++
          break
        }
        node = tree.get(node.parent)
      }
      for (const id of path) resolved.add(id)
    }
    const reviewDays = metadata(b?.reviewDays, l.reviewDays, r.reviewDays)
    return {
      id: l.id,
      name: name(b?.name, l.name, r.name),
      categories: [...tree.values()],
      cards: all,
      ...(reviewDays && { reviewDays }),
    }
  }

  const projects = rows(base ?? [], local, remote, project)
  // A move across projects can race an edit in the original project or a
  // different move. Preserve both results without duplicating IDs in the library.
  const seen = new Set<string>()
  for (const [i, p] of projects.entries()) {
    const cards = p.cards.map((card) => {
      if (seen.has(card.id)) {
        conflicts++
        return duplicate(card)
      }
      seen.add(card.id)
      return card
    })
    if (cards.some((c, j) => c !== p.cards[j])) projects[i] = { ...p, cards }
  }
  // Each device may have deleted the other device's last remaining project.
  if (!projects.length && local.length) {
    projects.push(local[0])
    conflicts++
  }
  return { projects, conflicts }
}
