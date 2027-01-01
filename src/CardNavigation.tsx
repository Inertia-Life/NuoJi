import { useLayoutEffect, useRef, type ReactNode } from 'react'

export function CardNavigation({ practice, children }: { practice: boolean; children: ReactNode }) {
  const nav = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!practice) return
    const bar = nav.current!
    const workspace = bar.closest<HTMLElement>('.workspace')!
    const handle = bar.querySelector<HTMLButtonElement>('.practice-handle')!
    let lift = 0
    let range = 0
    let drag: { id: number; y: number; start: number } | undefined
    let moved = false

    function place(px: number) {
      lift = Math.min(range, Math.max(0, px))
      workspace.style.setProperty('--bar-lift', lift + 'px')
      workspace.style.setProperty('--bar-room', Math.min(lift, range - lift) + 'px')
      workspace.classList.toggle('bar-high', lift > range / 2)
      handle.setAttribute('aria-label', lift ? '移回底部' : '上移背诵栏')
    }
    function measure() {
      const style = getComputedStyle(bar)
      const bottom = parseFloat(style.bottom) || 0
      range =
        style.position === 'fixed' ? Math.max(0, workspace.clientHeight - bar.offsetHeight - bottom - 10) : 0
      place(lift)
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || !range) return
      moved = false
      drag = { id: e.pointerId, y: e.clientY, start: lift }
      // Keep taps on their original button while following a finger outside the bar.
      const target = (e.target as Element).closest('button') || bar
      target.setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent) {
      if (drag?.id !== e.pointerId) return
      const dy = drag.y - e.clientY
      if (!moved && Math.abs(dy) < 6) return
      moved = true
      bar.classList.add('moving')
      place(drag.start + dy)
    }
    function end(e: PointerEvent) {
      if (drag?.id !== e.pointerId) return
      drag = undefined
      bar.classList.remove('moving')
    }
    function click(e: MouseEvent) {
      if (moved && e.detail) {
        e.preventDefault()
        e.stopPropagation()
      } else if (handle.contains(e.target as Node)) {
        place(lift ? 0 : Math.min(160, range))
      }
      moved = false
    }
    const observer = new ResizeObserver(measure)
    observer.observe(workspace)
    observer.observe(bar)
    measure()
    bar.addEventListener('pointerdown', down)
    bar.addEventListener('pointermove', move)
    bar.addEventListener('lostpointercapture', end)
    bar.addEventListener('click', click, true)
    return () => {
      observer.disconnect()
      bar.removeEventListener('pointerdown', down)
      bar.removeEventListener('pointermove', move)
      bar.removeEventListener('lostpointercapture', end)
      bar.removeEventListener('click', click, true)
      workspace.style.removeProperty('--bar-lift')
      workspace.style.removeProperty('--bar-room')
      workspace.classList.remove('bar-high')
    }
  }, [practice])
  return (
    <nav ref={nav} className="pagination" aria-label={practice ? '背诵操作' : '切换卡片'}>
      {practice && <button className="practice-handle" title="上下拖动背诵栏，轻点切换位置" />}
      {children}
    </nav>
  )
}
