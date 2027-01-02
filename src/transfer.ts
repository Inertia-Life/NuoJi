import type { Project } from './model'

export function transferCards(
  projects: Project[],
  sourceId: string,
  ids: string[],
  targetId: string,
  category: string | null,
  copy: boolean,
) {
  const source = projects.find((p) => p.id === sourceId)
  const target = projects.find((p) => p.id === targetId)
  if (!source || !target || (category !== null && !target.categories.some((c) => c.id === category)))
    throw new Error('目标项目或分类不存在')
  const selected = new Set(ids)
  const cards = source.cards.filter((c) => selected.has(c.id))
  if (!cards.length || cards.length !== selected.size) throw new Error('所选卡片已发生变化，请重新选择')
  const sameProject = sourceId === targetId
  const incoming = cards.map((original) => {
    if (!copy) return { ...original, category }
    const card = structuredClone(original)
    card.id = crypto.randomUUID()
    card.category = category
    if (sameProject && category === original.category) card.title += ' · 副本'
    for (const face of [card.front, card.back]) {
      for (const mask of [...face.masks, ...(face.imageMasks ?? [])]) mask.id = crypto.randomUUID()
    }
    return card
  })
  const next = projects.map((p) => {
    if (p.id === targetId) {
      if (sameProject && !copy)
        return { ...p, cards: p.cards.map((c) => (selected.has(c.id) ? { ...c, category } : c)) }
      return { ...p, cards: [...p.cards, ...incoming] }
    }
    if (!copy && p.id === sourceId) return { ...p, cards: p.cards.filter((c) => !selected.has(c.id)) }
    return p
  })
  return { next, firstCardId: incoming[0].id, count: incoming.length }
}
