import type { Category, Card } from './model'

export function moveCategory(
  categories: Category[],
  source: string,
  target: string | null,
  position: 'before' | 'inside' | 'after',
): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const moving = byId.get(source)
  const anchor = target === null ? undefined : byId.get(target)
  if (!moving || source === target || (target !== null && !anchor) || byId.size !== categories.length) {
    return categories
  }

  // The input only encodes order among siblings. A child may precede its parent.
  const children = new Map<string | null, Category[]>()
  const siblings = (parent: string | null) => {
    if (!children.has(parent)) children.set(parent, [])
    return children.get(parent)!
  }
  for (const category of categories) siblings(category.parent).push(category)

  const old = siblings(moving.parent)
  const from = old.indexOf(moving)
  old.splice(from, 1)
  const parent = position === 'inside' ? target : (anchor?.parent ?? null)
  const next = siblings(parent)
  const to =
    !anchor || position === 'inside' ? next.length : next.indexOf(anchor) + Number(position === 'after')
  if (old === next && from === to) return categories
  next.splice(to, 0, old === next ? moving : { ...moving, parent })

  // With unique IDs, moving a node under its own subtree creates a cycle
  // disconnected from the roots. Reject any move that loses reachable nodes.
  const ordered: Category[] = []
  const pending = siblings(null).reverse()
  while (pending.length) {
    const node = pending.pop()!
    ordered.push(node)
    const branch = children.get(node.id)
    if (branch) for (let i = branch.length - 1; i >= 0; i--) pending.push(branch[i])
  }
  return ordered.length === categories.length ? ordered : categories
}

export function reorderCards(
  cards: Card[],
  ids: string[],
  target: string,
  position: 'before' | 'after',
): Card[] {
  const selection = new Set(ids)
  if (!selection.size || selection.has(target)) return cards
  const moved: Card[] = []
  const rest: Card[] = []
  for (const card of cards) (selection.has(card.id) ? moved : rest).push(card)
  const at = rest.findIndex((card) => card.id === target)
  if (at < 0 || moved.length !== selection.size) return cards
  const to = at + Number(position === 'after')
  const ordered = rest.slice(0, to).concat(moved, rest.slice(to))
  return ordered.every((card, i) => card === cards[i]) ? cards : ordered
}
