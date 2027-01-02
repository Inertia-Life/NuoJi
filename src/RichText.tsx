import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Span } from './rebase'
import type { Mask, ImageMask } from './document'
import { createPortal } from 'react-dom'
import { type Editor, EditorContent, InputRule, Node as TiptapNode, useEditor } from '@tiptap/react'
import type { Node as RichNode } from '@tiptap/pm/model'
import { AllSelection, Selection } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TableKit } from '@tiptap/extension-table'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import katex, { type KatexOptions } from 'katex'
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Quote,
  Redo2,
  Sigma,
  SquareCode,
  Strikethrough,
  Table2,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { indexText, plain } from './document'
import { normalizeImageSrc, protectTableMath } from './markdown'
import { imageKey, safeImage } from './images'
import { ImageInput, prepareImage, imageMarkdown } from './imageInput'
import './richtext.css'

type Props = {
  masks: Mask[]
  source: string
  onChange: (md: string) => void
  label: string
  onCover: () => void
  onRange: (span: Span | undefined) => void
  onCaret?: (before: string, after: string) => void
  onImage?: (index: number) => void
  imageMasks?: ImageMask[]
}

type Formula = {
  from: number
  to: number
  latex: string
  block: boolean
  editing: boolean
}

const mathOptions: KatexOptions = {
  output: 'html',
  trust: false,
  strict: 'ignore',
  maxExpand: 500,
  maxSize: 25,
}

function readLabel(text: string) {
  return text.replace(/&#(92|91|93|124|36|34);/g, (_, code) => String.fromCharCode(Number(code)))
}
const Picture = TiptapNode.create({
  name: 'image',
  inline: true,
  group: 'inline',
  atom: true,
  addAttributes: () => ({ src: { default: '' }, alt: { default: '' }, title: { default: null } }),
  parseHTML: () => [
    { tag: 'img[src]', getAttrs: (el) => (safeImage(el.getAttribute('src') || '') ? {} : false) },
  ],
  renderHTML({ node }) {
    const { src, alt, title } = node.attrs
    if (!safeImage(src)) return ['span', {}, alt || '图片链接无效']
    return [
      'span',
      { class: 'rich-picture' },
      ['img', { src, alt, title, referrerpolicy: 'no-referrer', draggable: 'false' }],
    ]
  },
  parseMarkdown(token) {
    const src = normalizeImageSrc(token.href || '')
    const alt = readLabel(token.text || '')
    if (!safeImage(src)) return { type: 'text', text: alt || '图片链接无效' }
    return { type: 'image', attrs: { src, alt, title: token.title ? readLabel(token.title) : null } }
  },
  renderMarkdown(node) {
    const { src, alt, title } = node.attrs || {}
    return imageMarkdown(src, alt, title)
  },
  addInputRules() {
    return [
      new InputRule({
        find: /!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)$/,
        handler: ({ state, range, match }) => {
          const [_, alt, href] = match
          const src = normalizeImageSrc(href)
          if (!safeImage(src)) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ src, alt }))
        },
      }),
    ]
  },
})

function markPictures(editor: Editor, masks: ImageMask[] | undefined) {
  const seen = new Map<string, number>()
  for (const wrap of editor.view.dom.querySelectorAll<HTMLElement>('.rich-picture')) {
    wrap.querySelectorAll('.rich-image-mask').forEach((el) => el.remove())
    if (!masks?.length) continue
    const src = normalizeImageSrc(wrap.querySelector('img')!.getAttribute('src')!)
    const n = seen.get(src) || 0
    seen.set(src, n + 1)
    const key = imageKey(src, n)
    for (const rect of masks) {
      if (rect.image !== key) continue
      const tint = document.createElement('span')
      tint.className = 'rich-image-mask'
      Object.assign(tint.style, {
        left: rect.x * 100 + '%',
        top: rect.y * 100 + '%',
        width: rect.width * 100 + '%',
        height: rect.height * 100 + '%',
      })
      wrap.append(tint)
    }
  }
}

// Match the reader's delimiters when typing, too. Tiptap defaults to two
// dollar signs for inline input and three for a block.
const Inline = InlineMath.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /(?<![$\\])\$((?:\\.|[^$\\\n])+)\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1].trim()
          if (!latex) return null
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }))
        },
      }),
    ]
  },
  markdownTokenizer: {
    name: 'inlineMath',
    level: 'inline',
    start: (src) => src.search(/\$|\\\(/),
    tokenize(src) {
      const match = /^(?:\$((?:\\.|[^$\\\n])+)\$|\\\((.+?)\\\))/.exec(src)
      if (match) return { type: 'inlineMath', raw: match[0], latex: (match[1] ?? match[2]).trim() }
    },
  },
})

const Block = BlockMath.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$((?:\\.|[^$\\])+)\$\$$/,
        handler: ({ state, range, match }) => {
          const latex = match[1].trim()
          const pos = state.doc.resolve(range.from)
          if (!latex || pos.start() !== range.from || pos.end() !== range.to) return null
          if (this.editor.isActive('table')) return null
          state.tr.replaceWith(pos.before(), pos.after(), this.type.create({ latex }))
        },
      }),
    ]
  },
  markdownTokenizer: {
    name: 'blockMath',
    level: 'block',
    start: (src) => src.search(/\$\$|\\\[/),
    tokenize(src) {
      const match = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])/.exec(src)
      if (match) return { type: 'blockMath', raw: match[0], latex: (match[1] ?? match[2]).trim() }
    },
  },
})

// Math is atomic in the editor, but contributes KaTeX text to mask offsets.
// ProseMirror reuses unchanged nodes, so only re-render newly edited formulas.
const rendered = new WeakMap<RichNode, string>()
function leafText(node: RichNode) {
  if (!node.attrs.latex) return ''
  const delimiter = node.type.name === 'blockMath' ? '$$' : '$'
  if (!rendered.has(node)) rendered.set(node, plain(delimiter + node.attrs.latex + delimiter))
  return rendered.get(node)!
}

function FormulaDialog({ editor, initial, close }: { editor: Editor; initial: Formula; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [block, setBlock] = useState(initial.block)
  const [value, setValue] = useState(initial.latex)
  const latex = value.trim()
  const preview = useMemo(() => {
    if (!latex) return ''
    try {
      return katex.renderToString(latex, { ...mathOptions, displayMode: block })
    } catch {
      return null
    }
  }, [latex, block])
  const { editing, from, to } = initial
  const inTable = editor.isActive('table')
  const valid = !!preview && (block || !latex.includes('\n'))
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    node.querySelector('textarea')?.select()
    return () => node.close()
  }, [])
  function finish(save: boolean) {
    if (save && !valid) return
    dialog.current?.close()
    close()
    const chain = editor.chain().focus()
    if (save) {
      chain.insertContentAt({ from, to }, { type: block ? 'blockMath' : 'inlineMath', attrs: { latex } })
    }
    chain.run()
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="modal formula-dialog"
      aria-label="数学公式"
      onCancel={(e) => {
        e.preventDefault()
        finish(false)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.isDefaultPrevented() || e.nativeEvent.isComposing) return
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          finish(true)
        }
      }}
    >
      <header>
        <h2>{editing ? '编辑公式' : '插入公式'}</h2>
        <button className="icon" aria-label="关闭" onClick={() => finish(false)}>
          <X />
        </button>
      </header>
      {!editing && !inTable && (
        <div className="formula-choice">
          <button aria-pressed={!block} onClick={() => setBlock(false)}>
            行内公式
          </button>
          <button aria-pressed={block} onClick={() => setBlock(true)}>
            独立公式
          </button>
        </div>
      )}
      <textarea
        aria-label="LaTeX 公式"
        value={value}
        placeholder="输入 LaTeX，例如 \frac{a}{b}"
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="formula-output" aria-live="polite">
        {preview ? (
          <span dangerouslySetInnerHTML={{ __html: preview }} />
        ) : latex ? (
          '请检查公式语法，无需输入两侧的 $'
        ) : (
          '公式预览'
        )}
      </div>
      <footer>
        <button className="ghost" onClick={() => finish(false)}>
          取消
        </button>
        <button className="primary" disabled={!valid} onClick={() => finish(true)}>
          {editing ? '更新公式' : '插入公式'}
        </button>
      </footer>
    </dialog>,
    document.body,
  )
}

// Map ProseMirror positions to the reader's offsets in document order.
// Table cells and atomic formula nodes need the same mapping as decorations.
function walkText(
  doc: RichNode,
  source: string,
  visit: (node: RichNode, pos: number, start: number, end: number) => void,
) {
  const value = plain(source)
  let cursor = 0
  doc.descendants((node, pos) => {
    const text = node.text ?? leafText(node)
    if (!text) return
    const start = value.indexOf(text, cursor)
    if (start < 0) return
    cursor = start + text.length
    visit(node, pos, start, cursor)
  })
}
// Decorations are view-only. No styling is serialized into Markdown or undo history.
function decorate(
  doc: RichNode,
  source: string,
  masks: Mask[],
  partial: { pos: number; from: number; to: number }[],
) {
  if (!masks.length) return DecorationSet.empty
  const marks: Decoration[] = []
  walkText(doc, source, (node, pos, start, cursor) => {
    for (const mask of masks) {
      if (mask.start >= cursor) break
      if (mask.end <= start) continue
      const attrs = { class: 'rich-mask', 'data-rich-mask': mask.id }
      if (node.isText)
        marks.push(
          Decoration.inline(
            pos + Math.max(0, mask.start - start),
            pos + Math.min(cursor - start, mask.end - start),
            attrs,
          ),
        )
      else if (node.attrs.latex) {
        if (typeof Highlight !== 'undefined' && CSS.highlights && (mask.start > start || mask.end < cursor))
          partial.push({ pos, from: mask.start - start, to: mask.end - start })
        else marks.push(Decoration.node(pos, pos + node.nodeSize, attrs))
      }
    }
  })
  return DecorationSet.create(doc, marks)
}

export function RichText({
  source,
  masks,
  onChange,
  label,
  onCover,
  onRange,
  onCaret,
  onImage,
  imageMasks,
}: Props) {
  const [formula, setFormula] = useState<Formula>()
  const [imageError, setImageError] = useState('')
  const openImage = useRef(onImage)
  useLayoutEffect(() => {
    openImage.current = onImage
  }, [onImage])
  const [initial] = useState(() => protectTableMath(source))
  const last = useRef(source)
  const extensions = useMemo(() => {
    const edit = (node: RichNode, pos: number) =>
      setFormula({
        from: pos,
        to: pos + node.nodeSize,
        block: node.type.name === 'blockMath',
        latex: node.attrs.latex,
        editing: true,
      })
    return [
      StarterKit.configure({
        underline: false,
        link: { openOnClick: false, autolink: false },
        trailingNode: { notAfter: ['heading', 'bulletList', 'orderedList', 'blockquote', 'codeBlock'] },
      }),
      Inline.configure({ onClick: edit, katexOptions: mathOptions }),
      Block.configure({ onClick: edit, katexOptions: { ...mathOptions, displayMode: true } }),
      Picture,
      TableKit.configure({ table: { renderWrapper: true } }),
      Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
    ]
  }, [])

  function reportCaret({ editor }: { editor: Editor }) {
    const { doc, selection } = editor.state
    if (onCaret && editor.isFocused && selection.empty) {
      onCaret(
        doc.textBetween(0, selection.head, '\n', leafText),
        doc.textBetween(selection.head, doc.content.size, '\n', leafText),
      )
    }
  }

  function insertPicture(src: string, alt: string) {
    if (editor.isDestroyed) return
    editor.chain().focus().insertContent({ type: 'image', attrs: { src, alt } }).run()
  }
  async function readPicture(file: File) {
    try {
      const { url, alt } = await prepareImage(file)
      insertPicture(url, alt)
    } catch (e) {
      setImageError(e instanceof Error ? e.message : '插入图片失败。')
      window.setTimeout(() => setImageError(''), 3200)
    }
  }

  const editor: Editor = useEditor(
    {
      extensions,
      content: initial,
      contentType: 'markdown',
      shouldRerenderOnTransaction: true,
      editorProps: {
        attributes: {
          class: 'prose rich-input',
          role: 'textbox',
          'aria-label': label + ' 富文本',
          'aria-multiline': 'true',
          spellcheck: 'false',
        },
        handleDOMEvents: {
          click(view, event) {
            if (!openImage.current || !(event.target instanceof HTMLImageElement)) return false
            const index = Array.from(view.dom.querySelectorAll('.rich-picture img')).indexOf(event.target)
            if (index < 0) return false
            event.preventDefault()
            openImage.current(index)
            return true
          },
          drop(view, event) {
            const file = event.dataTransfer?.files[0]
            if (!file) return false
            event.preventDefault()
            const drop = view.posAtCoords({ left: event.clientX, top: event.clientY })
            if (drop) editor.commands.setTextSelection(drop.pos)
            void readPicture(file)
            return true
          },
        },
        handlePaste(view, event) {
          const text = event.clipboardData?.getData('text/plain') || ''
          if (view.composing || editor.isActive('codeBlock') || editor.isActive('code')) return false
          const file = event.clipboardData?.files[0]
          if (file) {
            void readPicture(file)
            return true
          }
          if (
            !text.includes('![') &&
            !/^(?:#{1,6} |[-*+] |\d+\. |> |\x60{3}|\|?[ \t]*:?-{2,}:?[ \t]*\|)|\$[^$]+\$|\*\*.+\*\*|\\[[(]/m.test(
              text,
            )
          )
            return false
          const blocks = editor.markdown?.parse(protectTableMath(text)).content
          if (!blocks?.length) return false
          // Pasting one inline expression at the caret should not split the paragraph.
          const [first] = blocks
          const inline = blocks.length === 1 && first.type === 'paragraph'
          return editor.commands.insertContent(inline ? first.content || [] : blocks)
        },
      },
      onFocus: reportCaret,
      onSelectionUpdate: reportCaret,
      onUpdate({ editor }) {
        const md = editor.getMarkdown()
        last.current = md
        onChange(md)
        reportCaret({ editor })
      },
    },
    [label],
  )

  useLayoutEffect(() => {
    const {
      doc,
      selection: { from, to },
    } = editor.state
    if (from === to) return onRange(undefined)
    let first: number | undefined
    let last = 0
    walkText(doc, source, (node, pos, start, end) => {
      if (pos >= to || pos + node.nodeSize <= from) return
      first ??= node.isText ? start + Math.max(0, from - pos) : start
      last = node.isText ? Math.min(end, start + to - pos) : end
    })
    onRange(first === undefined ? undefined : { start: first, end: last })
  }, [editor.state.doc, editor.state.selection, source, onRange])
  useLayoutEffect(() => {
    if (editor.isDestroyed) return
    const doc = editor.state.doc
    const partial: { pos: number; from: number; to: number }[] = []
    const marks = decorate(doc, source, masks, partial)
    editor.view.setProps({ decorations: (state) => (state.doc === doc ? marks : DecorationSet.empty) })
    if (!partial.length) return
    // Paint individual glyphs without modifying KaTeX's non-editable DOM.
    const key = label.includes('背') ? 'nuoji-back' : 'nuoji-front'
    const highlight = new Highlight()
    for (const { pos, from, to } of partial) {
      const el = editor.view.nodeDOM(pos)
      if (!(el instanceof HTMLElement)) continue
      for (const { node, start, end } of indexText(el).parts) {
        if (start >= to || end <= from) continue
        const range = new Range()
        range.setStart(node, Math.max(0, from - start))
        range.setEnd(node, Math.min(node.length, to - start))
        highlight.add(range)
      }
    }
    CSS.highlights.set(key, highlight)
    return () => {
      CSS.highlights.delete(key)
    }
  }, [editor, source, masks, label])

  useLayoutEffect(() => {
    if (!editor.isDestroyed) markPictures(editor, imageMasks)
  }, [editor, editor.state.doc, imageMasks])

  // Only replace the document for an external edit. Sending the current
  // keystroke back through setContent disrupts Chinese IME and undo history.
  useEffect(() => {
    if (source === last.current || editor.isDestroyed) return
    last.current = source
    editor.commands.setContent(protectTableMath(source), { contentType: 'markdown', emitUpdate: false })
  }, [source, editor])

  function tool(name: string, Icon: LucideIcon, run: () => void, pressed?: boolean, disabled = false) {
    return (
      <button
        type="button"
        title={name}
        aria-label={name}
        aria-pressed={pressed}
        onClick={run}
        disabled={disabled}
      >
        <Icon />
      </button>
    )
  }
  function chain() {
    const actions = editor.chain().focus()
    const { doc, selection } = editor.state
    // Ctrl+A includes the document wrapper. Block commands need the actual
    // text range to lift a quote or list on the second click.
    if (selection instanceof AllSelection) {
      actions.setTextSelection({ from: Selection.atStart(doc).from, to: Selection.atEnd(doc).to })
    }
    return actions
  }
  const active = (name: string) => editor.isActive(name)
  const table = active('table')
  function insertFormula() {
    const {
      doc,
      selection: { from, to },
    } = editor.state
    const latex = doc.textBetween(from, to, ' ') || String.raw`\frac{a}{b}`
    setFormula({ from, to, latex, block: false, editing: false })
  }

  return (
    <>
      <div
        className="rich-tools"
        role="toolbar"
        aria-label={label + ' 格式'}
        onMouseDown={(e) => e.preventDefault()}
      >
        <div>
          {tool('撤销', Undo2, () => chain().undo().run(), undefined, !editor.can().undo())}
          {tool('重做', Redo2, () => chain().redo().run(), undefined, !editor.can().redo())}
        </div>
        <div>
          {tool(
            '一级标题',
            Heading1,
            () => chain().toggleHeading({ level: 1 }).run(),
            editor.isActive('heading', { level: 1 }),
          )}
          {tool(
            '二级标题',
            Heading2,
            () => chain().toggleHeading({ level: 2 }).run(),
            editor.isActive('heading', { level: 2 }),
          )}
          {tool(
            '三级标题',
            Heading3,
            () => chain().toggleHeading({ level: 3 }).run(),
            editor.isActive('heading', { level: 3 }),
          )}
        </div>
        <div>
          {tool('加粗', Bold, () => chain().toggleBold().run(), active('bold'))}
          {tool('斜体', Italic, () => chain().toggleItalic().run(), active('italic'))}
          {tool('删除线', Strikethrough, () => chain().toggleStrike().run(), active('strike'))}
        </div>
        <div>
          {tool('无序列表', List, () => chain().toggleBulletList().run(), active('bulletList'))}
          {tool('有序列表', ListOrdered, () => chain().toggleOrderedList().run(), active('orderedList'))}
          {tool('引用', Quote, () => chain().toggleBlockquote().run(), active('blockquote'))}
        </div>
        <div>
          {tool('行内代码', Code, () => chain().toggleCode().run(), active('code'))}
          {tool('代码块', SquareCode, () => chain().toggleCodeBlock().run(), active('codeBlock'))}
          {tool(
            '表格',
            Table2,
            () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
            table,
            table,
          )}
          {tool(
            '数学公式',
            Sigma,
            insertFormula,
            active('inlineMath') || active('blockMath'),
            active('codeBlock'),
          )}
          <ImageInput insert={insertPicture} disabled={active('codeBlock') || active('code')} />
        </div>
        <button className="rich-cover" title="选中内容后添加或移除遮盖" onClick={onCover}>
          <Highlighter />
          遮盖
        </button>
      </div>
      <EditorContent
        editor={editor}
        className={'rich-viewport scroller' + (editor.isEmpty ? ' is-empty' : '')}
      />
      {/* Put contextual controls below the document. Inserting another toolbar
          above it on pointer-down would shift the selected row during a drag. */}
      {table && (
        <div className="rich-table-controls" onMouseDown={(e) => e.preventDefault()}>
          <button onClick={() => chain().addRowAfter().run()}>加行</button>
          <button onClick={() => chain().addColumnAfter().run()}>加列</button>
          <button onClick={() => chain().deleteRow().run()}>删行</button>
          <button onClick={() => chain().deleteColumn().run()}>删列</button>
          <button className="danger" onClick={() => chain().deleteTable().run()}>
            删除表格
          </button>
        </div>
      )}
      {formula && <FormulaDialog editor={editor} initial={formula} close={() => setFormula(undefined)} />}
      {imageError &&
        createPortal(
          <div className="toast" role="alert">
            {imageError}
          </div>,
          document.body,
        )}
    </>
  )
}
