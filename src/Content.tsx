import { Controls } from './Controls'
import { useContext, useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Highlighter, Eraser, Bold, Sigma, Table2, Heading2, List } from 'lucide-react'
import { renderMarkdown } from './markdown'
import { RichText } from './RichText'
import { ImageInput, prepareImage, imageMarkdown } from './imageInput'
import './cardImages.css'
import {
  addMask,
  clearSpan,
  coverage,
  changeSource,
  faceImages,
  formulaSpan,
  indexText,
  markDocument,
  maskCount,
  plain,
  selectedSpan,
  updateAnswers,
  type FaceData,
} from './document'
import type { Span } from './rebase'

type ReadProps = {
  face: FaceData
  change: (face: FaceData) => void
  toggle: (id: string) => void
  shown: Set<string>
  active?: string
  practice?: boolean
  onImage: (index: number, studyOnly?: boolean) => void
}
type Tool = { x: number; y: number; pos?: Span; remove?: string; equation?: boolean; touchTop?: number }

// Native touch selection needs its live Range for both drag handles. Leave space
// below them, or above the system menu if the selection ends near the bottom.
function touchToolTop(rect: DOMRect) {
  const viewport = window.visualViewport
  const top = (viewport?.offsetTop ?? 0) + 8
  const bottom = top + (viewport?.height ?? innerHeight) - 16
  const bar = document.querySelector('.practice .pagination')?.getBoundingClientRect()
  const candidates = [rect.bottom + 44, rect.top - 118, bottom - 44, top]
  const fits = (y: number) => y >= top && y + 44 <= bottom && (!bar || y + 48 < bar.top || y > bar.bottom + 4)
  return (
    candidates.find((y) => fits(y) && (y >= rect.bottom + 40 || y <= rect.top - 104)) ??
    candidates.find(fits) ??
    top
  )
}

// A few touch browsers finish a long press as a plain tap. Only supply an
// initial word when the browser hasn't already created a native selection.
function selectWordAt(root: HTMLElement, x: number, y: number) {
  const selection = window.getSelection()
  if (!selection?.isCollapsed) return
  const caret = document.caretPositionFromPoint?.(x, y)
  const range = !caret && document.caretRangeFromPoint?.(x, y)
  const node = caret?.offsetNode ?? (range && range.startContainer)
  if (!(node instanceof Text) || !root.contains(node) || !node.length) return
  const offset = Math.min(node.length - 1, caret?.offset ?? (range ? range.startOffset : 0))
  const word =
    typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter('zh', { granularity: 'word' }).segment(node.data).containing(offset)
      : undefined
  const start = word?.index ?? offset
  const end = start + (word?.segment.length ?? 1)
  if (!node.data.slice(start, end).trim()) return
  const bounds = new Range()
  bounds.setStart(node, start)
  bounds.setEnd(node, end)
  if (
    Array.from(bounds.getClientRects()).some(
      (r) => x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 6 && y <= r.bottom + 6,
    )
  )
    selection.setBaseAndExtent(node, start, node, end)
}

export function Content({ face, change, toggle, shown, active, onImage, practice }: ReadProps) {
  const { quiet } = useContext(Controls)
  const root = useRef<HTMLDivElement>(null)
  const tap = useRef<{ timer: number; image: HTMLElement; x: number; y: number } | null>(null)
  function cancelTap() {
    if (tap.current) clearTimeout(tap.current.timer)
    tap.current = null
  }
  useLayoutEffect(() => cancelTap, [face, practice])
  const [tool, show] = useState<Tool | null>(null)
  const html = useMemo(() => renderMarkdown(face.source), [face.source])

  useLayoutEffect(() => {
    const node = root.current!
    node.innerHTML = html
    for (const table of node.querySelectorAll('table')) {
      const viewport = document.createElement('div')
      viewport.className = 'table-viewport'
      table.replaceWith(viewport)
      viewport.append(table)
    }
    markDocument(node, face.masks)
    node.querySelectorAll<HTMLElement>('.card-image').forEach((box, i) => {
      const img = new Image()
      img.referrerPolicy = 'no-referrer'
      img.alt = box.dataset.alt!
      img.draggable = false
      img.src = box.dataset.imageSrc!
      box.dataset.index = String(i)
      box.title = practice ? '单击放大背诵，双击编辑遮盖' : '点击图片，放大或框选遮盖'
      const edit = document.createElement('button')
      edit.type = 'button'
      edit.className = 'open-image'
      edit.setAttribute('aria-label', '打开图片遮盖 · ' + img.alt)
      box.append(img, edit)
    })
    show(null)
  }, [html, face.masks, practice])
  useLayoutEffect(() => {
    const node = root.current!
    node.querySelectorAll('.image-answer').forEach((el) => el.remove())
    if (!face.imageMasks?.length) return
    const pictures = faceImages(face)
    node.querySelectorAll<HTMLElement>('.card-image').forEach((box, i) => {
      for (const m of face.imageMasks!) {
        if (m.image !== pictures[i]?.key) continue
        const region = document.createElement('button')
        region.type = 'button'
        region.className = 'answer image-answer'
        region.dataset.mask = m.id
        Object.assign(region.style, {
          left: m.x * 100 + '%',
          top: m.y * 100 + '%',
          width: m.width * 100 + '%',
          height: m.height * 100 + '%',
        })
        box.append(region)
      }
    })
  }, [html, face.masks, face.imageMasks])
  useLayoutEffect(() => {
    updateAnswers(root.current!, shown, active)
  }, [html, face.masks, face.imageMasks, shown, active])
  useEffect(() => {
    if (active)
      root.current
        ?.querySelector<HTMLElement>('.focused')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
  }, [active])
  useEffect(() => {
    const element = root.current!
    // Hybrid laptops can report touch points while the primary input is a mouse.
    let touch = matchMedia('(pointer: coarse)').matches
    let dragging = false
    let timer = 0
    let fallback = 0
    let press: { x: number; y: number; time: number; id: number } | undefined
    const paint = typeof Highlight !== 'undefined' && CSS.highlights ? new Highlight() : null
    const clearPaint = () => {
      if (paint && CSS.highlights.get('nuoji-selection') === paint) CSS.highlights.delete('nuoji-selection')
    }
    const check = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || !selection.rangeCount) {
        if (quiet && touch) show((old) => (old?.touchTop !== undefined ? null : old))
        return
      }
      const range = selection.getRangeAt(0)
      const pos = selectedSpan(element, range)
      if (!pos) return
      const r = range.getBoundingClientRect()
      if (quiet && !touch && paint && !dragging) {
        paint.clear()
        paint.add(range.cloneRange())
        CSS.highlights.set('nuoji-selection', paint)
        selection.removeAllRanges()
      }
      const covered = face.masks.find((m) => m.start <= pos.start && m.end >= pos.end)
      show({
        x: r.x + r.width / 2,
        y: Math.max(0, Math.min(window.innerHeight - 10, r.y)),
        touchTop: quiet && touch ? touchToolTop(r) : undefined,
        pos,
        remove: covered?.id,
      })
    }
    const finish = (e: PointerEvent) => {
      dragging = false
      const held = press
      press = undefined
      if (e.target instanceof Element && e.target.closest('.selection-tool')) return
      if (
        held &&
        e.pointerId === held.id &&
        e.type === 'pointerup' &&
        e.timeStamp - held.time >= 500 &&
        Math.hypot(e.clientX - held.x, e.clientY - held.y) < 10 &&
        window.getSelection()?.isCollapsed
      )
        fallback = window.setTimeout(() => selectWordAt(element, held.x, held.y), 60)
      check()
    }
    const close = () => {
      clearTimeout(timer)
      clearTimeout(fallback)
      press = undefined
      show(null)
      clearPaint()
    }
    const start = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.selection-tool')) return
      if (e.pointerType) touch = e.pointerType !== 'mouse'
      dragging = true
      close()
      if (
        quiet &&
        touch &&
        e.isPrimary &&
        e.target instanceof Element &&
        element.contains(e.target) &&
        !e.target.closest('a,button,.answer,.card-image,[data-tex]') &&
        window.getSelection()?.isCollapsed
      )
        press = { x: e.clientX, y: e.clientY, time: e.timeStamp, id: e.pointerId }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'Shift') check()
    }
    const delayed = () => {
      clearTimeout(timer)
      timer = window.setTimeout(check, 120)
    }
    const reposition = () => {
      close()
      if (quiet && touch) delayed()
    }
    document.addEventListener('pointerdown', start)
    document.addEventListener('pointerup', finish)
    document.addEventListener('pointercancel', finish)
    document.addEventListener('selectionchange', delayed)
    document.addEventListener('keyup', onKey)
    document.addEventListener('scroll', reposition, true)
    window.visualViewport?.addEventListener('resize', reposition)
    window.visualViewport?.addEventListener('scroll', reposition)
    return () => {
      clearTimeout(timer)
      clearTimeout(fallback)
      document.removeEventListener('pointerdown', start)
      clearPaint()
      document.removeEventListener('pointerup', finish)
      document.removeEventListener('pointercancel', finish)
      document.removeEventListener('selectionchange', delayed)
      document.removeEventListener('keyup', onKey)
      document.removeEventListener('scroll', reposition, true)
      window.visualViewport?.removeEventListener('resize', reposition)
      window.visualViewport?.removeEventListener('scroll', reposition)
    }
  }, [face, quiet])
  const remove = (id: string) =>
    change({
      ...face,
      masks: face.masks.filter((m) => m.id !== id),
      imageMasks: face.imageMasks?.filter((m) => m.id !== id),
    })
  const apply = () => {
    const selection = document.getSelection()
    // The final handle move can arrive before the debounced button reposition.
    const live =
      tool?.touchTop !== undefined && selection?.rangeCount
        ? selectedSpan(root.current!, selection.getRangeAt(0))
        : null
    const pos = live ?? tool?.pos
    const id = live ? face.masks.find((m) => m.start <= live.start && m.end >= live.end)?.id : tool?.remove
    selection?.removeAllRanges()
    show(null)
    if (id) remove(id)
    else if (pos) change({ ...face, masks: addMask(face.masks, pos) })
  }
  return (
    <>
      <div
        className="prose"
        translate={quiet ? 'no' : undefined}
        ref={root}
        onClick={(e) => {
          const target = e.target as Element
          const mask = target.closest<HTMLElement>('[data-mask]')?.dataset.mask
          if (mask) e.preventDefault()
          const image = target.closest<HTMLElement>('.card-image')
          if (image) e.preventDefault()
          if (
            !image &&
            (!window.getSelection()?.isCollapsed || (quiet && CSS.highlights?.has('nuoji-selection')))
          )
            return
          if (mask) {
            cancelTap()
            if (e.shiftKey) remove(mask)
            else toggle(mask)
            return
          }
          if (image) {
            const index = Number(image.dataset.index)
            const previous = tap.current
            cancelTap()
            if (!practice || target.closest('.open-image')) return onImage(index, false)
            if (!e.detail) return onImage(index, true)
            if (previous?.image === image && Math.hypot(previous.x - e.clientX, previous.y - e.clientY) < 32)
              return onImage(index, false)
            // Do not cover the image with the viewer before a second tap can land.
            tap.current = {
              image,
              x: e.clientX,
              y: e.clientY,
              timer: window.setTimeout(() => {
                tap.current = null
                if (image.isConnected) onImage(index, true)
              }, 320),
            }
            return
          }
          const eq = target.closest('[data-tex]')
          if (!eq) return
          e.preventDefault()
          const pos = formulaSpan(root.current!, eq)
          if (pos) show({ pos, x: e.clientX, y: e.clientY, equation: true })
        }}
        onKeyDown={(e) => {
          const mask = (e.target as HTMLElement).dataset.mask
          if (mask && [' ', 'Enter'].includes(e.key)) {
            e.preventDefault()
            toggle(mask)
          }
        }}
        onContextMenu={(e) => {
          const id = (e.target as Element).closest<HTMLElement>('[data-mask]')?.dataset.mask
          if (id) {
            e.preventDefault()
            show({ remove: id, x: e.clientX, y: e.clientY })
          }
        }}
      />
      {tool &&
        createPortal(
          <button
            className="selection-tool"
            style={{
              left: Math.max(80, Math.min(innerWidth - 80, tool.x)),
              top: tool.touchTop ?? (tool.y < 60 ? tool.y + 36 : tool.y - 49),
            }}
            onPointerDown={(e) => e.preventDefault()}
            onClick={apply}
          >
            {tool.remove ? (
              <>
                <Eraser />
                移除遮盖
              </>
            ) : (
              <>
                <Highlighter />
                {tool.equation ? '遮盖公式' : '添加遮盖'}
              </>
            )}
          </button>,
          document.body,
        )}
    </>
  )
}

// Locate selected Markdown by inserting two sentinels during a temporary
// render. Fall back to whole formula bounds when the selection is inside TeX.
function sourceSpan(source: string, a: number, b: number) {
  const original = plain(source)
  const sentinel = plain(source.slice(0, a) + '\ue000' + source.slice(a, b) + '\ue001' + source.slice(b))
  const start = sentinel.indexOf('\ue000'),
    end = sentinel.indexOf('\ue001') - 1
  if (start >= 0 && end > start && sentinel.replace(/[\ue000\ue001]/g, '') === original) return { start, end }
  const root = document.createElement('div')
  root.innerHTML = renderMarkdown(source)
  let cursor = 0
  for (const eq of root.querySelectorAll<HTMLElement>('[data-tex]')) {
    const tex = eq.dataset.tex!
    const offset = source.indexOf(tex, cursor)
    if (offset < 0) continue
    cursor = offset + tex.length
    if (a >= offset - 2 && b <= cursor + 2) {
      const part = source.slice(a, b)
      const pos = formulaSpan(root, eq)
      if (!pos) break
      if (a >= offset && b <= cursor) {
        const formula = original.slice(pos.start, pos.end)
        const sub = plain('$' + part + '$')
        const k = formula.indexOf(sub)
        if (k !== -1 && sub && formula.lastIndexOf(sub) === k)
          return { start: pos.start + k, end: pos.start + k + sub.length }
        if (a !== offset || b !== cursor) return
      }
      return pos
    }
  }
  const sub = plain(source.slice(a, b))
  const k = original.indexOf(sub)
  if (k !== -1 && sub && original.lastIndexOf(sub) === k) return { start: k, end: k + sub.length }
}

export function Editor({
  face,
  change,
  notice,
  label,
  preview,
  sourceMode,
  shown,
  toggle,
  onImage,
}: {
  face: FaceData
  preview: boolean
  sourceMode: boolean
  shown: Set<string>
  toggle: (id: string) => void
  change: (face: FaceData) => void
  notice: (msg: string) => void
  label: string
  onImage: (index: number) => void
}) {
  const [span, setSpan] = useState<Span>()
  const { quiet } = useContext(Controls)
  const state = span ? coverage(face.masks, span) : undefined
  useLayoutEffect(() => setSpan(undefined), [sourceMode])
  const area = useRef<HTMLTextAreaElement>(null)
  const base = useRef(face)
  const viewport = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const frame = useRef(0)
  const anchor = useRef<[string, string]>(['', ''])
  function drawCaret() {
    cancelAnimationFrame(frame.current)
    if (!viewport.current) return
    frame.current = requestAnimationFrame(() => {
      const box = viewport.current
      const line = marker.current
      const prose = box?.querySelector<HTMLElement>('.prose')
      if (!box || !line || !prose) return
      const [before, after] = anchor.current
      const { parts, text } = indexText(prose)
      const offset = locateCaret(text, before, after)
      const part = parts.find((part) => part.end >= offset) || parts.at(-1)
      line.hidden = true
      if (!part) return
      const range = document.createRange()
      range.setStart(part.node, Math.max(0, Math.min(offset - part.start, part.node.length)))
      range.collapse(true)
      const r = range.getBoundingClientRect()
      const bounds = box.getBoundingClientRect()
      if (!r.height || r.left < bounds.left || r.left > bounds.right) return
      line.style.left = r.left - bounds.left + box.scrollLeft + 'px'
      line.style.top = r.top - bounds.top + box.scrollTop + 'px'
      line.style.height = r.height + 'px'
      line.hidden = false
      if (r.bottom > bounds.bottom - 26 || r.top < bounds.top + 10)
        box.scrollTop += r.top - bounds.top - bounds.height * 0.55
    })
  }
  function caret(before: string, after: string) {
    anchor.current = [before, after]
    drawCaret()
  }
  function sourceCaret() {
    const el = area.current
    if (!el) return
    setSpan(
      el.selectionStart !== el.selectionEnd
        ? sourceSpan(el.value, el.selectionStart, el.selectionEnd)
        : undefined,
    )
    if (!preview) return
    const pos = el.selectionEnd
    caret(plain(el.value.slice(0, pos)), plain(el.value.slice(pos)))
  }
  useEffect(() => {
    const el = area.current
    if (!el) return
    el.addEventListener('select', sourceCaret)
    return () => el.removeEventListener('select', sourceCaret)
  }, [sourceMode, preview])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  useLayoutEffect(() => {
    if (preview && anchor.current.some(Boolean)) drawCaret()
  }, [face, preview])
  function replace(value: string) {
    change(changeSource({ ...base.current, imageMasks: face.imageMasks }, value))
  }
  function insertPicture(url: string, alt: string) {
    const el = area.current
    if (!el) return
    const md = imageMarkdown(url, alt)
    const pos = el.selectionStart + md.length
    el.setRangeText(md, el.selectionStart, el.selectionEnd, 'end')
    replace(el.value)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }
  async function pastePicture(file: File) {
    try {
      const { url, alt } = await prepareImage(file)
      insertPicture(url, alt)
    } catch (e) {
      notice(e instanceof Error ? e.message : '插入图片失败')
    }
  }
  function insert(prefix: string, suffix = '', fallback = '') {
    const el = area.current!
    const { selectionStart: a, selectionEnd: b, value } = el
    const inner = value.slice(a, b) || fallback
    const next = value.slice(0, a) + prefix + inner + suffix + value.slice(b)
    replace(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(a + prefix.length, a + prefix.length + inner.length)
    })
  }
  function cover(clear = state === '已遮盖') {
    if (!span) return notice('请先选中文字或公式，复杂语法可在预览中划选')
    const next = {
      ...face,
      masks: clear ? clearSpan(face.masks, span, plain(face.source)) : addMask(face.masks, span),
    }
    change(next)
    base.current = next
    notice(clear ? '已清除选区遮盖' : '已添加遮盖')
  }
  return (
    <div className={preview ? 'editor-layout with-live' : 'editor-layout'}>
      <div className="editor" translate={quiet ? 'no' : undefined}>
        {sourceMode ? (
          <>
            <div className="editor-caption">Markdown 源码</div>
            <div className="format" onMouseDown={(e) => e.preventDefault()}>
              <button title="小标题" onClick={() => insert('### ', '', '小标题')}>
                <Heading2 />
              </button>
              <button title="加粗" onClick={() => insert('**', '**', '加粗文字')}>
                <Bold />
              </button>
              <button title="列表" onClick={() => insert('- ', '', '列表项')}>
                <List />
              </button>
              <button title="数学公式" onClick={() => insert('$', '$', 'a^2+b^2=c^2')}>
                <Sigma />
              </button>
              <ImageInput insert={insertPicture} />
              <button
                title="表格"
                onClick={() => insert('\n\n| 名称 | 含义 |\n| --- | --- |\n| 内容 | 说明 |\n\n')}
              >
                <Table2 />
              </button>
              <button onClick={() => cover()} title="选中内容后添加或移除遮盖">
                <Highlighter />
                遮盖
              </button>
            </div>
            <textarea
              ref={area}
              spellCheck={false}
              aria-label={label + ' Markdown'}
              placeholder={'在这里输入 Markdown 内容…\n\n支持 $行内公式$、$$独立公式$$ 和表格。'}
              value={face.source}
              onPaste={(e) => {
                const file = e.clipboardData.files[0]
                if (!file?.type.startsWith('image/')) return
                e.preventDefault()
                void pastePicture(file)
              }}
              onDrop={(e) => {
                const file = e.dataTransfer.files[0]
                if (!file) return
                e.preventDefault()
                void pastePicture(file)
              }}
              onChange={(e) => {
                replace(e.target.value)
                sourceCaret()
              }}
              onFocus={sourceCaret}
              onSelect={sourceCaret}
            />
          </>
        ) : (
          <RichText
            imageMasks={face.imageMasks}
            onImage={onImage}
            masks={face.masks}
            source={face.source}
            onChange={replace}
            label={label}
            onCaret={caret}
            onRange={setSpan}
            onCover={() => cover()}
          />
        )}
        <div className="editor-end" onMouseDown={(e) => e.preventDefault()}>
          {state ? (
            <div className="selection-status">
              <b aria-live="polite">{state}</b>
              {state !== '已遮盖' && <button onClick={() => cover(false)}>添加遮盖</button>}
              {state !== '未遮盖' && (
                <button onClick={() => cover(true)}>
                  <Eraser />
                  清除遮盖
                </button>
              )}
            </div>
          ) : (
            <span>{sourceMode ? 'Markdown' : '富文本编辑'}</span>
          )}
          <span>{maskCount(face)} 处遮盖</span>
        </div>
      </div>
      {preview && (
        <div className="live-preview">
          <div className="editor-caption">
            实时预览<small>可直接划选遮盖</small>
          </div>
          <div className="live-scroll" ref={viewport}>
            {face.source.trim() ? (
              <Content
                onImage={onImage}
                face={face}
                change={(next) => {
                  base.current = next
                  change(next)
                }}
                shown={shown}
                toggle={toggle}
              />
            ) : (
              <span className="live-empty">输入内容后，这里会同步显示卡面。</span>
            )}
            <div className="preview-caret" ref={marker} hidden />
          </div>
        </div>
      )}
    </div>
  )
}

function nearest(value: string, needle: string, offset: number) {
  if (!needle) return -1
  let best = -1
  for (let i = value.indexOf(needle); i >= 0; i = value.indexOf(needle, i + 1)) {
    if (best < 0 || Math.abs(i - offset) < Math.abs(best - offset)) best = i
    if (i >= offset) break
  }
  return best
}
function locateCaret(value: string, before: string, after: string) {
  if (value.startsWith(before)) return before.length
  if (!after || value.endsWith(after)) return Math.max(0, value.length - after.length)
  for (const n of [32, 12, 5, 2, 1]) {
    const left = before.slice(-n)
    const i = nearest(value, left, before.length - left.length)
    if (i >= 0) return i + left.length
    const j = nearest(value, after.slice(0, n), before.length)
    if (j >= 0) return j
  }
  return Math.min(before.length, value.length)
}
