import { useEffect, useRef } from 'react'
import { path, type Project, type Card } from './model'
import { moveCategory, reorderCards } from './ordering'

type Source =
  { kind: 'cards'; ids: string[]; label: string } | { kind: 'category'; id: string; label: string }
type Placement = 'before' | 'after' | 'inside' | 'blocked'
type Drop = {
  row: HTMLElement
  placement: Placement
  hint: string
  commit?: () => void
}
type Options = {
  project: Project
  ordered: Card[]
  selected: string[] | null
  reorder: (next: Project) => void
  assign: (ids: string[], category: string | null) => void
  expand: (id: string) => void
  openTree: () => void
  notice: (s: string) => void
}

export function useSidebarDrag({
  project: p,
  ordered,
  selected,
  reorder,
  assign,
  expand,
  openTree,
  notice,
}: Options) {
  const ghost = useRef<HTMLDivElement>(null)
  const cancel = useRef<(() => void) | null>(null)
  useEffect(() => () => cancel.current?.(), [p])

  useEffect(() => {
    const gridDown = (event: PointerEvent) => {
      const el = event.target as Element
      const panel = document.querySelector<HTMLElement>('.side-shell aside')
      if (panel && el.closest('.grid-open')) start(event, panel)
    }
    document.addEventListener('pointerdown', gridDown)
    return () => document.removeEventListener('pointerdown', gridDown)
  })
  function destination(source: Source, element: Element, x: number, y: number): Drop | null {
    const row = element.closest<HTMLElement>('[data-folder],[data-listing],[data-zone]')
    if (!row) return null
    const { folder, listing, zone } = row.dataset
    const box = row.getBoundingClientRect()
    const grid = row.classList.contains('grid-card')
    const fraction = grid ? (x - box.left) / box.width : (y - box.top) / box.height
    const name = row.querySelector('.truncate')?.textContent
    if (source.kind === 'cards') {
      const ids = source.ids
      if (folder || zone === 'none' || zone === 'tree') {
        return {
          row,
          placement: 'inside',
          hint: folder ? '移入「' + name + '」' : '移至未分类',
          commit: () => assign(ids, folder || null),
        }
      }
      if (!listing || ids.includes(listing)) return null
      // Dropping in the exact center moves past the target in the direction of travel.
      const down = ordered.findIndex((c) => c.id === ids[0]) < ordered.findIndex((c) => c.id === listing)
      const placement = fraction < (down ? 0.46 : 0.54) ? 'before' : 'after'
      return {
        row,
        placement,
        hint: placement === 'before' ? '插到前面' : '插到后面',
        commit() {
          const cards = reorderCards(ordered, ids, listing, placement)
          if (cards !== ordered) reorder({ ...p, cards })
        },
      }
    }
    const root = zone === 'all' || zone === 'tree'
    if ((!folder && !root) || folder === source.id) return null
    if (folder && path(p, folder).some((cat) => cat.id === source.id)) {
      return { row, placement: 'blocked', hint: '不能移入自己的子分类' }
    }
    const placement = root ? 'inside' : fraction < 0.27 ? 'before' : fraction > 0.73 ? 'after' : 'inside'
    const hint = root
      ? '移至顶层'
      : placement === 'inside'
        ? '成为「' + name + '」的子分类'
        : placement === 'before'
          ? '插到同级上方'
          : '插到同级下方'
    return {
      row,
      placement,
      hint,
      commit() {
        const categories = moveCategory(p.categories, source.id, folder || null, placement)
        if (categories !== p.categories) reorder({ ...p, categories })
        if (folder && placement === 'inside') expand(folder)
      },
    }
  }

  // Pointer capture keeps moves working across both scrolling lists. Hit testing
  // still uses the physical pointer location. No data changes until pointerup.
  function start(event: PointerEvent, panel: HTMLElement) {
    const origin = event.target as HTMLElement
    if (!event.isPrimary || event.button !== 0 || origin.closest('.row-tools,.tree-arrow')) return
    const trigger = origin.closest<HTMLElement>('[data-folder],[data-listing]')
    const app = panel.closest<HTMLElement>('.app')!
    if (!trigger || !ghost.current) return
    if (event.pointerType === 'touch' && !origin.closest('.drag-handle')) return
    const { folder, listing } = trigger.dataset
    const title =
      (trigger.querySelector('.grid-title') || trigger.querySelector('.truncate'))?.textContent || '未命名'
    let source: Source
    if (folder) source = { kind: 'category', id: folder, label: title }
    else if (listing) {
      const ids = selected?.includes(listing) ? selected : [listing]
      source = { kind: 'cards', ids, label: ids.length > 1 ? ids.length + ' 张卡片' : title }
    } else return
    const { clientX: startX, clientY: startY, pointerId } = event
    const popup = ghost.current
    const listeners = new AbortController()
    const signal = listeners.signal
    let x = startX,
      y = startY,
      active = false,
      frame = 0,
      hoverTimer = 0
    let over: Drop | null = null
    let sources: HTMLElement[] = [trigger]
    function present(next: Drop | null) {
      if (next?.row === over?.row && next?.placement === over?.placement) return
      clearTimeout(hoverTimer)
      if (over) delete over.row.dataset.drop
      over = next
      if (next) {
        next.row.dataset.drop = next.placement
        if (next.placement === 'inside') {
          const { folder, zone } = next.row.dataset
          if (folder && next.row.querySelector('[aria-expanded=false]'))
            hoverTimer = window.setTimeout(() => expand(folder), 550)
          if (zone === 'tree') hoverTimer = window.setTimeout(openTree, 450)
        }
      }
      popup.dataset.blocked = String(next?.placement === 'blocked')
      popup.textContent = next
        ? (source.kind === 'cards' && source.ids.length > 1 ? source.ids.length + ' 张 · ' : '') + next.hint
        : source.label
    }
    function scan() {
      cancelAnimationFrame(frame)
      const hit = document.elementFromPoint(x, y)
      if (!hit || (!panel.contains(hit) && !hit.closest('.show-grid'))) {
        present(null)
        return
      }
      const scroller = hit.closest<HTMLElement>('.scroller,.show-grid')
      let target: Element = hit
      if (scroller) {
        const rect = scroller.getBoundingClientRect()
        const edge = Math.min(24, rect.height / 5)
        const velocity = Math.max(0, y - rect.bottom + edge) - Math.max(0, rect.top + edge - y)
        if (velocity) {
          const top = scroller.scrollTop
          scroller.scrollTop += Math.sign(velocity) * Math.ceil(Math.abs(velocity) * 0.32)
          if (top !== scroller.scrollTop) frame = requestAnimationFrame(scan)
        }
        // Include the narrow gaps and the free space below the last row.
        if (
          !scroller.classList.contains('show-grid') &&
          (hit === scroller || hit.matches('.tree-item,.listing-row'))
        ) {
          const rows = [...scroller.querySelectorAll<HTMLElement>('[data-folder],[data-listing],[data-zone]')]
          const next = rows.find((el) => el.getBoundingClientRect().bottom >= y)
          target = next || rows.at(-1) || hit
        }
      }
      present(destination(source, target, x, y))
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (!active) {
        if (Math.hypot(x - startX, y - startY) < 5) return
        active = true
        app.setPointerCapture(pointerId)
        panel.dataset.dragging = source.kind
        popup.textContent = source.label
        popup.hidden = false
        if (source.kind === 'cards') {
          const moving = new Set(source.ids)
          sources = [...app.querySelectorAll<HTMLElement>('[data-listing]')].filter((el) =>
            moving.has(el.dataset.listing!),
          )
        }
        sources.forEach((el) => el.classList.add('moving'))
      }
      e.preventDefault()
      scan()
      popup.style.left = Math.max(6, Math.min(x + 15, innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = (y + 62 < innerHeight ? y + 15 : y - 50) + 'px'
    }
    function stop() {
      listeners.abort()
      clearTimeout(hoverTimer)
      cancelAnimationFrame(frame)
      if (app.hasPointerCapture(pointerId)) app.releasePointerCapture(pointerId)
      delete panel.dataset.dragging
      if (over) delete over.row.dataset.drop
      sources.forEach((el) => el.classList.remove('moving'))
      popup.hidden = true
      cancel.current = null
    }
    function up(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      if (active) {
        x = e.clientX
        y = e.clientY
        scan()
      }
      const target = over
      stop()
      if (target?.placement === 'blocked') notice(target.hint)
      else target?.commit?.()
    }
    cancel.current = stop
    window.addEventListener('pointermove', move, { signal, passive: false })
    window.addEventListener('pointerup', up, { signal })
    window.addEventListener('pointercancel', stop, { signal })
    window.addEventListener('blur', stop, { signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (!active) return
        if (e.key === 'Escape') {
          stop()
          notice('已取消拖动')
        }
        e.stopImmediatePropagation()
        if (!e.ctrlKey && !e.metaKey) e.preventDefault()
      },
      { capture: true, signal },
    )
  }
  return { start, ghost }
}
