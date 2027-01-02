import type { Review, Card } from './model'

export const linearDays = Array.from({ length: 15 }, (_, i) => i + 1)
// A suggested expanding schedule for daily practice, editable per project.
export const curveDays = [1, 2, 4, 7, 15, 30, 60, 90, 120, 150, 180, 210, 240, 270, 365]

export function isDue(review: Review | undefined, now: number) {
  return !!review && !review.mastered && review.dueAt !== null && review.dueAt <= now
}

export function reviewColor({ review }: Card, now: number) {
  return !review || (!review.mastered && !review.stage)
    ? 'fresh'
    : isDue(review, now)
      ? 'overdue'
      : 'scheduled'
}
export function reviewTitle({ review }: Card) {
  return review?.dueAt
    ? '第 ' + review.stage + ' 次 · 复习时间 ' + new Date(review.dueAt).toLocaleString('zh-CN')
    : '记忆状态'
}
export function reviewText({ review }: Card, now: number) {
  if (!review || (!review.mastered && !review.stage)) return '未复习'
  if (review.mastered) return '已记住'
  return '第' + review.stage + '次' + (isDue(review, now) ? ' · 到期' : '')
}

// Keep resets dated so an older offline grade cannot restore the old schedule.
export function resetReview(now: number): Review {
  return { stage: 0, reviewedAt: now, dueAt: null, mastered: false }
}

// Use local calendar dates to retain the device's wall-clock time across DST.
export function advanceReview(stage: number, days: number[], now: number): Review {
  const date = new Date(now)
  date.setDate(date.getDate() + days[stage - 1])
  return { stage, reviewedAt: now, dueAt: date.getTime(), mastered: false }
}
export function remember(previous: Review | undefined, days: number[], now: number): Review {
  if (previous?.mastered) return previous
  const stage = previous?.stage ?? 0
  return stage >= days.length
    ? { stage, reviewedAt: now, dueAt: null, mastered: true }
    : advanceReview(stage + 1, days, now)
}

export type Round = {
  mode: 'all' | 'due' | 'selected'
  original: string[]
  todo: string[]
  later: string[]
  retries: number
  pass: number
}
export function startRound(mode: Round['mode'], ids: string[]): Round {
  return { mode, original: ids, todo: ids, later: [], retries: 0, pass: 1 }
}
// Keep retries separate so navigating with arrows cannot accidentally start the next pass.
export function grade(round: Round, id: string, ok: boolean): Round {
  if (!round.todo.includes(id)) return round
  const todo = round.todo.filter((key) => key !== id)
  const later = ok ? round.later : [...round.later, id]
  const retry = !todo.length && later.length > 0
  return {
    ...round,
    todo: retry ? later : todo,
    later: retry ? [] : later,
    retries: round.retries + Number(!ok),
    pass: round.pass + Number(retry),
  }
}
