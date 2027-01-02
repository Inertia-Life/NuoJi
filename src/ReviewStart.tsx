import { Controls } from './Controls'
import { useContext, useEffect, useRef, useState } from 'react'
import { ListChecks, CalendarClock, ChevronRight, Layers3, Settings2, X } from 'lucide-react'
import type { Card } from './model'
import type { Round } from './review'

export function useReviewClock(cards: Card[]) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer = 0
    function refresh() {
      window.clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      let delay = 60000
      for (const c of cards) {
        const due = c.review?.dueAt
        if (due && due > time) delay = Math.min(delay, due - time)
      }
      timer = window.setTimeout(refresh, delay)
    }
    refresh()
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [cards])
  return now
}

type Props = {
  immersive: boolean
  prefer: (value: boolean) => void
  project: string
  query: string
  selected: number
  choose: () => void
  title: string
  total: number
  due: number
  start: (mode: Round['mode']) => void
  settings: () => void
  close: () => void
}
export function ReviewStart({
  project,
  query,
  selected,
  choose,
  title,
  total,
  due,
  start,
  settings,
  close,
  immersive,
  prefer,
}: Props) {
  const { hint } = useContext(Controls)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dlg = ref.current!
    dlg.showModal()
    return () => dlg.close()
  }, [])
  return (
    <dialog
      className="modal review-start"
      ref={ref}
      aria-label="背诵模式"
      onCancel={close}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
      }}
    >
      <header>
        <h2>背诵模式</h2>
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      <div className="study-scope">
        <small>当前列表 · {project}</small>
        <strong>{title}</strong>
        {query && <small>搜索「{query}」</small>}
      </div>
      {(['all', 'due'] as const).map((mode) => {
        const all = mode === 'all'
        const name = all ? '背诵全部' : '背诵过期'
        return (
          <button
            key={mode}
            className={'start-choice ' + mode}
            aria-label={name}
            disabled={!(all ? total : due)}
            onClick={() => start(mode)}
          >
            {all ? <Layers3 /> : <CalendarClock />}
            <span>
              <strong>{name}</strong>
              <small>
                {all ? '练习当前列表中的全部卡片' : due ? '只练习已到复习时间的卡片' : '当前列表暂无到期卡片'}
              </small>
            </span>
            <b>{all ? total : due} 张</b>
            <ChevronRight />
          </button>
        )
      })}
      <button className="start-choice free" aria-label="自由选择" onClick={choose}>
        <ListChecks />
        <span>
          <strong>自由选择</strong>
          <small>返回宫格，多选要背诵的卡片</small>
        </span>
        <ChevronRight />
      </button>
      {selected > 0 && (
        <button className="primary selected-choice" onClick={() => start('selected')}>
          背诵所选 · {selected} 张
        </button>
      )}
      <div className="review-options">
        <label>
          <input type="checkbox" checked={immersive} onChange={(e) => prefer(e.target.checked)} />
          沉浸模式
        </label>
        <button className="review-config" onClick={settings}>
          <Settings2 />
          复习设置
        </button>
      </div>
      <p className="gesture-help">
        左滑记住，右滑不确定。按 {hint('2')} 记住，按 {hint('1')} 归零再练。
      </p>
    </dialog>
  )
}
