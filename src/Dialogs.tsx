import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Download, Trash2, Upload, X } from 'lucide-react'
import { colors, newProject, path, type Category, type Project } from './model'
import { uid } from './document'
import { importProjects } from './backup'

export type Modal = {
  kind:
    'help' | 'data' | 'newProject' | 'renameProject' | 'deleteProject' | 'deleteCard' | 'assign' | 'category'
  category?: Category
  parent?: string | null
  ids?: string[]
}
type Props = {
  modal: Modal
  project: Project
  projects: Project[]
  close: () => void
  update: (project: Project) => void
  switchTo: (projects: Project[], id: string) => void
  assign: (ids: string[], category: string | null) => void
  remove: () => void
  notice: (text: string) => void
}

const shortcuts = [
  ['N', '新建卡片'],
  ['/', '搜索卡片'],
  ['F', '翻转正反面'],
  ['B', '切换并排显示'],
  ['Tab', '切换整张卡的全部显示与全部遮盖'],
  ['Ctrl+S', '保存编辑'],
  ['R', '进入背诵模式'],
  ['← →', '阅读或背诵时逐个遮盖或揭开'],
  ['↑ ↓', '阅读或背诵时切换上一张或下一张'],
  ['Esc', '退出背诵或关闭弹窗'],
]

function Help() {
  return (
    <>
      <p>正反面合为一张卡片。两面都能编辑 Markdown，并排时可拖动中线调整宽度。</p>
      <p>
        阅读和背诵时都能划选文字、表格内容或公式片段来添加遮盖。单击公式可遮盖整式。单击遮盖可切换显示，右键可移除遮盖。
      </p>
      <p>
        拖动卡片可以排序，拖到分类上即可归类。在列表或宫格中点击「多选」，按住 Shift
        点击末张即可连续选择。拖动任一勾选的卡片可整组移动。
      </p>
      <p>
        把分类拖到另一分类的上、下边缘可排在它前后，拖到中间可成为它的子分类。拖到「全部卡片」可回到顶层。
      </p>
      <dl className="shortcuts">
        {shortcuts.map(([keys, label]) => (
          <div key={keys}>
            <dt>
              {keys.split(' ').map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

function Backup({ projects, close, switchTo, notice }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function download() {
    const blob = new Blob([JSON.stringify(projects, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = '糯记备份-' + new Date().toISOString().slice(0, 10) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }

  async function restore(input: HTMLInputElement) {
    const selected = input.files?.[0]
    if (!selected) return
    input.value = ''
    setError('')
    setBusy(true)
    try {
      const added = importProjects((await selected.text()).replace(/^\uFEFF/, ''))
      if (!input.isConnected) return
      switchTo([...projects, ...added], added[0].id)
      close()
      notice('已导入 ' + added.length + ' 个项目')
    } catch {
      setError('导入失败，请选择完整的糯记 JSON 备份文件。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p>
        卡片默认保存在当前浏览器。可在右上角「云同步」连接 GitHub 私有仓库。清理浏览器数据前，请先下载备份。
      </p>
      <p>
        备份包含全部 {projects.length} 个项目、分类、卡片正反面和遮盖。导入时会追加为新项目，保留现有数据。
      </p>
      <div className="backup-actions">
        <button type="button" className="primary" onClick={download}>
          <Download />
          下载备份
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={() => file.current?.click()}>
          <Upload />
          {busy ? '正在导入…' : '导入备份'}
        </button>
        <input
          ref={file}
          hidden
          type="file"
          accept=".json,application/json"
          onChange={(e) => restore(e.currentTarget)}
        />
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </>
  )
}

export function Dialogs(props: Props) {
  const { modal, project, projects, close, update, switchTo, assign, remove } = props
  const { kind, category, ids = [] } = modal
  const ref = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(kind === 'renameProject' ? project.name : (category?.name ?? ''))
  const [color, setColor] = useState(category?.color ?? colors[project.categories.length % colors.length])
  const [parent, setParent] = useState<string | null>(category ? category.parent : (modal.parent ?? null))
  const [deleting, setDeleting] = useState(false)
  const isDelete = deleting || kind === 'deleteCard' || kind === 'deleteProject'
  const naming = !deleting && (kind === 'category' || kind === 'newProject' || kind === 'renameProject')
  const title = {
    help: '使用帮助与快捷键',
    data: '数据备份',
    newProject: '新建项目',
    renameProject: '重命名项目',
    deleteProject: '删除项目',
    deleteCard: '删除卡片',
    assign: '移动到分类',
    category: deleting ? '删除分类' : category ? '编辑分类' : '新建分类',
  }[kind]
  const label = kind === 'category' ? '分类名称' : '项目名称'
  const action = isDelete
    ? '确认删除'
    : kind === 'assign'
      ? '移动'
      : kind === 'newProject' || (kind === 'category' && !category)
        ? '创建'
        : '保存'
  const colorNames = ['绿色', '蓝色', '黄色', '紫色', '粉色', '青色', '棕色', '灰色']

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input[type=text]')?.select()
    return () => dialog.close()
  }, [])

  function submit(e: FormEvent) {
    e.preventDefault()
    const clean = name.trim()
    if (naming && !clean) return
    if (kind === 'newProject') {
      const created = newProject(clean)
      switchTo([...projects, created], created.id)
    } else if (kind === 'deleteProject') {
      const rest = projects.filter((p) => p.id !== project.id)
      if (!rest.length) rest.push(newProject('我的项目'))
      switchTo(rest, rest[0].id)
    } else if (kind === 'renameProject') {
      update({ ...project, name: clean })
    } else if (kind === 'deleteCard') {
      remove()
    } else if (kind === 'assign') {
      assign(ids, parent)
    } else if (kind === 'category') {
      if (deleting && category) {
        update({
          ...project,
          categories: project.categories
            .filter((c) => c.id !== category.id)
            .map((c) => (c.parent === category.id ? { ...c, parent: category.parent } : c)),
          cards: project.cards.map((c) =>
            c.category === category.id ? { ...c, category: category.parent } : c,
          ),
        })
      } else {
        const saved = { id: category?.id ?? uid(), name: clean, color, parent }
        update({
          ...project,
          categories: category
            ? project.categories.map((c) => (c.id === category.id ? saved : c))
            : [...project.categories, saved],
        })
      }
    }
    close()
  }

  return (
    <dialog
      ref={ref}
      className={'modal ' + kind}
      aria-labelledby="dialog-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const box = e.currentTarget.getBoundingClientRect()
        if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
          close()
      }}
    >
      <header>
        <h2 id="dialog-title">{title}</h2>
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      <form onSubmit={submit}>
        {kind === 'help' && <Help />}
        {kind === 'data' && <Backup {...props} />}
        {kind === 'deleteProject' && (
          <p>
            确认删除「{project.name}」？项目中的全部分类和 {project.cards.length}{' '}
            张卡片将一并删除，此操作无法撤销。
            {projects.length === 1 && '删除后将留一个空白项目。'}
          </p>
        )}
        {kind === 'deleteCard' && (
          <p>
            确认删除
            {ids.length > 1
              ? '选中的 ' + ids.length + ' 张卡片'
              : '「' + (project.cards.find((c) => c.id === ids[0])?.title || '当前卡片') + '」'}
            ？正反面和遮盖将一并删除，此操作无法撤销。
          </p>
        )}
        {deleting && category && (
          <p>
            确认删除「{category.name}」？子分类和卡片都会保留，
            {category.parent ? '并移到上一级分类。' : '子分类会移到顶层，直属卡片会移到未分类。'}
          </p>
        )}
        {naming && (
          <label className="field">
            <span>{label}</span>
            <input
              type="text"
              required
              placeholder={'输入' + label}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {(kind === 'assign' || (kind === 'category' && !deleting)) && (
          <label className="field">
            <span>{kind === 'assign' ? '目标分类' : '上级分类'}</span>
            <select value={parent ?? ''} onChange={(e) => setParent(e.target.value || null)}>
              <option value="">{kind === 'assign' ? '未分类' : '无（顶层分类）'}</option>
              {project.categories
                .map((c) => path(project, c.id))
                .filter((chain) => !chain.some((c) => c.id === category?.id))
                .map((chain) => {
                  const id = chain.at(-1)!.id
                  return (
                    <option key={id} value={id}>
                      {chain.map((c) => c.name).join(' / ')}
                    </option>
                  )
                })}
            </select>
          </label>
        )}
        {kind === 'category' && !deleting && (
          <div className="field">
            <span>分类颜色</span>
            <div className="swatches">
              {colors.map((hex, i) => (
                <button
                  key={hex}
                  type="button"
                  className={hex === color ? 'active' : ''}
                  style={{ backgroundColor: hex, borderRadius: '50%' }}
                  aria-pressed={hex === color}
                  aria-label={colorNames[i]}
                  onClick={() => setColor(hex)}
                >
                  {hex === color && <Check color="white" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {kind !== 'help' && kind !== 'data' && (
          <footer>
            {category && !deleting && (
              <button type="button" className="ghost danger" onClick={() => setDeleting(true)}>
                <Trash2 />
                删除分类
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => (deleting ? setDeleting(false) : close())}
            >
              取消
            </button>
            <button
              type="submit"
              className={isDelete ? 'secondary danger' : 'primary'}
              disabled={naming && !name.trim()}
            >
              {action}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  )
}
