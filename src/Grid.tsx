import { Play } from 'lucide-react'
import { memo, type ReactNode } from 'react'
import { Check, Copy, EyeOff, Folder, FolderInput, PencilLine, Star, Trash2, X } from 'lucide-react'
import { indexText, maskCount, type FaceData } from './document'
import { renderMarkdown } from './markdown'
import { path, type Card, type Project } from './model'
import './grid.css'
import { reviewColor, reviewTitle, reviewText } from './review'

type Props = {
  now: number
  editProgress: (id: string) => void
  project: Project
  list: Card[]
  current?: string
  selected: string[] | null
  pick: (id: string, shift: boolean, ctrl: boolean) => void
  select: (ids: string[] | null) => void
  assign: (ids: string[]) => void
  studySelected: () => void
  transfer: (ids: string[]) => void
  remove: (ids: string[]) => void
  edit: (card: Card) => void
  toggleStar: (card: Card) => void
}

// Use the same rendered offsets as the reader. Masked text stays out of the
// preview DOM, including for table cells and partially masked formulas.
const Preview = memo(function Preview({ face }: { face: FaceData }) {
  const root = document.createElement('div')
  root.innerHTML = renderMarkdown(face.source)
  const { text, parts } = indexText(root)
  const stop = text.indexOf('\n', 20)
  const end = Math.min(120, stop < 0 ? text.length : stop)
  const result: ReactNode[] = []
  const spans: { start: number; end: number; formula?: Element }[] = [...face.masks]
  // Preserve fractions, subscripts and powers instead of flattening their text.
  // Omit the whole formula if even a small part of it is covered.
  for (const formula of root.querySelectorAll('[data-tex]')) {
    const group = parts.filter((p) => formula.contains(p.node))
    if (!group.length) continue
    if (group[0].start >= end) break
    spans.push({ start: group[0].start, end: group.at(-1)!.end, formula })
  }
  let cursor = 0
  for (const span of spans.sort((a, b) => a.start - b.start)) {
    if (span.start >= end) break
    if (span.start < cursor) {
      cursor = Math.max(cursor, span.end)
      continue
    }
    const math = span.formula?.querySelector('.katex')
    const masked = !span.formula || face.masks.some((m) => m.start < span.end && m.end > span.start)
    result.push(text.slice(cursor, span.start))
    if (masked) result.push(<i key={span.start} aria-label="已遮盖" />)
    else if (math) result.push(<span key={span.start} dangerouslySetInnerHTML={{ __html: math.outerHTML }} />)
    else result.push(text.slice(span.start, span.end))
    cursor = span.end
  }
  result.push(text.slice(cursor, end))
  const pictures = root.querySelectorAll('.card-image').length
  return (
    <span className="grid-preview">
      {text.trim() ? result : pictures ? '图片 × ' + pictures : '正面暂无内容'}
    </span>
  )
})

export function Grid({
  now,
  editProgress,
  project,
  list,
  current,
  selected,
  pick,
  select,
  assign,
  studySelected,
  transfer,
  remove,
  edit,
  toggleStar,
}: Props) {
  const checked = new Set(selected)
  const all = list.length > 0 && list.every((card) => checked.has(card.id))
  function toggleAll() {
    const next = new Set(selected)
    for (const { id } of list) {
      if (all) next.delete(id)
      else next.add(id)
    }
    select([...next])
  }

  return (
    <>
      <div className="card-grid">
        {list.map((card) => {
          const { id, starred, front, back } = card
          const title = card.title || '未命名卡片'
          const chain = path(project, card.category)
          const category = chain.at(-1)
          const chosen = checked.has(id)
          const active = !selected && id === current
          return (
            <article
              data-listing={id}
              className={'grid-card' + (chosen ? ' checked' : active ? ' current' : '')}
              key={id}
            >
              <div className="grid-top">
                <button
                  className="grid-category"
                  title={'设置分类 · ' + (chain.map((c) => c.name).join(' / ') || '未分类')}
                  aria-label={'设置分类「' + title + '」'}
                  onClick={() => assign([id])}
                >
                  <Folder style={{ color: category?.color }} />
                  <span className="truncate">{category?.name || '未分类'}</span>
                </button>
                <button
                  className={'icon star' + (starred ? ' selected' : '')}
                  title={starred ? '取消收藏' : '收藏卡片'}
                  aria-pressed={starred}
                  onClick={() => toggleStar(card)}
                >
                  <Star />
                </button>
                <button
                  className="grid-check icon"
                  role="checkbox"
                  aria-label={'选择「' + title + '」'}
                  aria-checked={chosen}
                  onClick={(e) => pick(id, e.shiftKey, true)}
                >
                  <span>{chosen && <Check />}</span>
                </button>
              </div>
              <button
                className="grid-open"
                aria-label={selected ? (chosen ? '取消选择' : '选择') + title : '打开' + title}
                aria-current={active}
                onClick={(e) => pick(id, e.shiftKey, e.ctrlKey || e.metaKey)}
              >
                <span className="grid-title drag-handle truncate" title={title}>
                  {title}
                </span>
                <Preview face={front} />
              </button>
              <div className="grid-foot">
                <span title={'正面 ' + maskCount(front) + ' 处，背面 ' + maskCount(back) + ' 处'}>
                  <EyeOff />
                  {maskCount(front) + maskCount(back)} 处遮盖
                </span>
                <button
                  className={'review-tag ' + reviewColor(card, now)}
                  title={reviewTitle(card)}
                  aria-label={'记忆状态「' + title + '」'}
                  onClick={() => editProgress(id)}
                >
                  {reviewText(card, now)}
                </button>
                <button className="icon" title="编辑卡片" onClick={() => edit(card)}>
                  <PencilLine />
                </button>
                <button className="icon grid-delete" title="删除卡片" onClick={() => remove([id])}>
                  <Trash2 />
                </button>
              </div>
            </article>
          )
        })}
      </div>
      {!list.length && <div className="no-results">暂无卡片</div>}
      {selected && (
        <div className="grid-selection" role="group" aria-label="批量操作">
          <span aria-live="polite">已选 {selected.length} 张</span>
          <button className="start-selected" disabled={!selected.length} onClick={studySelected}>
            <Play />
            背诵所选
          </button>
          <button className="ghost" disabled={!list.length} onClick={toggleAll}>
            {all ? '取消全选' : '全选'}
          </button>
          <button className="ghost" disabled={!selected.length} onClick={() => assign(selected)}>
            <FolderInput />
            批量移动
          </button>
          <button
            className="ghost transfer-trigger"
            disabled={!selected.length}
            onClick={() => transfer(selected)}
          >
            <Copy />
            复制或移动
          </button>
          <button className="ghost danger" disabled={!selected.length} onClick={() => remove(selected)}>
            <Trash2 />
            批量删除
          </button>
          <button className="icon" title="退出多选" onClick={() => select(null)}>
            <X />
          </button>
        </div>
      )}
    </>
  )
}
