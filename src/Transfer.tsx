import { useEffect, useRef, useState } from 'react'
import { Copy, FolderInput, X } from 'lucide-react'
import { path, type Project } from './model'
import { transferCards } from './transfer.ts'
import './transfer.css'

type Props = {
  projects: Project[]
  project: Project
  ids: string[]
  close: () => void
  save: (
    next: Project[],
    projectId: string,
    category: string | null,
    firstCardId: string,
    message: string,
  ) => void
}
export function Transfer({ projects, project, ids, close, save }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [targetId, setTargetId] = useState(project.id)
  const [copy, setCopy] = useState(true)
  const [error, setError] = useState('')
  const [category, setCategory] = useState(project.cards.find((c) => c.id === ids[0])?.category ?? '')
  const target = projects.find((p) => p.id === targetId) ?? project
  const action = copy ? '复制' : '移动'
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal transfer-dialog"
      aria-label="复制或移动"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header>
        <h2>复制或移动 · {ids.length} 张卡片</h2>
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          try {
            const { next, firstCardId, count } = transferCards(
              projects,
              project.id,
              ids,
              target.id,
              category || null,
              copy,
            )
            save(next, target.id, category || null, firstCardId, '已' + action + ' ' + count + ' 张卡片')
            close()
          } catch (err) {
            setError(err instanceof Error ? err.message : '请重新选择卡片')
          }
        }}
      >
        <div className="transfer-actions">
          <button type="button" aria-pressed={copy} onClick={() => setCopy(true)}>
            <Copy />
            复制
          </button>
          <button type="button" aria-pressed={!copy} onClick={() => setCopy(false)}>
            <FolderInput />
            移动
          </button>
        </div>
        <label className="field">
          <span>目标项目</span>
          <select
            aria-label="目标项目"
            value={target.id}
            onChange={(e) => {
              setTargetId(e.target.value)
              setCategory('')
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>目标分类</span>
          <select aria-label="目标分类" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">未分类</option>
            {target.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {path(target, c.id)
                  .map((a) => a.name)
                  .join(' / ')}
              </option>
            ))}
          </select>
        </label>
        <p>
          {copy ? '原卡片会保留，副本可独立编辑。' : '卡片将从原位置移至所选位置。'}
          正反面、图片、遮盖和复习进度都会保留。
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className="primary" type="submit">
            确认{action}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
