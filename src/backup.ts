import type { Card, Project } from './model'

function uniqueTitles(cards: Card[]) {
  const map = new Map<string, Card | null>()
  for (const card of cards) {
    const title = card.title.trim()
    if (title && title !== '未命名卡片') map.set(title, map.has(title) ? null : card)
  }
  return map
}

// Resolve exact identities before considering a one-to-one title match.
export function projectUpdate(source: Project, target: Project, library: Project[]) {
  const oldIds = new Map(target.cards.map((c) => [c.id, c]))
  const newIds = new Set(source.cards.map((c) => c.id))
  const oldTitles = uniqueTitles(target.cards)
  const newTitles = uniqueTitles(source.cards)
  const used = new Set([target.id])
  for (const p of library) {
    if (p.id === target.id) continue
    used.add(p.id)
    for (const c of p.categories) used.add(c.id)
    for (const c of p.cards) {
      used.add(c.id)
      for (const face of [c.front, c.back]) {
        for (const m of [...face.masks, ...(face.imageMasks ?? [])]) used.add(m.id)
      }
    }
  }
  const claim = (id: string) => {
    while (used.has(id)) id = crypto.randomUUID()
    used.add(id)
    return id
  }
  const project = structuredClone(source)
  project.id = target.id
  if (target.reviewDays) project.reviewDays = [...target.reviewDays]
  let matched = 0,
    carried = 0
  for (const card of project.cards) {
    const title = card.title.trim()
    const byTitle = newTitles.get(title) && oldTitles.get(title)
    const prev = oldIds.get(card.id) ?? (byTitle && !newIds.has(byTitle.id) ? byTitle : undefined)
    if (prev) {
      matched++
      if (prev.review && (!card.review || prev.review.reviewedAt >= card.review.reviewedAt)) {
        card.review = { ...prev.review }
        carried++
      }
    }
    card.id = claim(prev?.id ?? card.id)
  }
  const ids = new Map(project.categories.map((c) => [c.id, claim(c.id)]))
  for (const c of project.categories) {
    c.id = ids.get(c.id)!
    if (c.parent !== null) c.parent = ids.get(c.parent)!
  }
  for (const c of project.cards) {
    if (c.category !== null) c.category = ids.get(c.category)!
    for (const face of [c.front, c.back]) {
      for (const m of [...face.masks, ...(face.imageMasks ?? [])]) m.id = claim(m.id)
    }
  }
  return {
    project,
    matched,
    carried,
    added: project.cards.length - matched,
    removed: target.cards.length - matched,
  }
}

function check(value: unknown): asserts value {
  if (!value) throw new Error('备份内容无效，请检查文件格式和数据完整性。')
}

function nonempty(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
}

function timestamp(time: number) {
  return Number.isSafeInteger(time) && time >= 0 && time <= 8_640_000_000_000_000
}

export function parseBackup(raw: string): Project[] {
  const projects: Project[] = JSON.parse(raw)
  check(Array.isArray(projects) && projects.length)
  const ids = new Set<string>()
  function claim(id: string) {
    check(nonempty(id) && !ids.has(id))
    ids.add(id)
  }

  for (const project of projects) {
    check(
      project && nonempty(project.name) && Array.isArray(project.categories) && Array.isArray(project.cards),
    )
    claim(project.id)
    const days = project.reviewDays
    if (days !== undefined) {
      check(Array.isArray(days) && days.length > 0 && days.length <= 15)
      check(days.every((n) => Number.isInteger(n) && n >= 1 && n <= 3650))
    }
    const parents = new Map<string, string | null>()
    for (const category of project.categories) {
      check(category && nonempty(category.name))
      check(typeof category.color === 'string' && /^#[0-9a-f]{6}$/i.test(category.color))
      claim(category.id)
      parents.set(category.id, category.parent)
    }

    // Resolve each parent chain once, allowing children to precede parents.
    const resolved = new Set<string>()
    for (const id of parents.keys()) {
      const path = new Set<string>()
      let key: string | null = id
      while (key !== null && !resolved.has(key)) {
        check(parents.has(key) && !path.has(key))
        path.add(key)
        key = parents.get(key)!
      }
      for (const item of path) resolved.add(item)
    }

    for (const card of project.cards) {
      check(card && typeof card.title === 'string' && typeof card.starred === 'boolean')
      check(card.category === null || parents.has(card.category))
      for (const time of [card.createdAt, card.updatedAt]) {
        check(time === undefined || timestamp(time))
      }
      if (card.review !== undefined) {
        check(card.review && typeof card.review.mastered === 'boolean')
        const { stage, reviewedAt, dueAt, mastered } = card.review
        // Existing reviews can outlive a change to a shorter project schedule.
        check(Number.isInteger(stage) && stage >= 0 && stage <= 15)
        check(timestamp(reviewedAt))
        check(
          mastered || stage === 0 ? dueAt === null : dueAt !== null && timestamp(dueAt) && dueAt > reviewedAt,
        )
      }
      claim(card.id)
      for (const face of [card.front, card.back]) {
        check(face && typeof face.source === 'string' && Array.isArray(face.masks))
        check(!face.masks.length || face.source.trim())
        if (face.imageMasks !== undefined) {
          check(Array.isArray(face.imageMasks))
          for (const mask of face.imageMasks) {
            check(mask && nonempty(mask.image) && face.source.includes('!['))
            const { x, y, width, height } = mask
            check([x, y, width, height].every(Number.isFinite))
            check(
              x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1.000001 && y + height <= 1.000001,
            )
            claim(mask.id)
          }
        }
        // Offsets refer to rendered text, which can differ in length from the Markdown.
        let end = 0
        for (const mask of face.masks) {
          check(mask && Number.isSafeInteger(mask.start) && Number.isSafeInteger(mask.end))
          check(mask.start >= end && mask.end > mask.start)
          claim(mask.id)
          end = mask.end
        }
      }
    }
  }
  return projects
}

// Category exports use the same Project[] format as full backups. Keep source
// order even when a child precedes its parent in the flat category list.
export function categoryBackup(project: Project, root: string): Project {
  check(project.categories.some((c) => c.id === root))
  const children = new Map<string, string[]>()
  for (const c of project.categories) {
    if (c.parent === null) continue
    const siblings = children.get(c.parent) ?? []
    siblings.push(c.id)
    children.set(c.parent, siblings)
  }
  const selected = new Set([root])
  for (const id of selected) {
    for (const child of children.get(id) ?? []) selected.add(child)
  }
  return {
    id: project.id,
    name: project.name,
    ...(project.reviewDays && { reviewDays: project.reviewDays }),
    categories: project.categories
      .filter((c) => selected.has(c.id))
      .map((c) => (c.id === root ? { ...c, parent: null } : c)),
    cards: project.cards.filter((c) => c.category !== null && selected.has(c.category)),
  }
}

function rekey(project: Project): Project {
  project.id = crypto.randomUUID()
  const ids = new Map(project.categories.map((c) => [c.id, crypto.randomUUID()]))
  const ref = (id: string | null) => (id === null ? null : ids.get(id)!)
  for (const category of project.categories) {
    category.id = ids.get(category.id)!
    category.parent = ref(category.parent)
  }
  for (const card of project.cards) {
    card.id = crypto.randomUUID()
    card.category = ref(card.category)
    for (const face of [card.front, card.back]) {
      for (const mask of [...face.masks, ...(face.imageMasks ?? [])]) mask.id = crypto.randomUUID()
    }
  }
  return project
}

export function importProjects(raw: string): Project[] {
  return parseBackup(raw).map(rekey)
}

export function importCategory(source: Project, categoryId: string, target: Project, parent: string | null) {
  check(parent === null || target.categories.some((c) => c.id === parent))
  const copy = rekey(structuredClone(categoryBackup(source, categoryId)))
  const root = copy.categories.find((c) => c.parent === null)!
  const names = new Set(target.categories.filter((c) => c.parent === parent).map((c) => c.name))
  const original = root.name
  let suffix = 2
  while (names.has(root.name)) root.name = original + '（' + suffix++ + '）'
  root.parent = parent
  return {
    project: {
      ...target,
      categories: [...target.categories, ...copy.categories],
      cards: [...target.cards, ...copy.cards],
    },
    root,
  }
}
