import { Play } from 'lucide-react'
import { Controls } from './Controls'
import { useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Search,
  ChartNoAxesColumn,
  Plus,
  PanelLeftClose,
  Layers3,
  Star,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderPlus,
  Folder,
  Grid2X2,
  FolderOpen,
  FileText,
  ListChecks,
  Settings2,
  CircleHelp,
  PencilLine,
  Trash2,
  X,
  FolderInput,
  Copy,
  CheckSquare,
  Square,
  Inbox,
} from 'lucide-react'
import { Logo } from './Mascot'
import { inGroup, type Project, type Card, type Category, path } from './model'
import type { Modal } from './Dialogs'
import { useSidebarDrag } from './useSidebarDrag'
import './drag.css'
import { SortOptions } from './ViewOptions'
import type { SortMode } from './sort'
import { reviewColor, reviewTitle, reviewText } from './review'

type Props = {
  now: number
  usage: () => void
  project: Project
  projects: Project[]
  list: Card[]
  current?: string
  filter: string
  query: string
  setQuery: (s: string) => void
  choose: (s: string) => void
  hide: () => void
  create: () => void
  switchTo: (ps: Project[], id: string) => void
  dialog: (modal: Modal) => void
  selected: string[] | null
  select: (ids: string[] | null) => void
  reorder: (next: Project) => void
  assign: (ids: string[], category: string | null) => void
  studySelected: () => void
  transfer: (ids: string[]) => void
  notice: (message: string) => void
  pick: (id: string, shift: boolean, ctrl: boolean) => void
  sort: SortMode
  setSort: (mode: SortMode) => void
  ordered: Card[]
}
export function Sidebar({
  now,
  usage,
  project: p,
  projects,
  list,
  current,
  filter,
  query,
  setQuery,
  choose,
  hide,
  create,
  switchTo,
  dialog,
  selected,
  select,
  reorder,
  assign,
  studySelected,
  transfer,
  notice,
  pick,
  sort,
  setSort,
  ordered,
}: Props) {
  const [menu, open] = useState('')
  const [unfolded, expand] = useState<string[]>([])
  const { action, hint } = useContext(Controls)
  const [searching, search] = useState(false)
  const [treeVisible, showTree] = useState(true)
  const previousCats = useRef(p.categories)
  const box = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const { start, ghost } = useSidebarDrag({
    project: p,
    ordered,
    selected,
    reorder,
    assign,
    notice,
    openTree: () => showTree(true),
    expand: (id) => expand((previous) => (previous.includes(id) ? previous : [...previous, id])),
  })
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        open('')
        if (searching) {
          search(false)
          setQuery('')
        }
      }
      if (
        action(e) === '/' &&
        !e.isComposing &&
        !(e.target as HTMLElement).closest('input,textarea,select') &&
        !document.querySelector('dialog[open],.editing,.image-panel')
      ) {
        e.preventDefault()
        box.current?.focus()
        search(true)
      }
    }
    const outside = (e: Event) => {
      if (!(e.target as HTMLElement).closest('.has-menu')) open('')
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', esc)
    }
  })
  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' })
  }, [current, filter])
  useEffect(() => {
    const chain = path(p, filter)
      .slice(0, -1)
      .map((c) => c.id)
    if (previousCats.current !== p.categories) {
      const changed = p.categories.find(
        (c) => c.parent && !previousCats.current.some((o) => o.id === c.id && o.parent === c.parent),
      )
      if (changed) chain.push(...path(p, changed.parent).map((c) => c.id))
      showTree(true)
      previousCats.current = p.categories
    }
    if (chain.length) expand((prev) => Array.from(new Set([...prev, ...chain])))
  }, [filter, p])
  const count = (id: string) => p.cards.filter((c) => inGroup(p, c, id)).length
  const item = (m: Modal) => {
    open('')
    dialog(m)
  }
  function group(cat: Category, depth = 0): React.ReactNode {
    const children = p.categories.filter((c) => c.parent === cat.id)
    const expanded = unfolded.includes(cat.id)
    const flip = () => expand(expanded ? unfolded.filter((i) => i !== cat.id) : [...unfolded, cat.id])
    return (
      <div className="tree-item" key={cat.id}>
        <div
          data-folder={cat.id}
          onContextMenu={(e) => {
            e.preventDefault()
            item({ kind: 'category', category: cat })
          }}
          style={{ paddingLeft: depth * 16 + 6 }}
          className={'folder-row ' + (filter === cat.id ? 'active' : '')}
        >
          {children.length > 0 ? (
            <button
              className="tree-arrow"
              aria-expanded={expanded}
              title={expanded ? '收起子分类' : '展开子分类'}
              onClick={flip}
            >
              {expanded ? <ChevronDown /> : <ChevronRight />}
            </button>
          ) : (
            <i />
          )}
          <button className="folder-name" title={cat.name} onClick={() => choose(cat.id)}>
            <span className="drag-handle" title="拖动分类排序或调整层级">
              {expanded ? (
                <FolderOpen style={{ color: cat.color }} />
              ) : (
                <Folder style={{ color: cat.color }} />
              )}
            </span>
            <span className="truncate">{cat.name}</span>
          </button>
          <span className="count">{count(cat.id)}</span>
          <div className="row-tools">
            <button
              title={'在「' + cat.name + '」下新建子分类'}
              onClick={() => item({ kind: 'category', parent: cat.id })}
            >
              <Plus />
            </button>
            <button
              title={'编辑分类「' + cat.name + '」'}
              onClick={() => item({ kind: 'category', category: cat })}
            >
              <Ellipsis />
            </button>
          </div>
        </div>
        {expanded && children.map((c) => group(c, depth + 1))}
      </div>
    )
  }
  const all = list.length > 0 && list.every((c) => selected?.includes(c.id))
  return (
    <aside onPointerDown={(e) => start(e.nativeEvent, e.currentTarget)}>
      {createPortal(<div ref={ghost} hidden className="drag-ghost" aria-hidden="true" />, document.body)}
      <div className="brand">
        <Logo />
        <b>糯记卡片</b>
        <button className="icon usage-open" title="网站统计" aria-label="网站统计" onClick={usage}>
          <ChartNoAxesColumn />
        </button>
        <button className="icon fold" title="收起侧边栏" aria-label="收起侧边栏" onClick={hide}>
          <PanelLeftClose />
        </button>
      </div>
      <div className="side-upper">
        <button className="primary add-card" onClick={create}>
          <Plus />
          新建卡片<kbd>{hint('n')}</kbd>
        </button>
        <div className="section-head">
          项目
          <button title="新建项目" className="mini" onClick={() => item({ kind: 'newProject' })}>
            <Plus />
          </button>
        </div>
        <div className="has-menu project-picker">
          <button
            className="project"
            aria-expanded={menu === 'project'}
            onClick={() => open(menu ? '' : 'project')}
          >
            <Layers3 />
            <span className="truncate">{p.name}</span>
            <ChevronDown />
          </button>
          {menu === 'project' && (
            <div className="popover projects">
              {projects.map((project) => (
                <div className="project-option" key={project.id}>
                  <button
                    onClick={() => {
                      open('')
                      switchTo(projects, project.id)
                    }}
                  >
                    <Layers3 />
                    <span className="truncate">{project.name}</span>
                    {projects.some((other) => other.id !== project.id && other.name === project.name) && (
                      <small>{project.cards.length} 张</small>
                    )}
                    {p.id === project.id && <Check />}
                  </button>
                  <button
                    className="danger"
                    title={'删除项目「' + project.name + '」'}
                    aria-label={'删除项目「' + project.name + '」'}
                    onClick={() => item({ kind: 'deleteProject', projectId: project.id })}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
              <hr />
              <button onClick={() => item({ kind: 'newProject' })}>
                <Plus />
                新建项目
              </button>
              <button onClick={() => item({ kind: 'renameProject' })}>
                <PencilLine />
                重命名当前项目
              </button>
              {
                <button className="danger" onClick={() => item({ kind: 'deleteProject' })}>
                  <Trash2 />
                  删除当前项目
                </button>
              }
            </div>
          )}
        </div>
        <div className="section-head tree-head" data-zone="tree">
          <button
            className="tree-toggle"
            aria-expanded={treeVisible}
            title={treeVisible ? '收起分类' : '展开分类'}
            onClick={() => showTree(!treeVisible)}
          >
            分类{treeVisible ? <ChevronDown /> : <ChevronRight />}
          </button>
          <button title="新建分类" className="mini right" onClick={() => item({ kind: 'category' })}>
            <FolderPlus />
          </button>
        </div>
      </div>
      <div className="categories scroller" hidden={!treeVisible}>
        {(
          [
            ['all', '全部卡片', Grid2X2],
            ['stars', '我的收藏', Star],
            ['none', '未分类', Inbox],
          ] as const
        ).map(
          ([id, title, Icon]) =>
            (id !== 'none' || count(id) > 0 || filter === 'none') && (
              <button
                key={id}
                data-zone={id}
                className={'bucket ' + id + (filter === id ? ' active' : '')}
                onClick={() => choose(id)}
              >
                <Icon />
                {title}
                <span className="count">{count(id)}</span>
              </button>
            ),
        )}
        {p.categories.filter((c) => c.parent === null).map((c) => group(c))}
      </div>
      <div className="side-divider" />
      <div className="section-head card-head">
        卡片列表<span className="list-count">{list.length}</span>
        <button
          className={'mini ' + (searching || query ? 'on' : '')}
          title={'搜索卡片 (' + hint('/') + ')'}
          onClick={() => {
            search(!searching)
            if (searching) setQuery('')
          }}
        >
          <Search />
        </button>
        <SortOptions mode={sort} change={setSort} compact />
        <button
          className={'mini multi ' + (selected ? 'on' : '')}
          title={selected ? '退出多选' : '多选卡片'}
          onClick={() => select(selected ? null : [])}
        >
          <ListChecks />
          {selected ? '完成' : '多选'}
        </button>
      </div>
      {(searching || query) && (
        <div className="search">
          <Search />
          <input
            autoFocus
            ref={box}
            placeholder="搜索标题和内容"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            onClick={() => {
              search(false)
              setQuery('')
            }}
          >
            <X />
          </button>
        </div>
      )}
      {selected && (
        <div className="batch">
          <button className="start-selected" disabled={!selected.length} onClick={studySelected}>
            <Play />
            背诵所选
          </button>
          <button
            onClick={() =>
              select(
                all
                  ? selected.filter((id) => !list.some((c) => c.id === id))
                  : Array.from(new Set([...selected, ...list.map((c) => c.id)])),
              )
            }
          >
            {all ? '取消全选' : '全选'}
          </button>
          <button disabled={!selected.length} onClick={() => item({ kind: 'assign', ids: selected })}>
            <FolderInput />
            批量分类 ({selected.length})
          </button>
          <button
            aria-label="复制或移动"
            title="复制或移动"
            className="transfer-trigger"
            disabled={!selected.length}
            onClick={() => transfer(selected)}
          >
            <Copy />
            复制或移动
          </button>
          <button
            className="danger"
            title="删除选中卡片"
            disabled={!selected.length}
            onClick={() => item({ kind: 'deleteCard', ids: selected })}
          >
            <Trash2 />
          </button>
          <button title="取消多选" onClick={() => select(null)}>
            <X />
          </button>
        </div>
      )}
      <div className="card-list scroller" ref={listRef}>
        {list.map((card) => (
          <div key={card.id} className="listing-row">
            <button
              data-listing={card.id}
              className={
                'listing ' +
                (selected
                  ? selected.includes(card.id)
                    ? 'active'
                    : ''
                  : current === card.id
                    ? 'active'
                    : '')
              }
              title={card.title}
              onClick={(e) => pick(card.id, e.shiftKey, e.ctrlKey || e.metaKey)}
            >
              <span className="drag-handle" title="拖动卡片排序或移入分类">
                {selected ? selected.includes(card.id) ? <CheckSquare /> : <Square /> : <FileText />}
              </span>
              <span className="truncate">{card.title}</span>
              <small className={'review-tag ' + reviewColor(card, now)} title={reviewTitle(card)}>
                {reviewText(card, now)}
              </small>
              {card.starred && <Star className="fav" />}
            </button>
            {!selected && (
              <button
                className="delete-row danger"
                title={'删除卡片「' + card.title + '」'}
                onClick={() => item({ kind: 'deleteCard', ids: [card.id] })}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))}
        {!list.length && <div className="no-results">{query ? '没有匹配的卡片' : '暂无卡片'}</div>}
      </div>
      <div className="side-footer">
        <button onClick={() => item({ kind: 'data' })}>
          <Settings2 />
          数据管理
        </button>
        <button onClick={() => item({ kind: 'help' })}>
          <CircleHelp />
          使用帮助
        </button>
      </div>
    </aside>
  )
}
