import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  Eye,
  EyeOff,
  Hand,
  Image as ImageIcon,
  Minus,
  MoveHorizontal,
  Plus,
  SquareDashed,
  Trash2,
  X,
} from 'lucide-react'
import type { ImageMask, ImageRect } from './document'
import './imagePanel.css'

type Props = {
  src: string
  alt: string
  masks: ImageMask[]
  shown: Set<string>
  active?: string
  studyOnly?: boolean
  onToggleAll?: (visible: boolean) => void
  onAdd: (rect: ImageRect) => void
  onRemove: (id: string) => void
  onToggle: (id: string) => void
  close: () => void
}
type Gesture = {
  pointer: number
  pan: boolean
  x: number
  y: number
}
const scales = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 600]
const clamp = (v: number) => Math.max(0, Math.min(1, v))
const box = (rect: ImageRect) => ({
  left: rect.x * 100 + '%',
  top: rect.y * 100 + '%',
  width: rect.width * 100 + '%',
  height: rect.height * 100 + '%',
})

export function ImagePanel(props: Props) {
  return createPortal(<ImageTools key={props.src} {...props} />, document.body)
}

function ImageTools({
  src,
  alt,
  masks,
  shown,
  active,
  onAdd,
  onRemove,
  onToggle,
  close,
  studyOnly = false,
  onToggleAll,
}: Props) {
  const [scale, setScale] = useState(100)
  const [study, setStudy] = useState(studyOnly)
  const [pan, setPan] = useState(studyOnly)
  const lastTap = useRef<{ x: number; y: number; time: number } | undefined>(undefined)
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ length: number; scale: number; x: number; y: number } | null>(null)
  const tap = useRef<{ x: number; y: number } | null>(null)
  const anchor = useRef<{ x: number; y: number } | null>(null)
  const previous = masks.findLast((m) => shown.has(m.id))
  const next = masks.find((m) => !shown.has(m.id))
  function switchMode(value: boolean) {
    setStudy(value)
    setPan(value)
    lastTap.current = undefined
  }
  useLayoutEffect(() => switchMode(studyOnly), [studyOnly])
  const [failed, setFailed] = useState(false)
  const [pending, preview] = useState<ImageRect>()
  const panel = useRef<HTMLElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const center = useRef<{ x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    // Leave the rich text field so shortcuts apply to the card while the panel is open.
    panel.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || document.querySelector('dialog[open]')) return
      e.preventDefault()
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [close])

  function follow() {
    const target = canvas.current?.querySelector('.is-current')
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    panel.current?.querySelector('.image-patch-row.is-current')?.scrollIntoView({ block: 'nearest' })
  }
  useLayoutEffect(follow, [active])

  function zoom(value: number) {
    const view = viewport.current!
    if (!canvas.current || value === scale || gesture.current) return
    center.current = {
      x: (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth,
      y: (view.scrollTop + view.clientHeight / 2) / view.scrollHeight,
    }
    setScale(value)
  }
  useLayoutEffect(() => {
    const view = viewport.current!
    if (anchor.current && pinch.current && canvas.current) {
      const r = canvas.current.getBoundingClientRect()
      view.scrollLeft += r.left + pinch.current.x * r.width - anchor.current.x
      view.scrollTop += r.top + pinch.current.y * r.height - anchor.current.y
      return
    }
    if (!center.current) return
    view.scrollLeft = view.scrollWidth * center.current.x - view.clientWidth / 2
    view.scrollTop = view.scrollHeight * center.current.y - view.clientHeight / 2
    center.current = null
  }, [scale])

  function fingers() {
    const [a, b] = [...touches.current.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, length: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if ((e.button !== 0 && e.button !== 1) || !canvas.current) return
    const drag = pan || e.button === 1
    const bounds = canvas.current.getBoundingClientRect()
    const view = e.currentTarget
    if (!bounds.height || !bounds.width) return
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size === 2) {
        const point = fingers()
        anchor.current = point
        pinch.current = {
          length: point.length,
          scale,
          x: clamp((point.x - bounds.left) / bounds.width),
          y: clamp((point.y - bounds.top) / bounds.height),
        }
        gesture.current = null
        preview(undefined)
        tap.current = null
        lastTap.current = undefined
        for (const id of touches.current.keys()) view.setPointerCapture(id)
        return
      }
    }
    if (!e.isPrimary || (e.target as Element).closest('.image-patch')) return
    tap.current = study && e.target === canvas.current ? { x: e.clientX, y: e.clientY } : null
    if (!drag && (e.target !== canvas.current || !canvas.current.querySelector('img')?.naturalWidth)) return
    gesture.current = {
      pointer: e.pointerId,
      pan: drag,
      x: drag ? e.clientX + view.scrollLeft : clamp((e.clientX - bounds.left) / bounds.width),
      y: drag ? e.clientY + view.scrollTop : clamp((e.clientY - bounds.top) / bounds.height),
    }
    e.preventDefault()
    view.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current
    if (!g || g.pointer !== e.pointerId || !canvas.current) return
    if (g.pan) {
      if (tap.current && Math.hypot(tap.current.x - e.clientX, tap.current.y - e.clientY) > 8)
        tap.current = null
      e.currentTarget.scrollLeft = g.x - e.clientX
      e.currentTarget.scrollTop = g.y - e.clientY
      return
    }
    const bounds = canvas.current.getBoundingClientRect()
    const x = clamp((e.clientX - bounds.left) / bounds.width)
    const y = clamp((e.clientY - bounds.top) / bounds.height)
    return { x: Math.min(g.x, x), y: Math.min(g.y, y), width: Math.abs(g.x - x), height: Math.abs(g.y - y) }
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    if (e.type === 'lostpointercapture' && e.target !== e.currentTarget) return
    touches.current.delete(e.pointerId)
    if (touches.current.size < 2) {
      pinch.current = null
      anchor.current = null
    }
    if (gesture.current?.pointer !== e.pointerId) return
    const rect = e.type === 'pointerup' ? move(e) : undefined
    gesture.current = null
    preview(undefined)
    const image = canvas.current
    if (tap.current && e.type === 'pointerup') {
      const last = lastTap.current
      if (
        last &&
        performance.now() - last.time < 360 &&
        Math.hypot(last.x - e.clientX, last.y - e.clientY) < 32
      )
        switchMode(false)
      else lastTap.current = { ...tap.current, time: performance.now() }
    }
    tap.current = null
    if (image && rect && rect.width * image.clientWidth >= 4 && rect.height * image.clientHeight >= 4)
      onAdd(rect)
  }
  const title = study ? '图片背诵' : '图片遮盖'
  return (
    <section
      className={'image-panel' + (study ? ' image-study' : '')}
      aria-label={title}
      ref={panel}
      tabIndex={-1}
    >
      <header>
        <ImageIcon />
        <h2>{title}</h2>
        <span className="truncate">{alt}</span>
        {!study && studyOnly && (
          <button className="image-return" onClick={() => switchMode(true)}>
            返回背诵
          </button>
        )}
        <button
          className="icon"
          aria-label={'关闭' + title}
          title={'关闭' + title + ' (Esc)'}
          onClick={close}
        >
          <X />
        </button>
      </header>
      <div className="image-panel-tools">
        {study ? (
          <button onClick={() => switchMode(false)}>
            <SquareDashed />
            编辑遮盖
          </button>
        ) : (
          <>
            <button aria-pressed={!pan} onClick={() => setPan(false)}>
              <SquareDashed />
              框选
            </button>
            <button aria-pressed={pan} onClick={() => setPan(true)}>
              <Hand />
              平移
            </button>
          </>
        )}
        <button
          title="缩小"
          aria-label="缩小"
          onClick={() => zoom(scales.findLast((v) => v < scale) ?? 25)}
          disabled={failed || scale <= 25}
        >
          <Minus />
        </button>
        <output aria-label="图片缩放比例">{scale}%</output>
        <button
          title="放大"
          aria-label="放大"
          onClick={() => zoom(scales.find((v) => v > scale) ?? 600)}
          disabled={failed || scale >= 600}
        >
          <Plus />
        </button>
        <button title="适应宽度" aria-label="适应宽度" onClick={() => zoom(100)} disabled={failed}>
          <MoveHorizontal />
          <span>适应宽度</span>
        </button>
      </div>
      <div
        className={'image-panel-view' + (pan ? ' panning' : '')}
        ref={viewport}
        onPointerDown={start}
        onPointerMove={(e) => {
          if (touches.current.has(e.pointerId))
            touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pinch.current) {
            const point = fingers()
            anchor.current = point
            setScale(
              Math.min(
                600,
                Math.max(25, Math.round((pinch.current.scale * point.length) / pinch.current.length)),
              ),
            )
            return
          }
          if (gesture.current?.pointer === e.pointerId) preview(move(e))
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        {failed ? (
          <p role="alert">图片加载失败，请检查原图。</p>
        ) : (
          <div className="image-canvas" style={{ width: scale + '%' }} ref={canvas}>
            <img
              referrerPolicy="no-referrer"
              src={src}
              alt={alt}
              draggable={false}
              onError={() => setFailed(true)}
              onLoad={follow}
            />
            {masks.map((m, i) => (
              <button
                className={'image-patch' + (m.id === active ? ' is-current' : '')}
                key={m.id}
                style={box(m)}
                aria-label={'图片遮盖 ' + (i + 1)}
                aria-pressed={shown.has(m.id)}
                onClick={() => onToggle(m.id)}
              >
                {!shown.has(m.id) && i + 1}
              </button>
            ))}
            {pending && <div className="image-patch draft" style={box(pending)} />}
          </div>
        )}
      </div>
      {study ? (
        <div className="image-recall">
          <div>
            {previous || next
              ? masks.filter((m) => shown.has(m.id)).length + ' / ' + masks.length + ' 已显示 · '
              : ''}
            拖动平移，双击图片编辑遮盖
          </div>
          <button
            className="secondary"
            disabled={!previous}
            onClick={() => previous && onToggle(previous.id)}
          >
            遮盖上一处
          </button>
          <button className="secondary" disabled={!masks.length} onClick={() => onToggleAll?.(!!next)}>
            {next ? '全部显示' : '全部遮盖'}
          </button>
          <button className="primary" disabled={!next} onClick={() => next && onToggle(next.id)}>
            显示下一处
          </button>
        </div>
      ) : (
        <>
          <div className="image-panel-note">
            <strong>{masks.length} 处遮盖</strong>
            <span>
              {pan ? '拖动查看图片，切回框选即可添加遮盖' : '拖动框选，松开即添加。点击遮盖查看答案。'}
            </span>
          </div>
          {!!masks.length && (
            <div className="image-patch-list">
              {masks.map((m, i) => (
                <div className={'image-patch-row' + (m.id === active ? ' is-current' : '')} key={m.id}>
                  <button onClick={() => onToggle(m.id)} aria-pressed={shown.has(m.id)}>
                    {shown.has(m.id) ? <Eye /> : <EyeOff />}遮盖 {i + 1}
                    <span>{shown.has(m.id) ? '已显示' : '已遮盖'}</span>
                  </button>
                  <button
                    className="danger"
                    title={'删除遮盖 ' + (i + 1)}
                    aria-label={'删除遮盖 ' + (i + 1)}
                    onClick={() => onRemove(m.id)}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  )
}
