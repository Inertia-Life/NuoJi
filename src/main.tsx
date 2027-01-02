import { useEffect, useLayoutEffect, useState, useRef, useMemo, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  FolderOpen,
  Keyboard,
  Play,
  PanelLeftOpen,
  Columns2,
  Star,
  CodeXml,
  PanelRightOpen,
  PanelRightClose,
  PencilLine,
  Ellipsis,
  EyeOff,
  Eye,
  Plus,
  Check,
  Trash2,
  FolderInput,
  X,
  GalleryVerticalEnd,
  Copy,
  MousePointer2,
  Layers3,
  ArrowUp,
  ArrowDown,
  GripVertical,
  RectangleVertical,
  Undo2,
  FlipHorizontal2,
  CalendarClock,
  Maximize,
  Minimize,
  RotateCcw,
  Settings2,
} from 'lucide-react'
import { inGroup, path, newCard, type Project, type Card, type Side } from './model'
import { loadLibrary, saveLibrary } from './libraryStorage'
import { uid, cleanImages, faceImages, maskIds, maskCount, type FaceData } from './document'
import { ImagePanel } from './ImagePanel'
import { Transfer } from './Transfer.tsx'
import { Usage } from './Usage'
import { Content, Editor } from './Content'
import { Mascot, Logo } from './Mascot'
import { Sidebar } from './Sidebar'
import { Grid } from './Grid'
import { useCloud } from './useCloud'
import { SyncButton, SyncDialog } from './SyncDialog'
import { sortCards, type SortMode } from './sort'
import { SortOptions, ViewOptions } from './ViewOptions'
import { Dialogs, type Modal } from './Dialogs'
import { CardNavigation } from './CardNavigation'
import { ReviewStart, useReviewClock } from './ReviewStart'
import { useImmersion, useStudySwipe } from './useStudyGestures'
import { ReviewSettings, CardProgress } from './ReviewDialogs'
import { StudyComplete } from './StudyComplete'
import {
  grade,
  isDue,
  linearDays,
  remember,
  resetReview,
  reviewColor,
  reviewText,
  reviewTitle,
  startRound,
  type Round,
} from './review'
import 'katex/dist/katex.min.css'
import './styles.css'
import './reading.css'
import './responsive.css'
import './views.css'
import './practice.css'
import './review.css'
import { Controls, usePreferences } from './Controls'
import './interaction.css'

const initial = await loadLibrary()
const prefKey = 'nuoji.preferences.v1'
function prefs(): {
  project?: string
  card?: string
  split?: number
  folded?: boolean
  sort?: SortMode
  grid?: boolean
} {
  try {
    return JSON.parse(localStorage.getItem(prefKey) || '{}') || {}
  } catch {
    return {}
  }
}
const saved = prefs()
const mobile = () => window.matchMedia('(max-width: 840px)').matches
const limit = (x: number) => Math.max(23, Math.min(77, x))
const both: Side[] = ['front', 'back']
function copyFace(face: FaceData): FaceData {
  return {
    ...face,
    masks: face.masks.map((m) => ({ ...m, id: uid() })),
    imageMasks: face.imageMasks?.map((m) => ({ ...m, id: uid() })),
  }
}

function App() {
  const controls = usePreferences()
  const { hint } = controls
  const [projects, setProjects] = useState(initial.projects)
  const [projectId, setProjectId] = useState(saved.project)
  const p = projects.find((p) => p.id === projectId) || projects[0]
  const [filter, filterBy] = useState('all')
  const [query, setQuery] = useState('')
  const [selected, select] = useState<string[] | null>(null)
  const [cardId, setCardId] = useState(saved.card)
  const [draft, edit] = useState<Card | null>(null)
  const [preview, showPreview] = useState(false)
  const [sourceMode, showSource] = useState(false)
  const [grid, showGrid] = useState(saved.grid ?? false)
  const [sort, setSort] = useState<SortMode>(saved.sort ?? 'custom')
  const anchor = useRef<string | undefined>(undefined)
  const subtract = useRef(false)
  useEffect(() => {
    if (!selected?.length) {
      anchor.current = undefined
      subtract.current = false
    }
  }, [selected])
  const [modal, dialog] = useState<Modal | null>(null)
  const [noticeText, notify] = useState('')
  const [storageError, fail] = useState(initial.failed)
  const [cloudOpen, showCloud] = useState(false)
  const [stats, showStats] = useState(() =>
    new URLSearchParams(location.search).getAll('stats').includes('1'),
  )
  const [collapsed, collapse] = useState(saved.folded || false)
  const [drawer, openDrawer] = useState(false)
  const [split, setSplit] = useState(false)
  const [ratio, setRatio] = useState(limit(Number(saved.split) || 50))
  const [side, setSide] = useState<Side>('front')
  const [round, study] = useState<Round>()
  const practice = !!round
  const [reviewDialog, setReviewDialog] = useState<'start' | 'settings' | 'plan' | 'progress'>()
  const [reviewCard, setReviewCard] = useState<string>()
  const [preferFull, prefer] = useState(false)
  const reviewing = p.cards.find((c) => c.id === reviewCard)
  const now = useReviewClock(p.cards)
  const days = p.reviewDays ?? linearDays
  const [image, setImage] = useState<{ side: Side; key: string; studyOnly?: boolean }>()
  const [transferIds, transfer] = useState<string[]>()
  const [shown, reveal] = useState(new Set<string>())
  const [focus, highlight] = useState<string>()
  const [menu, more] = useState(false)
  const [undo, setUndo] = useState<{ side: Side; face: FaceData }[]>([])
  const timer = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const sheets = useRef<HTMLDivElement>(null)
  const titleField = useRef<HTMLInputElement>(null)
  const ordered = useMemo(() => sortCards(p.cards, sort), [p.cards, sort])
  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim()
    return ordered.filter(
      (c) =>
        inGroup(p, c, filter) &&
        (!q ||
          [c.title, c.front.source, c.back.source].some((s) =>
            s
              .replace(/data:image\/\w+;base64,[a-z0-9+/=]+/gi, '')
              .toLowerCase()
              .includes(q),
          )),
    )
  }, [ordered, p, filter, query])
  const dueCount = filtered.filter((c) => isDue(c.review, now)).length
  const list = useMemo(() => {
    if (!round?.todo.length) return filtered
    const cards = new Map(p.cards.map((c) => [c.id, c]))
    return round.todo.flatMap((id) => cards.get(id) ?? [])
  }, [filtered, p.cards, round])
  const current = list.find((c) => c.id === cardId) || list[0]
  const card = draft || current
  const index = list.indexOf(current)
  const creating = draft && !p.cards.some((c) => c.id === draft.id)
  const sides: Side[] = split ? both : [side]
  const nextDays = card && !card.review?.mastered ? days[card.review?.stage ?? 0] : undefined
  const picture = image && card && faceImages(card[image.side]).find((p) => p.key === image.key)
  const regions =
    image && card ? (card[image.side].imageMasks?.filter((m) => m.image === image.key) ?? []) : []
  const masks = card ? sides.flatMap((s) => maskIds(card[s])) : []
  const allIds = card ? both.flatMap((s) => maskIds(card[s])) : []
  const hasHidden = allIds.some((id) => !shown.has(id))
  const toggleLabel = hasHidden || !allIds.length ? '全部显示' : '全部遮盖'
  const count = masks.filter((id) => shown.has(id)).length
  const groups = path(p, card ? card.category : filter)
  const sidebarOpen = !practice && !draft
  const inGrid = grid && sidebarOpen
  const filterName =
    p.categories.find((c) => c.id === filter)?.name ||
    (filter === 'stars' ? '我的收藏' : filter === 'none' ? '未分类' : '全部卡片')

  function notice(msg: string) {
    clearTimeout(timer.current)
    notify(msg)
    timer.current = window.setTimeout(() => notify(''), 2450)
  }
  const { immersive, enter, leave } = useImmersion(practice, notice)
  useStudySwipe(scroller, practice && !!round.todo.length && !picture && !reviewDialog, current?.id, rate)
  const cloud = useCloud(
    projects,
    (next) => {
      setProjects(next)
      const project = next.find((item) => item.id === p.id)
      if (round && round.original.some((id) => !project?.cards.some((c) => c.id === id))) {
        study(undefined)
        notice('卡片已在其他设备删除，请重新开始背诵')
      }
      if (
        !project ||
        (!['all', 'stars', 'none'].includes(filter) && !project.categories.some((c) => c.id === filter))
      )
        filterBy('all')
      if (!project) {
        setProjectId(next[0].id)
        setQuery('')
      }
      setUndo([])
      select((ids) => (ids && project ? ids.filter((id) => project.cards.some((c) => c.id === id)) : null))
    },
    !!draft || !!modal || (!!reviewDialog && reviewDialog !== 'start') || !!transferIds,
    storageError,
    notice,
    !!round?.todo.length,
  )
  useEffect(() => {
    if (initial.failed) return
    let active = true
    void saveLibrary(projects).then(
      () => {
        if (active) fail(false)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [projects])
  useEffect(() => {
    try {
      localStorage.setItem(
        prefKey,
        JSON.stringify({ project: p.id, card: current?.id, split: ratio, folded: collapsed, sort, grid }),
      )
    } catch {}
  }, [p.id, current?.id, ratio, collapsed, sort, grid])
  useEffect(() => {
    if (!draft) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [!!draft])
  useEffect(() => {
    const close = (e: Event) => {
      if (!(e.target as Element).closest('.more-wrap')) more(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [])
  useLayoutEffect(() => {
    reveal(new Set())
    highlight(undefined)
    setSide('front')
    setUndo([])
    more(false)
  }, [current?.id])
  useLayoutEffect(() => {
    showSource(false)
    showPreview(!!draft && !split && !mobile())
    if (draft) {
      titleField.current?.focus()
      reveal(new Set())
    }
  }, [draft?.id])
  useEffect(() => {
    setImage(undefined)
    scroller.current?.scrollTo(0, 0)
    document.getSelection()?.removeAllRanges()
  }, [inGrid ? filter : card?.id, side, split, practice, !!draft, preview, inGrid])
  function update(project: Project) {
    setProjects((prev) => prev.map((x) => (x.id === project.id ? project : x)))
    if (!['all', 'stars', 'none'].includes(filter) && !project.categories.some((c) => c.id === filter))
      filterBy('all')
  }
  function patch(c: Card) {
    update({ ...p, cards: p.cards.map((x) => (x.id === c.id ? c : x)) })
  }
  function reorder(next: Project) {
    if (current) setCardId(current.id)
    if (next.cards !== p.cards && sort !== 'custom') {
      setSort('custom')
      notice('已按拖动顺序切换为自定义排序')
    }
    update(next)
  }
  function changeSort(mode: SortMode) {
    setCardId(current?.id)
    setSort(mode)
  }
  function view(grid: boolean) {
    showGrid(grid)
    if (!grid) select(null)
    openDrawer(false)
  }
  function pick(id: string, shift: boolean, ctrl: boolean) {
    if (shift) {
      const first = anchor.current || selected?.at(-1) || current?.id
      const a = list.findIndex((c) => c.id === first)
      const b = list.findIndex((c) => c.id === id)
      if (a >= 0 && b >= 0) {
        anchor.current = first
        const range = list.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.id)
        const ids = new Set(selected)
        const remove = subtract.current || range.every((key) => ids.has(key))
        for (const key of range)
          if (remove) ids.delete(key)
          else ids.add(key)
        select([...ids])
        return
      }
    }
    anchor.current = id
    subtract.current = !!selected?.includes(id)
    if (selected || ctrl || shift) {
      select(selected?.includes(id) ? selected.filter((s) => s !== id) : [...(selected || []), id])
    } else {
      showGrid(false)
      go(id)
    }
  }
  function startEdit(c: Card) {
    go(c.id)
    select(null)
    edit(c)
  }
  function go(id: string) {
    setCardId(id)
    openDrawer(false)
    more(false)
  }
  function choose(id: string) {
    setQuery('')
    anchor.current = undefined
    subtract.current = false
    filterBy(id)
    if (!selected) setCardId(ordered.find((c) => inGroup(p, c, id))?.id)
    if (grid) openDrawer(false)
  }
  function switchTo(items: Project[], id: string) {
    setProjects(items)
    setProjectId(id)
    setCardId(undefined)
    select(null)
    filterBy('all')
    setQuery('')
  }
  function create() {
    const category = p.categories.find((c) => c.id === filter)?.id || null
    edit(newCard(category))
    setSide('front')
    select(null)
    openDrawer(false)
  }
  function save() {
    if (!draft) return
    const title = draft.title.trim() || '未命名卡片'
    const next = {
      ...draft,
      title,
      front: cleanImages(draft.front),
      back: cleanImages(draft.back),
      updatedAt: Date.now(),
    }
    if (creating) {
      update({ ...p, cards: [next, ...p.cards] })
    } else patch(next)
    if (!inGroup(p, next, filter)) filterBy('all')
    setQuery('')
    go(next.id)
    edit(null)
    setUndo([])
    reveal(new Set())
    highlight(undefined)
    const lost =
      !creating &&
      both.some((s) => {
        const retained = new Set(maskIds(next[s]))
        return maskIds(current[s]).some((id) => !retained.has(id))
      })
    notice(lost ? '已保存，部分原遮盖已移除' : creating ? '已创建卡片' : '已保存修改')
  }
  function assign(ids: string[], category: string | null) {
    if (draft) {
      edit({ ...draft, category })
      return
    }
    const set = new Set(ids)
    const cards = p.cards.map((c) => (set.has(c.id) ? { ...c, category } : c))
    update({ ...p, cards })
    select(null)
    if (current && set.has(current.id) && !inGroup(p, { ...current, category }, filter))
      filterBy(category || 'none')
    notice('已更新 ' + ids.length + ' 张卡片的分类')
  }
  function remove() {
    const ids = new Set(modal?.ids || [current.id])
    const rest = list.filter((c) => !ids.has(c.id))
    update({ ...p, cards: p.cards.filter((c) => !ids.has(c.id)) })
    select(null)
    if (current && ids.has(current.id)) go(rest[Math.min(index, rest.length - 1)]?.id)
    notice('已删除 ' + ids.size + ' 张卡片')
  }
  function duplicate() {
    const next = {
      ...current,
      review: undefined,
      id: uid(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      title: current.title + ' · 副本',
      front: copyFace(current.front),
      back: copyFace(current.back),
    }
    update({ ...p, cards: [next, ...p.cards] })
    go(next.id)
    notice('已复制正反两面')
  }
  function move(step: number) {
    if (list[index + step]) go(list[index + step].id)
    else notice(step < 0 ? '已经是第一张' : '已经是最后一张')
  }
  function openImage(s: Side, index: number, studyOnly?: boolean) {
    const picture = faceImages(card[s])[index]
    if (!picture) return notice('请检查图片地址或切换到预览后重试')
    window.getSelection()?.removeAllRanges()
    setImage({ side: s, key: picture.key, studyOnly })
    highlight(undefined)
  }
  function changeFace(s: Side, face: FaceData) {
    if (draft) edit({ ...draft, [s]: face })
    else {
      setUndo((prev) => [...prev.slice(-39), { side: s, face: current[s] }])
      if (practice) {
        const before = new Set(maskIds(current[s]))
        highlight(maskIds(face).find((id) => !before.has(id)))
      }
      setCardId(current.id)
      patch({ ...current, [s]: face, updatedAt: Date.now() })
      notice(
        maskCount(face) > maskCount(current[s])
          ? '已添加遮盖'
          : maskCount(face) < maskCount(current[s])
            ? '已移除遮盖'
            : '已更新遮盖',
      )
    }
  }
  function undoMask() {
    const last = undo.at(-1)
    if (!last) return
    patch({ ...current, [last.side]: last.face, updatedAt: Date.now() })
    highlight(undefined)
    setUndo(undo.slice(0, -1))
    if (!split) setSide(last.side)
    notice('已撤销上一次遮盖操作')
  }
  function toggle(id: string) {
    const next = new Set(shown)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    reveal(next)
    if (practice || image) highlight(id)
  }
  function all(visible: boolean) {
    reveal(new Set(visible ? allIds : []))
    highlight(undefined)
  }
  function toggleAll() {
    if (!allIds.length) return notice('这张卡片还没有遮盖')
    const show = hasHidden
    all(show)
    if (!masks.length) notice(show ? '另一面已全部显示' : '另一面已全部遮盖')
  }
  function step(direction: 1 | -1) {
    const order = picture ? regions.map((m) => m.id) : masks
    const id =
      direction === 1 ? order.find((id) => !shown.has(id)) : [...order].reverse().find((id) => shown.has(id))
    if (id) toggle(id)
    else
      notice(
        !masks.length ? '当前卡面没有遮盖' : direction === 1 ? '当前卡面已全部显示' : '当前卡面已全部遮盖',
      )
  }
  function editProgress(id: string) {
    setReviewCard(id)
    setReviewDialog('progress')
    more(false)
  }
  function studySelected() {
    const ids = new Set(selected)
    const queue = ordered.filter((c) => ids.has(c.id)).map((c) => c.id)
    if (queue.length) practiceMode(true, 'selected', queue)
  }
  function practiceMode(on: boolean, mode: Round['mode'] = 'all', replay?: string[]) {
    if (on) {
      const time = Date.now()
      const ids = replay ?? filtered.filter((c) => mode === 'all' || isDue(c.review, time)).map((c) => c.id)
      if (!ids.length) return notice('暂无到期卡片')
      if (preferFull && !practice) enter()
      setCardId(!replay && mode === 'all' && ids.includes(current?.id) ? current.id : ids[0])
      study(startRound(mode, ids))
    } else study(undefined)
    setReviewDialog(undefined)
    more(false)
    all(false)
    select(null)
    openDrawer(false)
  }
  function rate(ok: boolean) {
    if (!round || !current || !round.todo.length) return
    const next = grade(round, current.id, ok)
    if (ok) {
      const review = remember(current.review, days, Date.now())
      patch({ ...current, review })
      if (next.todo.length)
        notice(
          review.mastered
            ? '已记住'
            : '下次复习 · ' +
                new Date(review.dueAt!).toLocaleString('zh-CN', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
        )
    } else {
      patch({ ...current, review: resetReview(Date.now()) })
      notice('已归零，本轮结束后再练')
    }
    study(next)
    if (next.todo.length) {
      const id = next.todo[next.pass === round.pass ? index : 0] ?? next.todo[0]
      setCardId(id)
      if (id === current.id) {
        all(false)
        setSide('front')
        scroller.current?.scrollTo(0, 0)
      }
    } else notify('')
  }
  function single(s: Side) {
    setSide(s)
    setSplit(false)
    highlight(undefined)
  }
  function flip() {
    single(side === 'front' ? 'back' : 'front')
  }
  function layout() {
    if (draft && !split) showPreview(false)
    if (split) single('front')
    else {
      setSplit(true)
      setSide('front')
      highlight(undefined)
    }
  }
  function openModal(m: Modal) {
    more(false)
    dialog(
      m.kind === 'assign'
        ? { ...m, parent: draft?.category ?? p.cards.find((c) => c.id === m.ids?.[0])?.category }
        : m,
    )
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (modal || document.querySelector('dialog[open]') || e.isComposing) return
      const k = e.key === 'Escape' ? 'escape' : controls.action(e)
      if (!k) return
      if (draft && k === 'ctrl+s') {
        e.preventDefault()
        save()
        return
      }
      if ((e.target as Element).closest('input, textarea, select, [role=separator], [contenteditable=true]'))
        return
      if (!draft && k === 'ctrl+z' && undo.length) {
        e.preventDefault()
        undoMask()
        return
      }
      if (picture && ['tab', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault()
        if (k === 'tab') {
          if (!e.repeat) toggleAll()
        } else step(k === 'arrowright' ? 1 : -1)
        return
      }
      if (picture && !['arrowup', 'arrowdown'].includes(k)) return
      if (draft) return
      if (k === 'escape') {
        if (document.querySelector('.selection-tool')) {
          window.getSelection()?.removeAllRanges()
          return
        }
        if (immersive) leave()
        else if (practice) practiceMode(false)
        else {
          select(null)
          openDrawer(false)
          more(false)
        }
        return
      }
      if (!practice && k === '/') {
        collapse(false)
        openDrawer(mobile())
        return
      }
      if (!practice && k === 'n') {
        e.preventDefault()
        create()
        return
      }
      if (!card && !(selected?.length && k === 'r')) return
      if (practice && (k === '1' || k === '2')) {
        e.preventDefault()
        if (!e.repeat) rate(k === '2')
        return
      }
      if (k === 'r') {
        e.preventDefault()
        if (!e.repeat) {
          if (!practice && selected?.length) studySelected()
          else practiceMode(!practice)
        }
        return
      }
      if (inGrid) return
      if (k === 'tab' && !menu && !document.querySelector('.projects, .selection-tool')) {
        e.preventDefault()
        if (!e.repeat) toggleAll()
        return
      }
      if (k === 'f' || k === 'b') e.preventDefault()
      if (k === 'f') flip()
      if (k === 'b') layout()

      if (
        !['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k) ||
        menu ||
        document.querySelector('.selection-tool,.projects')
      )
        return
      e.preventDefault()
      if (k === 'arrowleft' || k === 'arrowright') step(k === 'arrowright' ? 1 : -1)
      else move(k === 'arrowup' ? -1 : 1)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  function divider() {
    function resize(x: number) {
      const bounds = sheets.current!.getBoundingClientRect()
      setRatio(limit((100 * (x - bounds.left)) / bounds.width))
    }
    return (
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调节正反面宽度"
        aria-valuenow={Math.round(ratio)}
        aria-valuemin={23}
        aria-valuemax={77}
        tabIndex={0}
        className="divider"
        style={{ left: ratio + '%' }}
        onDoubleClick={() => setRatio(50)}
        onPointerDown={(e) => {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          resize(e.clientX)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(e.clientX)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            setRatio(limit(ratio + (e.key === 'ArrowLeft' ? -3 : 3)))
          } else if (e.key === 'Escape') e.currentTarget.blur()
        }}
        title="左右拖动调整宽度，双击恢复均分"
      >
        <GripVertical />
      </div>
    )
  }
  const catButton = () => (
    <button
      disabled={practice}
      className="crumb"
      title="设置卡片分类"
      onClick={() => openModal({ kind: 'assign', ids: [card.id] })}
    >
      <FolderOpen style={{ color: groups.at(-1)?.color }} />
      <span className="truncate">{groups.at(-1)?.name || '未分类'}</span>
      {!practice && <ChevronDown />}
    </button>
  )
  function faceView(s: Side) {
    const front = s === 'front'
    const label = front ? '正面' : '背面'
    const face = card[s]
    return (
      <section key={s} className={'face ' + s}>
        <div className="face-heading">
          <span className="side-badge">
            <GalleryVerticalEnd />
            {label}
          </span>
          <button
            className="flip"
            title={split ? '只看' + label : '翻转卡片 (' + hint('f') + ')'}
            onClick={() => (split ? single(s) : flip())}
          >
            {split ? <RectangleVertical /> : <FlipHorizontal2 />}
            {split ? '仅看' + label : '翻转'}
          </button>
          {!draft && (!split || front) && (
            <button
              className={'review-tag face-progress ' + reviewColor(card, now)}
              aria-label="记忆状态"
              title={reviewTitle(card)}
              onClick={() => editProgress(card.id)}
            >
              <CalendarClock />
              {reviewText(card, now)}
            </button>
          )}
        </div>
        {!draft && (
          <>
            {!split && <Mascot back={!front} />}
            <div className="title-row">
              <h1>{card.title}</h1>
              {!practice && (
                <button
                  className={'star icon ' + (card.starred ? 'selected' : '')}
                  title={card.starred ? '取消收藏' : '收藏卡片'}
                  onClick={() => patch({ ...card, starred: !card.starred })}
                >
                  <Star />
                </button>
              )}
            </div>
          </>
        )}
        {draft ? (
          <Editor
            onImage={(index) => openImage(s, index)}
            key={draft.id + s}
            sourceMode={sourceMode}
            preview={preview}
            shown={shown}
            toggle={toggle}
            face={face}
            label={label}
            change={(data) => changeFace(s, data)}
            notice={notice}
          />
        ) : face.source.trim() ? (
          <Content
            practice={practice}
            onImage={(index, studyOnly) => openImage(s, index, studyOnly)}
            key={practice ? 'practice' : 'read'}
            face={face}
            change={(data) => changeFace(s, data)}
            shown={shown}
            active={focus}
            toggle={toggle}
          />
        ) : (
          <div className="empty-face">
            <Layers3 />
            <span>{label}暂无内容</span>
            {!practice && (
              <button className="secondary" onClick={() => (draft ? showPreview(false) : edit(card))}>
                <PencilLine />
                编辑{label}
              </button>
            )}
          </div>
        )}
      </section>
    )
  }

  return (
    <Controls.Provider value={controls}>
      <div
        onContextMenu={(e) => {
          // Some mobile browsers use the long-press menu to start selection.
          const pointer = (e.nativeEvent as PointerEvent).pointerType
          if (pointer ? pointer !== 'mouse' : matchMedia('(pointer: coarse)').matches) return
          if (controls.quiet && (e.target as Element).closest('.prose,.editor textarea')) e.preventDefault()
        }}
        className={
          'app ' +
          (controls.quiet ? 'quiet-selection ' : '') +
          (collapsed ? 'collapsed ' : '') +
          (drawer ? 'drawer ' : '') +
          (practice ? 'practice ' : '') +
          (immersive ? 'immersive ' : '') +
          (draft ? 'editing' : '')
        }
      >
        {drawer && <div className="scrim" onClick={() => openDrawer(false)} />}
        {!practice && (
          <div className="side-shell" inert={!sidebarOpen}>
            <Sidebar
              studySelected={studySelected}
              usage={() => showStats(true)}
              transfer={transfer}
              now={now}
              project={p}
              projects={projects}
              current={current?.id}
              filter={filter}
              choose={choose}
              list={list}
              query={query}
              reorder={reorder}
              assign={assign}
              notice={notice}
              setQuery={setQuery}
              selected={selected}
              select={select}
              pick={pick}
              ordered={ordered}
              sort={sort}
              setSort={changeSort}
              switchTo={switchTo}
              create={create}
              dialog={openModal}
              hide={() => (mobile() ? openDrawer(false) : collapse(true))}
            />
          </div>
        )}
        <main>
          <header className="appbar">
            {practice ? (
              <div className="studying">
                <Logo />
                <span>
                  {round.mode === 'selected' ? '背诵所选' : round.mode === 'due' ? '背诵过期' : '背诵全部'}
                </span>
                <small>
                  已通过 {round.original.length - round.todo.length - round.later.length}/
                  {round.original.length}
                </small>
              </div>
            ) : (
              <>
                {!draft && (
                  <button
                    className="icon show-side"
                    title="展开侧边栏"
                    aria-label="展开侧边栏"
                    onClick={() => (mobile() ? openDrawer(true) : collapse(false))}
                  >
                    <PanelLeftOpen />
                  </button>
                )}
                <div className="trail">
                  <Layers3 />
                  <span className="truncate">{p.name}</span>
                  {inGrid ? (
                    <>
                      <ChevronRight />
                      <b className="truncate">{filterName}</b>
                    </>
                  ) : (
                    card && (
                      <>
                        <ChevronRight />
                        {catButton()}
                      </>
                    )
                  )}
                </div>
              </>
            )}
            <div className="app-actions">
              {practice && (
                <button
                  className="icon immerse-switch"
                  aria-label={immersive ? '退出沉浸' : '沉浸模式'}
                  title={immersive ? '退出沉浸' : '沉浸模式'}
                  onClick={immersive ? leave : enter}
                >
                  {immersive ? <Minimize /> : <Maximize />}
                </button>
              )}
              {!draft && <SyncButton state={cloud.state} open={() => showCloud(true)} />}
              <button
                className="icon shortcuts"
                title="快捷键与帮助"
                aria-label="快捷键与帮助"
                onClick={() => openModal({ kind: 'help' })}
              >
                <Keyboard />
              </button>
              {practice ? (
                <button className="secondary" aria-label="退出背诵" onClick={() => practiceMode(false)}>
                  <X />
                  退出背诵<kbd>Esc</kbd>
                </button>
              ) : draft ? (
                <>
                  <button className="ghost" onClick={() => edit(null)}>
                    取消
                  </button>
                  <button className="primary" onClick={save}>
                    <Check />
                    保存卡片
                  </button>
                </>
              ) : (
                <button
                  className="primary study"
                  aria-label="背诵模式"
                  onClick={() => {
                    setReviewDialog('start')
                    cloud.refresh()
                  }}
                >
                  <Play />
                  背诵模式
                  {dueCount > 0 && <b className="due-count">{dueCount}</b>}
                </button>
              )}
            </div>
          </header>
          {storageError && (
            <div className="warning">
              本地存储不可用，修改暂时保留在当前页面。
              <button onClick={() => dialog({ kind: 'data' })}>导出备份</button>
            </div>
          )}
          <div
            className={'workspace ' + (inGrid ? 'show-grid ' : '') + (draft && preview ? 'live-mode' : '')}
            ref={scroller}
          >
            {inGrid && (
              <div className="grid-head">
                <ViewOptions grid view={view} edit={() => startEdit(current)} />
                <SortOptions mode={sort} change={changeSort} />
                <button className="secondary" onClick={() => select(selected ? null : [])}>
                  <Check />
                  {selected ? '完成' : '多选'}
                </button>
                <button className="primary" onClick={create}>
                  <Plus />
                  新建卡片
                </button>
              </div>
            )}
            {!card ? (
              <div className="empty">
                <Mascot />
                <h2>
                  {query ? '没有找到相关卡片' : filter === 'stars' ? '还没有收藏的卡片' : '这里还没有卡片'}
                </h2>
                {query || filter === 'stars' ? (
                  <button className="secondary" onClick={() => choose('all')}>
                    查看全部卡片
                  </button>
                ) : (
                  <button className="primary" onClick={create}>
                    <Plus />
                    新建卡片
                  </button>
                )}
              </div>
            ) : inGrid ? (
              <Grid
                studySelected={studySelected}
                transfer={transfer}
                now={now}
                editProgress={editProgress}
                project={p}
                list={list}
                current={current?.id}
                selected={selected}
                pick={pick}
                select={select}
                assign={(ids) => openModal({ kind: 'assign', ids })}
                remove={(ids) => openModal({ kind: 'deleteCard', ids })}
                edit={startEdit}
                toggleStar={(c) => patch({ ...c, starred: !c.starred })}
              />
            ) : (
              <div className={'desk ' + (split ? 'dual' : '')}>
                <div className="toolbar">
                  {!practice && !draft && (
                    <ViewOptions grid={false} view={view} edit={() => startEdit(card)} />
                  )}
                  {draft && (
                    <input
                      className="title-input"
                      maxLength={200}
                      placeholder="输入卡片标题"
                      ref={titleField}
                      value={draft.title}
                      onChange={(e) => edit({ ...draft, title: e.target.value })}
                    />
                  )}
                  {practice && (
                    <div className="progress">
                      {round.pass > 1 && <strong>再练 · 第 {round.pass} 轮</strong>}
                      <b>{count}</b> / {masks.length} 处已显示
                    </div>
                  )}
                  <div className="tools">
                    {draft && (
                      <>
                        <button
                          className={sourceMode ? 'on' : ''}
                          title={sourceMode ? '切换到富文本' : '切换到 Markdown 源码'}
                          aria-pressed={sourceMode}
                          onClick={() => showSource(!sourceMode)}
                        >
                          {sourceMode ? <PencilLine /> : <CodeXml />}
                          {sourceMode ? '富文本' : '源码'}
                        </button>
                        <button
                          className={'preview-button ' + (preview ? 'on' : '')}
                          title={preview ? '关闭实时预览' : '打开实时预览'}
                          aria-pressed={preview}
                          onClick={() => {
                            if (!preview && split) single(side)
                            showPreview(!preview)
                          }}
                        >
                          {preview ? <PanelRightClose /> : <PanelRightOpen />}实时预览
                        </button>
                      </>
                    )}
                    {!draft && (
                      <>
                        <button
                          title={toggleLabel}
                          aria-label={toggleLabel}
                          onClick={toggleAll}
                          disabled={!allIds.length}
                        >
                          {hasHidden || !allIds.length ? <Eye /> : <EyeOff />}
                          <span>{toggleLabel}</span>
                        </button>
                        <kbd className="toggle-key" title={hint('tab') + ' 切换整张卡片的遮盖状态'}>
                          {hint('tab')}
                        </kbd>
                        <i />
                      </>
                    )}
                    <button
                      className={split ? 'layout-toggle on' : 'layout-toggle'}
                      aria-label={split ? '收起背面' : '双面并排'}
                      title={
                        split ? '收起背面 (' + hint('b') + ')' : '展开背面，左右并排 (' + hint('b') + ')'
                      }
                      onClick={layout}
                    >
                      {split ? <RectangleVertical /> : <Columns2 />}
                      <span>{split ? '收起背面' : '双面并排'}</span>
                    </button>
                    {!practice && !draft && (
                      <div className="more-wrap">
                        <button className="icon" title="更多操作" onClick={() => more(!menu)}>
                          <Ellipsis />
                        </button>
                        {menu && (
                          <div className="popover">
                            <button
                              onClick={() => {
                                more(false)
                                setReviewDialog('settings')
                              }}
                            >
                              <Settings2 />
                              复习设置
                            </button>
                            <button onClick={() => openModal({ kind: 'assign', ids: [card.id] })}>
                              <FolderInput />
                              设置分类
                            </button>
                            <button
                              disabled={!undo.length}
                              onClick={() => {
                                undoMask()
                                more(false)
                              }}
                            >
                              <Undo2 />
                              撤销遮盖操作
                            </button>
                            <button onClick={duplicate}>
                              <Copy />
                              复制卡片
                            </button>
                            <hr />
                            <button
                              className="danger"
                              onClick={() => openModal({ kind: 'deleteCard', ids: [card.id] })}
                            >
                              <Trash2 />
                              删除卡片
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                <article className="paper">
                  <div className="pages" ref={sheets} style={{ '--left': ratio + '%' } as CSSProperties}>
                    {sides.map(faceView)}
                    {split && divider()}
                  </div>
                  {!draft && (
                    <div className="paper-foot">
                      {practice ? (
                        <span className="practice-help">
                          <kbd>{hint('arrowleft')}</kbd>
                          <kbd>{hint('arrowright')}</kbd>逐项遮盖或显示<kbd>{hint('arrowup')}</kbd>
                          <kbd>{hint('arrowdown')}</kbd>切换卡片
                          <span className="practice-select">
                            <MousePointer2 />
                            划选添加遮盖
                          </span>
                        </span>
                      ) : (
                        <span>
                          <MousePointer2 />
                          选中文字或公式即可添加遮盖
                        </span>
                      )}
                      <div className="meter" title={'已显示 ' + count + ' / ' + masks.length + ' 处'}>
                        {masks.length > 0 && masks.length <= 12 && (
                          <div className="dots">
                            {masks.map((id) => (
                              <i key={id} className={shown.has(id) ? 'done' : ''} />
                            ))}
                          </div>
                        )}
                        {count} / {masks.length} 已显示
                      </div>
                    </div>
                  )}
                </article>
                {!draft && (
                  <CardNavigation practice={practice}>
                    {practice && (
                      <button className="secondary step" disabled={!count} onClick={() => step(-1)}>
                        <ChevronLeft />
                        遮盖上一处
                      </button>
                    )}
                    <button className="page-button" title="上一张" disabled={!index} onClick={() => move(-1)}>
                      {practice ? <ArrowUp /> : <ChevronLeft />}
                    </button>
                    <span className={list.length > 99 ? 'long-count' : undefined}>
                      <b>{index + 1}</b>
                      <i>/</i>
                      {list.length}
                    </span>
                    <button
                      className="page-button"
                      title="下一张"
                      disabled={index === list.length - 1}
                      onClick={() => move(1)}
                    >
                      {practice ? <ArrowDown /> : <ChevronRight />}
                    </button>
                    {practice && (
                      <button
                        className="primary step"
                        disabled={count === masks.length}
                        onClick={() => step(1)}
                      >
                        显示下一处
                        <ChevronRight />
                      </button>
                    )}
                    {practice && (
                      <div className="review-grades">
                        <button
                          className="uncertain"
                          aria-label="不确定"
                          title={'归零并移到本轮末尾 (' + hint('1') + ')'}
                          onClick={() => rate(false)}
                        >
                          <RotateCcw />
                          不确定<small>稍后再练</small>
                        </button>
                        <button
                          className="remember"
                          aria-label="记住"
                          title={'通过并安排下一次复习 (' + hint('2') + ')'}
                          onClick={() => rate(true)}
                        >
                          <Check />
                          记住<small>{nextDays ? nextDays + ' 天后' : '已记住'}</small>
                        </button>
                      </div>
                    )}
                  </CardNavigation>
                )}
              </div>
            )}
          </div>
        </main>
        <Usage open={stats} close={() => showStats(false)} practice={practice} />
        {transferIds && (
          <Transfer
            projects={projects}
            project={p}
            ids={transferIds}
            close={() => transfer(undefined)}
            save={(next, id, category, first, message) => {
              switchTo(next, id)
              filterBy(category ?? 'none')
              go(first)
              notice(message)
            }}
          />
        )}
        {reviewDialog === 'start' && (
          <ReviewStart
            immersive={preferFull}
            prefer={prefer}
            title={
              path(p, filter)
                .map((c) => c.name)
                .join(' / ') || filterName
            }
            project={p.name}
            query={query}
            selected={selected?.length || 0}
            choose={() => {
              setReviewDialog(undefined)
              view(true)
              select(selected ?? [])
            }}

            total={filtered.length}
            due={dueCount}
            start={(mode) => (mode === 'selected' ? studySelected() : practiceMode(true, mode))}
            settings={() => setReviewDialog('plan')}
            close={() => setReviewDialog(undefined)}
          />
        )}
        {(reviewDialog === 'settings' || reviewDialog === 'plan') && (
          <ReviewSettings
            days={days}
            close={() => setReviewDialog(reviewDialog === 'plan' ? 'start' : undefined)}
            save={(reviewDays) => update({ ...p, reviewDays })}
          />
        )}
        {reviewDialog === 'progress' && reviewing && (
          <CardProgress
            card={reviewing}
            days={days}
            close={() => setReviewDialog(undefined)}
            save={(review) => patch({ ...reviewing, review })}
          />
        )}
        {round && !round.todo.length && (
          <StudyComplete
            sync={cloud.state}
            total={round.original.length}
            retries={round.retries}
            close={() => practiceMode(false)}
            again={() => practiceMode(true, round.mode, round.original)}
          />
        )}
        {image && picture && (
          <ImagePanel
            studyOnly={image.studyOnly}
            onToggleAll={(visible) => {
              const next = new Set(shown)
              for (const m of regions)
                if (visible) next.add(m.id)
                else next.delete(m.id)
              reveal(next)
              highlight(undefined)
            }}
            src={picture.src}
            alt={picture.alt}
            masks={regions}
            shown={shown}
            active={focus}
            close={() => setImage(undefined)}
            onToggle={toggle}
            onAdd={(rect) => {
              const face = card[image.side]
              const m = { ...rect, image: picture.key, id: uid() }
              changeFace(image.side, { ...face, imageMasks: [...(face.imageMasks ?? []), m] })
              highlight(m.id)
            }}
            onRemove={(id) => {
              const face = card[image.side]
              changeFace(image.side, { ...face, imageMasks: face.imageMasks?.filter((m) => m.id !== id) })
              highlight(undefined)
            }}
          />
        )}
        {cloudOpen && (
          <SyncDialog
            {...cloud}
            close={() => showCloud(false)}
            backup={() => {
              showCloud(false)
              dialog({ kind: 'data' })
            }}
          />
        )}
        {modal && (
          <Dialogs
            key={modal.kind}
            modal={modal}
            keepProject={setProjects}
            project={p}
            projects={projects}
            filter={filter}
            openCategory={(id) => {
              select(null)
              choose(id)
              openDrawer(false)
            }}
            update={update}
            switchTo={switchTo}
            close={() => dialog(null)}
            assign={assign}
            remove={remove}
            notice={notice}
          />
        )}
        {noticeText && (
          <div role="status" className="toast">
            {noticeText}
          </div>
        )}
      </div>
    </Controls.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
