import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarClock, Check, CircleCheck, Clock3, TrendingUp, X } from 'lucide-react'
import type { Card, Review } from './model'
import { advanceReview, curveDays, linearDays, resetReview } from './review'
import './reviewDialogs.css'

type BaseProps = { days: number[]; close: () => void }

function ReviewDialog({
  title,
  action,
  close,
  submit,
  children,
  settings = false,
}: {
  title: string
  action: string
  close: () => void
  submit: () => void
  children: ReactNode
  settings?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={'modal review-dialog' + (settings ? ' review-settings' : '')}
      aria-label={title}
      ref={ref}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect()
        if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) close()
      }}
    >
      <header>
        <h2>
          <CalendarClock />
          {title}
        </h2>
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
          close()
        }}
      >
        {children}
        <footer>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button type="submit" className="primary">
            <Check />
            {action}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

export function ReviewSettings({ days, save, close }: BaseProps & { save: (days: number[]) => void }) {
  const [count, setCount] = useState(days.length)
  // Keep any typed intervals if the user shortens the plan and then expands it.
  const [intervals, setIntervals] = useState(() => {
    const plan =
      days.every((d, i) => d === curveDays[i]) && days.some((d, i) => d !== linearDays[i])
        ? curveDays
        : linearDays
    return plan.map((d, i) => String(days[i] ?? d))
  })
  const values = intervals.slice(0, count)
  const matches = (scheme: number[]) => intervals.every((value, i) => Number(value) === scheme[i])
  const invalid = values.some((v) => !Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 3650)
  return (
    <ReviewDialog
      title="复习设置"
      settings
      action="保存设置"
      close={close}
      submit={() => save(values.map(Number))}
    >
      <div className="review-plan-row">
        <label htmlFor="review-length">复习次数</label>
        <select id="review-length" value={count} onChange={(e) => setCount(Number(e.target.value))}>
          {linearDays.map((_, i) => (
            <option value={i + 1} key={i}>
              {i + 1} 次
            </option>
          ))}
        </select>
      </div>
      <div className="review-choice" role="group" aria-label="参考方案">
        <button
          type="button"
          aria-pressed={matches(linearDays)}
          onClick={() => setIntervals(linearDays.map(String))}
        >
          <TrendingUp />
          递增
        </button>
        <button
          type="button"
          aria-label="艾宾浩斯"
          aria-pressed={matches(curveDays)}
          onClick={() => setIntervals(curveDays.map(String))}
        >
          <Clock3 />
          艾宾浩斯参考
        </button>
      </div>
      <p>每次点「记住」后，按对应天数安排下次复习。可直接修改每个间隔。</p>
      <div className="review-intervals">
        {values.map((value, i) => (
          <label key={i}>
            第 {i + 1} 次
            <span>
              <input
                type="number"
                value={value}
                required
                min={1}
                max={3650}
                step={1}
                inputMode="numeric"
                aria-label={'第 ' + (i + 1) + ' 次间隔天数'}
                onChange={(e) => setIntervals(intervals.map((v, j) => (i === j ? e.target.value : v)))}
              />
              天
            </span>
          </label>
        ))}
      </div>
      {invalid && (
        <p className="error" role="alert">
          请为每次复习填写 1 至 3650 之间的整数天数。
        </p>
      )}
      <p className="review-hint">
        仅应用于当前项目。已安排的复习时间保持不变，下次点「记住」时按新设置排期。
      </p>
    </ReviewDialog>
  )
}

function localTime(ms: number) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms)
}

type State = '未复习' | '复习中' | '已记住'

export function CardProgress({
  card,
  days,
  save,
  close,
}: BaseProps & { card: Card; save: (review: Review) => void }) {
  const { review } = card
  const [state, setState] = useState<State>(review?.mastered ? '已记住' : review?.stage ? '复习中' : '未复习')
  const [stage, setStage] = useState(Math.min(days.length, review?.stage || 1))
  const due = review?.dueAt
  const overdue = due != null && due <= Date.now()
  function submit() {
    const now = Date.now()
    if (state === '未复习') return save(resetReview(now))
    save(
      state === '已记住'
        ? { stage: review?.stage ?? 0, reviewedAt: now, dueAt: null, mastered: true }
        : advanceReview(stage, days, now),
    )
  }
  return (
    <ReviewDialog title="记忆状态" action="保存状态" close={close} submit={submit}>
      <div className="review-current">
        <strong>{card.title}</strong>
        <div className={overdue ? 'review-overdue' : ''}>
          {review?.mastered ? (
            <>
              <CircleCheck />
              已记住
            </>
          ) : review && due != null ? (
            <>
              <Clock3 />第 {review.stage} 次 · {overdue ? '已到期' : '下次复习'} {localTime(due)}
            </>
          ) : (
            '还没有复习记录'
          )}
        </div>
      </div>
      <div role="group" aria-label="标记状态" className="review-choice">
        {(['未复习', '复习中', '已记住'] as const).map((value) => (
          <button type="button" key={value} aria-pressed={state === value} onClick={() => setState(value)}>
            {value}
          </button>
        ))}
      </div>
      {state === '复习中' ? (
        <>
          <fieldset className="stage-picker">
            <legend>复习阶段</legend>
            <div>
              {days.map((d, i) => (
                <label key={i}>
                  <input
                    type="radio"
                    name="review-stage"
                    aria-label={'第 ' + (i + 1) + ' 次复习，' + d + ' 天后'}
                    checked={stage === i + 1}
                    onChange={() => setStage(i + 1)}
                  />
                  <b>第 {i + 1} 次</b>
                  <small>{d} 天后</small>
                  {stage === i + 1 && <Check />}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="review-hint">
            按当前时间计算，预计 {localTime(advanceReview(stage, days, Date.now()).dueAt!)} 到期。
          </p>
        </>
      ) : (
        <p className="review-hint">
          {state === '已记住'
            ? '这张卡片将不再安排复习，仍可在背诵全部时练习。'
            : review
              ? '保存后将清除这张卡片的复习进度和下次复习时间。'
              : '选择「复习中」手动指定阶段，或在背诵时点「记住」开始第 1 次复习。'}
        </p>
      )}
    </ReviewDialog>
  )
}
