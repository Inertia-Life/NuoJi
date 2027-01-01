import MarkdownIt from 'markdown-it'
import katex from 'katex'
import { safeImage } from './images.ts'

const md = new MarkdownIt({ html: false, breaks: true })
const escapeHtml = md.utils.escapeHtml
export function normalizeImageSrc(src: string) {
  return /^data:/i.test(src) ? src : md.normalizeLink(md.utils.unescapeAll(src))
}

// Markdown-it validates links and image URLs with the same callback.
md.validateLink = (url) => /^(?:https?:\/\/|mailto:|#)/i.test(url) || safeImage(url)
md.renderer.rules.link_open = (tokens, i, options, _env, renderer) => {
  const token = tokens[i]
  if (/^data:/i.test(String(token.attrGet('href') || ''))) token.attrSet('href', '#')
  if (!String(token.attrGet('href')).startsWith('#')) {
    token.attrSet('target', '_blank')
    token.attrSet('rel', 'noopener noreferrer')
  }
  return renderer.renderToken(tokens, i, options)
}
// Use inert placeholders so indexing text, search and grid previews don't load images.
md.renderer.rules.image = (tokens, i) => {
  const src = String(tokens[i].attrGet('src') || '')
  const alt = escapeHtml(md.utils.unescapeAll(tokens[i].content || '图片'))
  if (!safeImage(src)) return alt
  return `<span class="card-image" data-image-src="${escapeHtml(src)}" data-alt="${alt}"></span>`
}

// Keep textContent offsets independent of markdown-it's HTML pretty-printing.
const renderTag = md.renderer.renderToken.bind(md.renderer)
md.renderer.renderToken = (...args) => renderTag(...args).trim()
md.renderer.rules.softbreak = md.renderer.rules.hardbreak = () => '<br>'
// Tiptap uses literal line breaks inside Markdown cells. Keep HTML disabled.
md.inline.ruler.before('html_inline', 'lineBreak', (state, silent) => {
  if (state.src[state.pos] !== '<') return false
  const tag = /^<br\s*\/?>/i.exec(state.src.slice(state.pos, state.posMax))
  if (!tag) return false
  if (!silent) state.push('hardbreak', 'br', 0)
  state.pos += tag[0].length
  return true
})
for (const name of ['code_block', 'fence']) {
  const render = md.renderer.rules[name]
  md.renderer.rules[name] = (...args) => render(...args).trimEnd()
}

function isEscaped(text: string, index: number) {
  let start = index
  while (start > 0 && text[start - 1] === '\\') start--
  return (index - start) % 2 !== 0
}

function closerAt(text: string, start: number, close: string) {
  let end = text.indexOf(close, start)
  while (end !== -1 && isEscaped(text, end)) end = text.indexOf(close, end + 1)
  return end
}

function delimiters(text: string, pos: number) {
  if (text.startsWith('$$', pos)) return ['$$', '$$']
  if (text[pos] === '$') return ['$', '$']
  if (text.startsWith('\\(', pos)) return ['\\(', '\\)']
  if (text.startsWith('\\[', pos)) return ['\\[', '\\]']
}

// A table is split into cells *before* inline rules run. Escape only the pipes
// inside paired math delimiters, e.g. the conditional probability in | $P(A|B)$ |.
function escapeCellPipes(row: string) {
  let result = ''
  for (let i = 0; i < row.length; i++) {
    const pair = delimiters(row, i)
    if (pair && !isEscaped(row, i)) {
      const [open, close] = pair
      const end = closerAt(row, i + open.length, close)
      if (end !== -1) {
        result += row.slice(i, end + close.length).replace(/(?<!\\)\|/g, '\\|')
        i = end + close.length - 1
        continue
      }
    }
    result += row[i]
  }
  return result
}

export function protectTableMath(source: string) {
  if (!source.includes('|') || !/[$\\]/.test(source)) return source
  const lines = source.split('\n')
  let fence = ''
  for (let i = 0; i < lines.length; i++) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(lines[i])?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence)) fence = ''
      continue
    }
    if (fence || i === 0 || !lines[i].includes('|') || !/^[\s|:-]+$/.test(lines[i])) continue
    lines[i - 1] = escapeCellPipes(lines[i - 1])
    while (i + 1 < lines.length && lines[i + 1].includes('|')) {
      i++
      lines[i] = escapeCellPipes(lines[i])
    }
  }
  return lines.join('\n')
}

md.inline.ruler.before('escape', 'math', (state, silent) => {
  const { src, pos, posMax } = state
  const pair = delimiters(src, pos)
  if (!pair) return false
  const [open, close] = pair
  const start = pos + open.length
  const end = closerAt(src, start, close)
  if (end < 0 || end + close.length > posMax) return false
  const tex = src.slice(start, end).trim()
  if (!tex || (open === '$' && tex.includes('\n'))) return false
  if (!silent) {
    const token = state.push('math', 'span', 0)
    token.content = tex
    token.markup = open
  }
  state.pos = end + close.length
  return true
})

// A separate block rule keeps blank lines, alignment markers and Markdown-like
// lines inside a display equation from being parsed as paragraphs or lists.
md.block.ruler.before(
  'fence',
  'math',
  (state, start, end, silent) => {
    if (state.sCount[start] - state.blkIndent >= 4) return false
    const pos = state.bMarks[start] + state.tShift[start]
    const open = state.src.slice(pos, pos + 2)
    if (open !== '$$' && open !== '\\[') return false
    const close = open === '$$' ? '$$' : '\\]'
    const finish = closerAt(state.src, pos + 2, close)
    if (finish < 0 || finish >= state.eMarks[end - 1]) return false
    let last = start
    while (state.eMarks[last] < finish + 2) last++
    if (state.src.slice(finish + 2, state.eMarks[last]).trim()) return false
    const tex = state
      .getLines(start, last + 1, state.blkIndent, false)
      .trim()
      .slice(2, -2)
      .trim()
    if (!tex) return false
    if (!silent) {
      const token = state.push('math', 'div', 0)
      token.content = tex
      token.markup = open
      token.map = [start, last + 1]
      state.line = last + 1
    }
    return true
  },
  { alt: ['paragraph', 'reference', 'blockquote', 'list'] },
)

md.renderer.rules.math = (tokens, i) => {
  const { content, markup, tag } = tokens[i]
  const displayMode = markup === '$$' || markup === '\\['
  const className = displayMode ? 'math-block' : 'math-inline'
  const escaped = escapeHtml(content)
  let body: string
  try {
    body = katex.renderToString(content, {
      displayMode,
      output: 'html',
      trust: false,
      maxExpand: 500,
      maxSize: 25,
      strict: 'ignore',
    })
  } catch {
    // Show an incomplete formula while typing, without losing the rest of the card.
    body = `<span class="math-error">${escaped}</span>`
  }
  return `<${tag} class="${className}" data-tex="${escaped}">${body}</${tag}>`
}

export function renderMarkdown(source: string): string {
  return md.render(protectTableMath(source))
}
