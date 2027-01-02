import { useRef, useState } from 'react'
import { Download, FolderInput, Upload, RefreshCw } from 'lucide-react'
import { path, type Project } from './model'
import { categoryBackup, importCategory, importProjects, parseBackup, projectUpdate } from './backup'
import './backup.css'

export type BackupProps = {
  project: Project
  projects: Project[]
  filter: string
  openCategory: (id: string) => void
  close: () => void
  update: (project: Project) => void
  switchTo: (projects: Project[], id: string) => void
  notice: (text: string) => void
}

const scopes = ['全部项目', '单个项目', '单个分类'] as const
function firstRoot(p: Project) {
  return p.categories.find((c) => c.parent === null)?.id ?? ''
}

function CategoryOptions({ project }: { project: Project }) {
  return project.categories.map((c) => (
    <option key={c.id} value={c.id}>
      {path(project, c.id)
        .map((c) => c.name)
        .join(' / ')}
    </option>
  ))
}

function download(items: Project[], label: string) {
  const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  const name = Array.from(label.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'))
    .slice(0, 48)
    .join('')
  link.download =
    ['糯记备份', name, new Date().toISOString().slice(0, 10)].filter(Boolean).join('-') + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

export function BackupPanel({
  project,
  projects,
  filter,
  openCategory,
  update,
  close,
  switchTo,
  notice,
}: BackupProps) {
  const file = useRef<HTMLInputElement>(null)
  const mode = useRef<'category' | 'project' | 'replace'>('project')
  const [replace, setReplace] = useState<Project[] | null>(null)
  const [targetId, setTargetId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [scope, setScope] = useState<(typeof scopes)[number]>('全部项目')
  const [incoming, setIncoming] = useState<Project[] | null>(null)
  const [sourceId, setSourceId] = useState(project.id)
  const [categoryId, setCategoryId] = useState(filter)
  const [parent, setParent] = useState('')

  const choices = incoming ?? projects
  const source = choices.find((p) => p.id === sourceId) ?? choices[0]
  const category =
    source.categories.find((c) => c.id === categoryId) ?? source.categories.find((c) => c.parent === null)
  const byCategory = !!incoming || scope === '单个分类'
  const byProject = !byCategory && scope === '单个项目'
  const items = byCategory
    ? category
      ? [categoryBackup(source, category.id)]
      : []
    : byProject
      ? [source]
      : projects
  const count = items.reduce((sum, p) => sum + p.cards.length, 0)
  const label = byCategory ? '分类-' + category?.name : byProject ? '项目-' + source.name : ''

  function chooseProject(id: string) {
    setSourceId(id)
    setCategoryId(id === project.id && !incoming ? filter : '')
  }

  function selectUpdate(p: Project) {
    setSourceId(p.id)
    const byName = projects.filter((item) => item.name === p.name)
    setTargetId(projects.find((item) => item.id === p.id)?.id ?? (byName.length === 1 ? byName[0].id : ''))
  }
  function pick(action: typeof mode.current) {
    mode.current = action
    file.current?.click()
  }

  async function restore(input: HTMLInputElement) {
    const selected = input.files?.[0]
    if (!selected) return
    input.value = ''
    setError('')
    setBusy(true)
    try {
      const raw = (await selected.text()).replace(/^\uFEFF/, '')
      if (!input.isConnected) return
      if (mode.current === 'replace') {
        const options = parseBackup(raw)
        setReplace(options)
        const local = byProject ? source : project
        selectUpdate(
          options.find((p) => p.id === local.id) ?? options.find((p) => p.name === local.name) ?? options[0],
        )
      } else if (mode.current === 'category') {
        const options = parseBackup(raw).filter((p) => p.categories.length)
        if (!options.length) {
          setError('这份备份中没有分类。可用「导入备份」将卡片添加为新项目。')
          return
        }
        setIncoming(options)
        setSourceId(options[0].id)
        setCategoryId(firstRoot(options[0]))
        setParent('')
      } else {
        const added = importProjects(raw)
        switchTo([...projects, ...added], added[0].id)
        close()
        notice('已导入 ' + added.length + ' 个项目')
      }
    } catch {
      setError('导入失败，请选择完整的糯记 JSON 备份文件。')
    } finally {
      setBusy(false)
    }
  }

  function confirmImport() {
    if (!incoming || !category) return
    const result = importCategory(source, category.id, project, parent || null)
    update(result.project)
    openCategory(result.root.id)
    close()
    notice('已导入「' + result.root.name + '」及 ' + count + ' 张卡片')
  }

  if (replace) {
    const src = replace.find((p) => p.id === sourceId)!
    const target = projects.find((p) => p.id === targetId)
    const preview = target && projectUpdate(src, target, projects)
    return (
      <div className="backup-panel">
        <h3>导入更新</h3>
        <label className="field">
          <span>来源项目</span>
          <select
            aria-label="来源项目"
            value={src.id}
            onChange={(e) => selectUpdate(replace.find((p) => p.id === e.target.value)!)}
          >
            {replace.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.name} · {p.cards.length} 张
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>替换本机项目</span>
          <select aria-label="替换本机项目" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
            <option value="">未自动匹配，请选择要替换的项目</option>
            {projects.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.name} · {p.cards.length} 张{project.id === p.id ? '（当前）' : ''}
              </option>
            ))}
          </select>
        </label>
        {preview && target && (
          <>
            <p className="update-summary" aria-live="polite">
              更新 {preview.matched} 张，新增 {preview.added} 张，<strong>移除 {preview.removed} 张</strong>
              。沿用本机记忆记录 {preview.carried} 张。
            </p>
            <p>
              按卡片 ID
              优先匹配，其次按两边都唯一的标题。匹配时保留较新的记忆记录和本机复习计划。未匹配的本机卡片及记录会被移除。
            </p>
            <p>将用文件中的项目完整替换「{target.name}」，包括分类、正文和遮盖。此操作无法撤销。</p>
            <button
              type="button"
              className="secondary save-original"
              onClick={() => download([target], '更新前-' + target.name)}
            >
              <Download />
              备份原项目
            </button>
          </>
        )}
        <footer>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setReplace(null)
              setSourceId(project.id)
              setCategoryId(filter)
            }}
          >
            返回
          </button>
          <button
            type="button"
            className="primary"
            disabled={!preview}
            onClick={() => {
              if (!preview) return
              switchTo(
                projects.map((p) => (p.id === targetId ? preview.project : p)),
                targetId,
              )
              close()
              notice('已更新项目，沿用 ' + preview.carried + ' 张卡片的本机记忆记录')
            }}
          >
            确认替换
          </button>
        </footer>
      </div>
    )
  }
  return (
    <div className="backup-panel">
      {incoming ? (
        <h3>从备份中导入分类</h3>
      ) : (
        <>
          <h3>导出范围</h3>
          <div className="backup-scopes" role="group" aria-label="导出范围">
            {scopes.map((name) => (
              <button key={name} type="button" aria-pressed={scope === name} onClick={() => setScope(name)}>
                {name}
              </button>
            ))}
          </div>
        </>
      )}
      {(byCategory || byProject) && (
        <label className="field">
          <span>{incoming ? '来源项目' : '导出项目'}</span>
          <select
            aria-label={incoming ? '来源项目' : '导出项目'}
            value={source.id}
            onChange={(e) => chooseProject(e.target.value)}
          >
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {byCategory && (
        <label className="field">
          <span>{incoming ? '来源分类' : '导出分类'}</span>
          <select
            aria-label={incoming ? '来源分类' : '导出分类'}
            value={category?.id ?? ''}
            disabled={!category}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            {!category && <option value="">此项目暂无分类</option>}
            <CategoryOptions project={source} />
          </select>
        </label>
      )}
      {incoming && (
        <label className="field">
          <span>导入位置 · {project.name}</span>
          <select aria-label="导入位置" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">项目顶层</option>
            <CategoryOptions project={project} />
          </select>
        </label>
      )}
      <p className="backup-summary" aria-live="polite">
        {byCategory
          ? category
            ? '包含所选分类和子分类'
            : '请选择有分类的项目'
          : byProject
            ? '包含项目内全部分类'
            : '全部 ' + items.length + ' 个项目'}
        {!!items.length && '，共 ' + count + ' 张卡片，保留正反面和遮盖。'}
      </p>
      {incoming ? (
        <>
          <p>分类会追加到所选位置，同名时自动添加序号。</p>
          <footer>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setIncoming(null)
                setSourceId(project.id)
                setCategoryId(filter)
              }}
            >
              返回
            </button>
            <button type="button" className="primary" onClick={confirmImport}>
              确认导入
            </button>
          </footer>
        </>
      ) : (
        <>
          <button
            type="button"
            className="primary"
            onClick={() => download(items, label)}
            disabled={!items.length}
          >
            <Download />
            下载备份
          </button>
          <section className="backup-import">
            <h3>从文件导入</h3>
            <p>可追加新项目或分类，也可选择「导入更新」替换已有项目并迁移记忆记录。</p>
            <div className="backup-pick">
              <button type="button" className="secondary" disabled={busy} onClick={() => pick('project')}>
                <Upload />
                导入备份
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => pick('category')}>
                <FolderInput />
                导入分类
              </button>
              <button
                type="button"
                className="secondary update-project"
                disabled={busy}
                onClick={() => pick('replace')}
              >
                <RefreshCw />
                导入更新
              </button>
            </div>
            <input
              ref={file}
              hidden
              type="file"
              accept=".json,application/json"
              onChange={(e) => restore(e.currentTarget)}
            />
            {busy && <p role="status">正在读取文件…</p>}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
