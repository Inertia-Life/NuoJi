import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Cloud,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  PauseCircle,
  RefreshCw,
  Unplug,
  X,
} from 'lucide-react'
import './sync.css'

export type SyncState = {
  status: 'off' | 'connecting' | 'syncing' | 'pending' | 'ok' | 'offline' | 'error' | 'paused'
  repo: string
  lastSync?: number
  message?: string
  conflicts?: number
  remembered?: boolean
}

type Props = {
  state: SyncState
  close: () => void
  connect: (repo: string, token: string, remember: boolean) => void
  sync: () => void
  disconnect: () => void
  backup: () => void
}

const statuses = {
  off: ['云同步', Cloud],
  connecting: ['连接中', LoaderCircle],
  syncing: ['同步中', LoaderCircle],
  pending: ['待同步', CloudUpload],
  ok: ['已同步', CloudCheck],
  offline: ['已离线', CloudOff],
  error: ['同步失败', CloudAlert],
  paused: ['已暂停', PauseCircle],
} as const

const defaultRepo = 'Inertia-Life/NuoJi-Data'
const tokenPage =
  'https://github.com/settings/personal-access-tokens/new?name=NuoJi&description=Sync+private+flashcards&contents=write'

export function SyncButton({ state, open }: { state: SyncState; open: () => void }) {
  const [text, Icon] = statuses[state.status]
  return (
    <button
      className="sync-button"
      data-status={state.status}
      title={state.status === 'off' ? text : '云同步 · ' + text}
      aria-label="云同步"
      aria-haspopup="dialog"
      onClick={open}
    >
      <Icon />
      <span>{text}</span>
    </button>
  )
}

function Status({ state }: { state: SyncState }) {
  const [text, Icon] = statuses[state.status]
  const failed = state.status === 'error'
  return (
    <div className="sync-status" data-status={state.status} role={failed ? 'alert' : 'status'}>
      <div>
        <Icon />
        <b>{text}</b>
      </div>
      {state.repo && <strong>{state.repo}</strong>}
      {state.message && <p>{state.message}</p>}
      {!!state.conflicts && <p>检测到 {state.conflicts} 处冲突，请检查合并后的内容。</p>}
      {state.repo && (
        <small>
          上次成功同步　
          {state.lastSync ? new Date(state.lastSync).toLocaleString('zh-CN', { hour12: false }) : '暂无记录'}
        </small>
      )}
    </div>
  )
}

export function SyncDialog({ state, close, connect, sync, disconnect, backup }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const password = useRef<HTMLInputElement>(null)
  const submitted = useRef(false)
  const [repo, setRepo] = useState(state.repo || defaultRepo)
  const [remember, setRemember] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const [validation, setValidation] = useState('')
  const { status } = state
  const busy = status === 'connecting' || status === 'syncing'
  const retry = status === 'offline' || status === 'paused' || status === 'error'
  const editing = !state.repo || status === 'off' || status === 'connecting' || replacing

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    if (!submitted.current || status === 'connecting') return
    submitted.current = false
    if (status === 'error' || !state.repo) return
    setReplacing(false)
    setRemember(false)
  }, [status, state.repo])

  function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const name = repo.trim()
    if (!/^[a-z\d][a-z\d-]*\/[a-z\d_.-]+$/i.test(name) || /^\.{1,2}$/.test(name.split('/')[1])) {
      setValidation('请按「所有者/仓库名」填写，不需要粘贴网址。')
      return
    }
    const token = password.current?.value.trim()
    if (!token) {
      setValidation('请输入此设备的访问令牌。')
      password.current?.focus()
      return
    }
    setValidation('')
    submitted.current = true
    connect(name, token, remember)
  }

  return (
    <dialog
      ref={ref}
      className="modal sync-dialog"
      aria-labelledby="sync-heading"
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
        <h2 id="sync-heading">
          <Cloud />
          云同步
        </h2>
        <button className="icon" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      {status !== 'off' && <Status state={state} />}
      <p className="sync-scope">
        同步范围包括卡片、遮盖和复习计划。每张卡的记忆阶段、复习时间、下次到期时间、已记住和归零状态都会同步。
      </p>
      {editing ? (
        <form onSubmit={submit} autoComplete="off">
          {!replacing && (
            <>
              <p>
                使用自己的 GitHub
                私有仓库同步全部项目。首次连接会合并两端数据，云端已有数据时跳过本机未修改的示例。
              </p>
              <div className="field">
                <div className="sync-label">
                  <label htmlFor="sync-repo">私有仓库</label>
                  <a href="https://github.com/new?name=NuoJi-Data" target="_blank" rel="noopener noreferrer">
                    创建私有仓库
                    <ExternalLink />
                  </a>
                </div>
                <input
                  id="sync-repo"
                  type="text"
                  required
                  disabled={busy}
                  value={repo}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="所有者/仓库名"
                  onChange={(e) => {
                    setRepo(e.target.value)
                    setValidation('')
                  }}
                />
                <small>请改为自己的仓库地址，创建时选择私有（Private）。</small>
              </div>
            </>
          )}
          <div className="field">
            <div className="sync-label">
              <label htmlFor="sync-token">访问令牌</label>
              <a href={tokenPage} target="_blank" rel="noopener noreferrer">
                生成细粒度令牌
                <ExternalLink />
              </a>
            </div>
            <input
              ref={password}
              id="sync-token"
              type="password"
              required
              autoComplete="off"
              disabled={busy}
              placeholder="粘贴此设备的 GitHub 令牌"
              onChange={() => setValidation('')}
            />
            <small>
              每台设备单独生成令牌。选「Only select repositories」，仅授权该私有仓库，将 Contents 设为读写。
            </small>
          </div>
          <label className="sync-remember">
            <input
              type="checkbox"
              checked={remember}
              disabled={busy}
              onChange={(e) => setRemember(e.target.checked)}
            />
            在此设备记住令牌
          </label>
          <p className="sync-note">
            仅在可信的私人设备上勾选。即使令牌加密保存在浏览器中，同源的 GitHub Pages
            网页脚本仍可能读取它。卡片在私有仓库中以明文保存，并保留版本历史。
          </p>
          {validation && (
            <p className="error" role="alert">
              {validation}
            </p>
          )}
          <footer>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => {
                if (!replacing) return close()
                setValidation('')
                setReplacing(false)
                setRemember(false)
              }}
            >
              取消
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? '连接中…' : replacing ? '替换并同步' : '连接并同步'}
            </button>
          </footer>
        </form>
      ) : (
        <>
          <div className="sync-actions">
            <button
              className="secondary"
              onClick={() => {
                setRepo(state.repo)
                setReplacing(true)
                setRemember(false)
              }}
              disabled={busy}
            >
              <KeyRound />
              替换令牌
            </button>
            <button className="primary" disabled={busy} onClick={sync}>
              <RefreshCw />
              {busy ? '同步中…' : retry ? '重试同步' : '立即同步'}
            </button>
          </div>
          <p>
            {state.remembered ? '此浏览器已记住令牌。' : '此浏览器未记住令牌。'}
            断开连接只会停止本机同步，保留本机与仓库中的数据。
          </p>
          <footer>
            <button className="ghost danger" onClick={disconnect} disabled={busy}>
              <Unplug />
              断开连接
            </button>
            <button className="secondary" onClick={backup}>
              <Download />
              导出备份
            </button>
          </footer>
        </>
      )}
    </dialog>
  )
}
