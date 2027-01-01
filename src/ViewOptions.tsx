import { ArrowUpDown, BookOpen, LayoutGrid, PencilLine } from 'lucide-react'
import type { SortMode } from './sort'

const names: Record<SortMode, string> = {
  custom: '自定义排序',
  newest: '创建时间 · 从新到旧',
  oldest: '创建时间 · 从旧到新',
  edited: '最近编辑优先',
  title: '题目顺序 · 1 → 10',
  titleDesc: '题目逆序 · 10 → 1',
}
export function SortOptions({
  mode,
  change,
  compact = false,
}: {
  mode: SortMode
  change: (mode: SortMode) => void
  compact?: boolean
}) {
  return (
    <label className={'sort-field ' + (compact ? 'compact' : '')} title={'卡片排序 · ' + names[mode]}>
      <ArrowUpDown />
      {!compact && <span>{names[mode]}</span>}
      <select
        aria-label={compact ? '卡片列表排序' : '宫格排序'}
        value={mode}
        onChange={(e) => change(e.target.value as SortMode)}
      >
        {Object.entries(names).map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function ViewOptions({
  grid,
  view,
  edit,
}: {
  grid: boolean
  view: (grid: boolean) => void
  edit: () => void
}) {
  return (
    <div className="segment views">
      <button className={!grid ? 'chosen' : ''} aria-pressed={!grid} onClick={() => view(false)}>
        <BookOpen />
        阅读
      </button>
      <button className={grid ? 'chosen' : ''} aria-pressed={grid} onClick={() => view(true)}>
        <LayoutGrid />
        宫格
      </button>
      {!grid && (
        <button onClick={edit}>
          <PencilLine />
          编辑
        </button>
      )}
    </div>
  )
}
