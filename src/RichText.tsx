import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Mask } from './document'
import { createPortal } from 'react-dom'
import { type Editor, EditorContent, InputRule, useEditor } from '@tiptap/react'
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
import { protectTableMath } from './markdown'
import './richtext.css'

type Props = {
  masks: Mask[]
  source: string
  onChange: (md: string) => void
  label: string
  onCover: (text: string, offset: number) => void
  onCaret?: (before: string, after: string) => void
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

// Decorations are view-only. No styling is serialized into Markdown or undo history.
function decorate(
  doc: RichNode,
  source: string,
  masks: Mask[],
  partial: { pos: number; from: number; to: number }[],
) {
  if (!masks.length) return DecorationSet.empty
  const value = plain(source)
  let cursor = 0
  const marks: Decoration[] = []
  doc.descendants((node, pos) => {
    const text = node.text ?? leafText(node)
    if (!text) return
    const start = value.indexOf(text, cursor)
    if (start < 0) return
    cursor = start + text.length
    for (const mask of masks) {
      if (mask.start >= cursor) break
      if (mask.end <= start) continue
      const attrs = { class: 'rich-mask', 'data-rich-mask': mask.id }
      if (node.isText)
        marks.push(
          Decoration.inline(
            pos + Math.max(0, mask.start - start),
            pos + Math.min(text.length, mask.end - start),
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

export function RichText({ source, masks, onChange, label, onCover, onCaret }: Props) {
  const [formula, setFormula] = useState<Formula>()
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
        handlePaste(view, event) {
          const text = event.clipboardData?.getData('text/plain') || ''
          if (view.composing || editor.isActive('codeBlock') || editor.isActive('code')) return false
          if (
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
  function cover() {
    const {
      doc,
      selection: { from, to },
    } = editor.state
    onCover(doc.textBetween(from, to, '\n', leafText), doc.textBetween(0, from, '\n', leafText).length)
  }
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
        </div>
        <button className="rich-cover" title="选中内容后添加或移除遮盖" onClick={cover}>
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
    </>
  )
}
