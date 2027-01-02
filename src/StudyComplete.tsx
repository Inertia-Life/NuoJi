import { useEffect, useRef, type CSSProperties } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import type { SyncState } from './SyncDialog'
import './studyComplete.css'

function Celebration() {
  const colors = ['#ffa78b', '#56c29a', '#ffca5d', '#8cb7f5', '#b4d66e']
  return (
    <div className="study-award" aria-hidden="true">
      {Array.from({ length: 30 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: ((i * 37) % 100) + '%',
              background: colors[i % colors.length],
              animationDelay: ((i * 79) % 680) + 'ms',
              '--drift': ((i * 53) % 86) - 43 + 'px',
            } as CSSProperties
          }
        />
      ))}
      <svg viewBox="0 0 300 190" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <ellipse className="award-shadow" cx="150" cy="167" rx="65" ry="8" fill="#d0eddb" />
        <path d="M55 112l-10-2m28-58-8-8m164 3 7-10m10 27 13-5" stroke="#69bf97" strokeWidth="4" />
        <path
          className="award-spark"
          d="M49 63q1 13 12 14-11 1-12 14-1-13-12-14 11-1 12-14ZM254 104q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11ZM198 29q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z"
          fill="#ffcf63"
          stroke="#efa74f"
          strokeWidth="1.7"
        />
        <circle cx="78" cy="135" r="3" fill="#ffac8e" />
        <circle cx="101" cy="36" r="3.5" fill="#8bceab" />
        <circle cx="227" cy="140" r="4" fill="#ffac8e" />
        <g className="award-jump" stroke="#285647" strokeWidth="3">
          <path
            d="M150 54C122 51 105 75 94 94 67 73 60 101 86 115 75 153 90 165 148 163 201 166 227 159 215 116 241 100 232 75 206 95 191 66 176 52 150 54Z"
            fill="#fffefa"
          />
          <path d="M86 126q0 35 63 34t65-33q-10 24-64 22t-64-23" fill="#f0f4df" stroke="none" />
          <g className="award-sprout">
            <path d="M149 54q-27 0-28-20 23-1 28 20Z" fill="#aadc84" />
            <path d="M149 54q3-26 32-26-4 25-32 26Z" fill="#6acf95" />
            <path d="M151 52l15-13" strokeWidth="2" />
          </g>
          <path d="M116 96q6-11 13 0m42 0q6-11 13 0" strokeWidth="4.5" />
          <path d="M141 100q9 4 18 0-1 15-9 15t-9-15Z" fill="#ff997e" />
          <path d="M106 105h10m68 0h10" strokeWidth="7" stroke="#ffb6a2" />
          <path d="M113 120l37 18 37-18-8 21-29 10-29-10Z" fill="#5fcea4" strokeWidth="2.5" />
          <circle cx="150" cy="147" r="20" fill="#ffbd50" />
          <circle cx="150" cy="147" r="15" fill="#ffdc74" stroke="#fff2bb" strokeWidth="2" />
          <path
            d="M150 135l4 8 8 1-6 6 1 8-7-4-7 4 1-8-6-6 8-1Z"
            fill="#fffdf2"
            stroke="#e99836"
            strokeWidth="1.7"
          />
        </g>
      </svg>
    </div>
  )
}

type Props = { total: number; retries: number; close: () => void; again: () => void; sync: SyncState }

const reviewSync = {
  off: '记忆进度仅保留在本机',
  connecting: '正在连接云端',
  pending: '记忆进度待同步',
  syncing: '正在同步记忆进度…',
  ok: '记忆进度已同步',
  offline: '记忆进度待联网同步',
  paused: '记忆进度同步已暂停',
  error: '同步失败，请查看云同步设置',
}

export function StudyComplete({ total, retries, close, again, sync }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="study-complete"
      ref={dialog}
      aria-labelledby="study-complete-title"
      aria-describedby="study-complete-summary"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <Celebration />
      <h2 id="study-complete-title">太棒了，这一轮全通过！</h2>
      <p id="study-complete-summary">
        本轮完成 <b>{total}</b> 张卡片
        {retries ? (
          <>
            ，加练了 <b>{retries}</b> 次
          </>
        ) : (
          '，一次通过'
        )}
      </p>
      <small className="review-sync" role="status" data-status={sync.status}>
        {reviewSync[sync.status]}
      </small>
      <footer>
        <button className="primary" onClick={close}>
          <Check />
          结束背诵
        </button>
        <button className="secondary" onClick={again}>
          <RotateCcw />
          再来一轮
        </button>
      </footer>
    </dialog>
  )
}
