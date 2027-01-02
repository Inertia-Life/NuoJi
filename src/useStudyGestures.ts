import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export function useImmersion(practice: boolean, notice: (message: string) => void) {
  const [immersive, set] = useState(false)
  const requested = useRef(false)
  function leave() {
    set(false)
    if (requested.current && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    requested.current = false
  }
  function enter() {
    set(true)
    if (document.fullscreenElement) return
    const fallback = () => notice('浏览器暂不支持全屏，已切换精简界面')
    if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) return fallback()
    requested.current = true
    void document.documentElement.requestFullscreen().catch(() => {
      requested.current = false
      fallback()
    })
  }
  useEffect(() => {
    const change = () => {
      if (!document.fullscreenElement && requested.current) {
        requested.current = false
        set(false)
      }
    }
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  useEffect(() => {
    if (!practice) leave()
  }, [practice])
  return { immersive, enter, leave }
}

// Touch listeners let the browser scroll vertically and zoom natively. A swipe
// only takes ownership after the direction is clear and no text is selected.
export function useStudySwipe(
  root: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  cardId: string | undefined,
  rate: (ok: boolean) => void,
) {
  const latest = useRef(rate)
  useLayoutEffect(() => {
    latest.current = rate
  })
  useLayoutEffect(() => {
    if (!enabled) return
    const workspace = root.current
    const paper = workspace?.querySelector<HTMLElement>('.paper')
    if (!workspace || !paper) return
    const node = paper
    const style = workspace.style
    let drag:
      { x: number; y: number; dx: number; start: number; deadZone: number; threshold: number } | undefined
    let timer = 0
    let busy = false
    let suppressUntil = 0
    function resetFeedback() {
      style.removeProperty('--swipe-progress')
      node.style.removeProperty('--swipe')
      node.removeAttribute('data-grade')
      node.removeAttribute('data-ready')
    }
    function clear() {
      drag = undefined
      resetFeedback()
      node.classList.remove('swiping', 'graded')
    }
    function start(e: TouchEvent) {
      if (busy) return
      clear()
      if (
        e.touches.length !== 1 ||
        !window.getSelection()?.isCollapsed ||
        document.querySelector('dialog[open],.selection-tool')
      )
        return
      const target = e.target as HTMLElement
      if (target.closest('.divider,button:not(.image-answer),a,input,.face-heading')) return
      const box = target.closest('.table-viewport,.math-block,pre')
      if (box && box.scrollWidth > box.clientWidth + 2) return
      const { clientX: x, clientY: y } = e.touches[0]
      if (x < 20 || x > innerWidth - 20) return
      const width = node.clientWidth
      drag = {
        x,
        y,
        dx: 0,
        start: performance.now(),
        deadZone: Math.min(56, width * 0.13),
        threshold: Math.min(136, width * 0.27),
      }
    }
    function move(e: TouchEvent) {
      if (!drag) return
      if (e.touches.length !== 1 || !window.getSelection()?.isCollapsed || !e.cancelable) return clear()
      const dx = e.touches[0].clientX - drag.x,
        dy = e.touches[0].clientY - drag.y
      if (!drag.dx) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
        if (Math.abs(dx) < Math.abs(dy) * 1.6 || performance.now() - drag.start > 500) return clear()
      }
      e.preventDefault()
      drag.dx = dx
      node.classList.add('swiping')
      const { deadZone, threshold } = drag
      const distance = Math.abs(dx)
      if (distance < deadZone) return resetFeedback()
      const progress = Math.min(1, (distance - deadZone) / (threshold - deadZone))
      style.setProperty('--swipe-progress', progress * 100 + '%')
      node.dataset.grade = dx < 0 ? 'yes' : 'no'
      node.toggleAttribute('data-ready', distance >= threshold)
      node.style.setProperty('--swipe', Math.sign(dx) * (distance - deadZone) * 0.82 + 'px')
    }
    function end() {
      if (!drag) return
      const { dx } = drag
      drag = undefined
      // The release action and the solid badge must agree even after reversing.
      if (!node.hasAttribute('data-ready') || !window.getSelection()?.isCollapsed) return clear()
      const ok = dx < 0
      suppressUntil = performance.now() + 410
      busy = true
      node.classList.remove('swiping')
      node.classList.add('graded')
      node.style.setProperty('--swipe', ok ? '-110vw' : '110vw')
      timer = window.setTimeout(
        () => {
          clear()
          busy = false
          latest.current(ok)
        },
        matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 185,
      )
    }
    function cancel() {
      if (!busy) clear()
    }
    function click(e: MouseEvent) {
      if (performance.now() < suppressUntil) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    node.addEventListener('touchstart', start, { passive: true })
    node.addEventListener('touchmove', move, { passive: false })
    node.addEventListener('touchend', end)
    node.addEventListener('touchcancel', cancel)
    node.addEventListener('click', click, true)
    return () => {
      clearTimeout(timer)
      clear()
      node.removeEventListener('touchstart', start)
      node.removeEventListener('touchmove', move)
      node.removeEventListener('touchend', end)
      node.removeEventListener('touchcancel', cancel)
      node.removeEventListener('click', click, true)
    }
  }, [enabled, cardId, root])
}
