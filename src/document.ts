import { renderMarkdown } from './markdown'
import { rebaseMasks, type Span } from './rebase'
import { imageKey } from './images'

export type Mask = Span & { id: string }
export type ImageRect = { x: number; y: number; width: number; height: number }
export type ImageMask = ImageRect & { id: string; image: string }
export type FaceData = { source: string; masks: Mask[]; imageMasks?: ImageMask[] }
export const maskCount = (face: FaceData) => face.masks.length + (face.imageMasks?.length ?? 0)
export const uid = () => crypto.randomUUID()
export const blank = (): FaceData => ({ source: '', masks: [] })

type Piece = Span & { node: Text }
const block = 'p,li,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote,.math-block'

// Spans address the rendered document. KaTeX markup, inline formatting
// and all the invisible Markdown punctuation stay outside this coordinate system.
export function indexText(root: HTMLElement, onImage?: (el: HTMLElement, offset: number) => void) {
  const parts: Piece[] = []
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | (onImage ? NodeFilter.SHOW_ELEMENT : 0),
  )
  let current: Node | null
  let previous: Element | null = null
  let text = ''
  while ((current = walker.nextNode())) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      if ((current as Element).matches('.card-image')) onImage?.(current as HTMLElement, text.length)
      continue
    }
    const node = current as Text
    const owner = node.parentElement!.closest(block)
    if (owner && previous !== owner && text) text += '\n'
    previous = owner
    parts.push({ node, start: text.length, end: text.length + node.length })
    text += node.data
  }
  return { parts, text }
}

type Picture = { src: string; alt: string; key: string; offset: number }
const pictures = new WeakMap<FaceData, Picture[]>()
export function faceImages(face: FaceData) {
  const cached = pictures.get(face)
  if (cached) return cached
  const result: Picture[] = []
  if (face.source.includes('![')) {
    const root = document.createElement('div')
    root.innerHTML = renderMarkdown(face.source)
    const seen = new Map<string, number>()
    indexText(root, (el, offset) => {
      const src = el.dataset.imageSrc!
      const n = seen.get(src) ?? 0
      seen.set(src, n + 1)
      result.push({ src, alt: el.dataset.alt!, key: imageKey(src, n), offset })
    })
  }
  pictures.set(face, result)
  return result
}

export function maskIds(face: FaceData) {
  if (!face.imageMasks?.length) return face.masks.map((m) => m.id)
  const result: string[] = []
  let i = 0
  for (const picture of faceImages(face)) {
    while (i < face.masks.length && face.masks[i].start < picture.offset) result.push(face.masks[i++].id)
    for (const m of face.imageMasks) if (m.image === picture.key) result.push(m.id)
  }
  return result.concat(face.masks.slice(i).map((m) => m.id))
}

export function cleanImages(face: FaceData): FaceData {
  if (!face.imageMasks?.length) return face
  const ids = new Set(faceImages(face).map((p) => p.key))
  return { ...face, imageMasks: face.imageMasks.filter((m) => ids.has(m.image)) }
}

export function plain(source: string) {
  const root = document.createElement('div')
  root.innerHTML = renderMarkdown(source)
  return indexText(root).text
}

export function changeSource(face: FaceData, source: string): FaceData {
  if (face.source === source) return face
  return {
    ...face,
    source,
    masks: face.masks.length ? rebaseMasks(plain(face.source), plain(source), face.masks) : [],
  }
}

export function makeFace(example: string): FaceData {
  const source = example.replace(/[⟦⟧]/g, '')
  const text = plain(source)
  const masks: Mask[] = []
  let cursor = 0
  for (const [_, inner] of example.matchAll(/⟦([^⟧]+)⟧/g)) {
    const answer = plain(inner)
    const start = text.indexOf(answer, cursor)
    if (start < 0 || !answer) continue
    cursor = start + answer.length
    masks.push({ id: uid(), start, end: cursor })
  }
  return { source, masks }
}

function intersects(a: Span, b: Span) {
  return a.start < b.end && b.start < a.end
}

export function addMask(masks: Mask[], pos: Span) {
  const overlap = masks.filter((m) => intersects(m, pos))
  const start = Math.min(pos.start, ...overlap.map((m) => m.start))
  const end = Math.max(pos.end, ...overlap.map((m) => m.end))
  return [...masks.filter((m) => !overlap.includes(m)), { id: uid(), start, end }].sort(
    (a, b) => a.start - b.start,
  )
}

export function clearSpan(masks: Mask[], pos: Span, value: string) {
  return masks.flatMap((m) => {
    if (!intersects(m, pos)) return [m]
    const parts: Mask[] = []
    for (const [start, end] of [
      [m.start, pos.start],
      [pos.end, m.end],
    ]) {
      if (start < end && value.slice(start, end).replace(/[\s\u200b]/g, ''))
        parts.push({ start, end, id: uid() })
    }
    return parts
  })
}
export function coverage(masks: Mask[], pos: Span) {
  let end = pos.start
  for (const m of masks) {
    if (!intersects(m, pos)) continue
    if (m.start > end) return '部分遮盖'
    end = Math.max(end, m.end)
    if (end >= pos.end) return '已遮盖'
  }
  return end === pos.start ? '未遮盖' : '部分遮盖'
}
export function selectedSpan(root: HTMLElement, range: Range): Span | null {
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return null
  const { parts, text } = indexText(root)
  const chosen = parts.filter((p) => range.intersectsNode(p.node))
  if (!chosen.length) return null
  const first = chosen[0],
    last = chosen.at(-1)!
  let start = first.start + (range.startContainer === first.node ? range.startOffset : 0)
  let end = last.start + (range.endContainer === last.node ? range.endOffset : last.node.length)
  while (start < end && /[\s\u200b]/.test(text[start])) start++
  while (end > start && /[\s\u200b]/.test(text[end - 1])) end--
  return start < end ? { start, end } : null
}

export function formulaSpan(root: HTMLElement, formula: Element) {
  const parts = indexText(root).parts.filter((p) => formula.contains(p.node))
  if (parts.length) return { start: parts[0].start, end: parts.at(-1)!.end }
}

export function markDocument(root: HTMLElement, masks: Mask[]) {
  if (!masks.length) return
  const { parts, text } = indexText(root)
  const wrapped = new Set<Text>()
  const label = (el: HTMLElement, mask: Mask) => {
    el.dataset.mask = mask.id
    el.classList.add('answer')
    el.setAttribute('role', 'button')
  }
  // Mark whole equations as one object, including the fraction bars,
  // radicals and stretchable delimiters which contain no text nodes.
  for (const eq of root.querySelectorAll<HTMLElement>('[data-tex]')) {
    const group = parts.filter((p) => eq.contains(p.node))
    if (!group.length) continue
    const a = group[0].start,
      b = group.at(-1)!.end
    const m = masks.find(
      (m) =>
        m.start < b &&
        m.end > a &&
        !text.slice(a, Math.max(a, m.start)).replace(/[\s\u200b]/g, '') &&
        !text.slice(Math.min(b, m.end), b).replace(/[\s\u200b]/g, ''),
    )
    if (m) {
      label(eq.querySelector<HTMLElement>('.katex') || eq, m)
      for (const p of group) wrapped.add(p.node)
    }
  }
  for (const p of parts) {
    if (wrapped.has(p.node)) continue
    for (let i = masks.length - 1; i >= 0; i--) {
      const m = masks[i]
      if (!intersects(m, p)) continue
      const a = Math.max(m.start - p.start, 0)
      const b = Math.min(m.end, p.end) - p.start
      if (!p.node.data.slice(a, b).replace(/[\s\u200b]/g, '')) continue
      if (b < p.node.length) p.node.splitText(b)
      const selected = a ? p.node.splitText(a) : p.node
      const el = document.createElement('span')
      label(el, m)
      selected.replaceWith(el)
      el.append(selected)
    }
  }
}

export function updateAnswers(root: HTMLElement, shown: Set<string>, active?: string) {
  const visited = new Set<string>()
  root.querySelectorAll<HTMLElement>('[data-mask]').forEach((el) => {
    const id = el.dataset.mask!
    const visible = shown.has(id)
    el.classList.toggle('uncovered', visible)
    el.classList.toggle('focused', id === active)
    el.tabIndex = visited.has(id) ? -1 : 0
    el.setAttribute('aria-label', visible ? '重新遮盖 ' + el.textContent : '点击显示答案')
    el.setAttribute('aria-pressed', String(visible))
    visited.add(id)
  })
}
