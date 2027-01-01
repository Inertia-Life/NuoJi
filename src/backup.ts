import type { Project } from './model'

function check(value: unknown): asserts value {
  if (!value) throw new Error('备份内容无效，请检查文件格式和数据完整性。')
}

function nonempty(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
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
        check(
          time === undefined || (Number.isSafeInteger(time) && time >= 0 && time <= 8_640_000_000_000_000),
        )
      }
      claim(card.id)
      for (const face of [card.front, card.back]) {
        check(face && typeof face.source === 'string' && Array.isArray(face.masks))
        check(!face.masks.length || face.source.trim())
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

export function importProjects(raw: string): Project[] {
  const projects = parseBackup(raw)
  for (const project of projects) {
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
        for (const mask of face.masks) mask.id = crypto.randomUUID()
      }
    }
  }
  return projects
}
