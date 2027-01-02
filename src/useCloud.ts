import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { GitHubStore, SyncError, type Connection, type Snapshot } from './github'
import { mergeLibraries } from './merge'
import { examples, type Project } from './model'
import { saveLibrary } from './libraryStorage'
import { checkpoint, loadCheckpoint, restore, remember, forget } from './syncStorage'
import type { SyncState } from './SyncDialog'
import { parseBackup } from './backup'

type Session = { repo: string; store: GitHubStore; cache?: Snapshot; remembered: boolean }
const off: SyncState = { repo: '', status: 'off' }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function pristine(p: Project) {
  const sample = examples()
  function normalized(project: Project) {
    const ref = (id: string | null) => project.categories.findIndex((c) => c.id === id)
    return JSON.stringify(
      {
        ...project,
        categories: project.categories.map((c) => ({ ...c, parent: ref(c.parent) })),
        cards: project.cards.map((c) => ({ ...c, category: ref(c.category) })),
      },
      (key, v) => (key === 'id' ? undefined : v),
    )
  }
  return p.name === sample.name && normalized(p) === normalized(sample)
}

export function useCloud(
  projects: Project[],
  apply: (projects: Project[]) => void,
  paused: boolean,
  failed: boolean,
  notice: (s: string) => void,
  studying: boolean,
) {
  const [state, set] = useState<SyncState>(off)
  const session = useRef<Session | null>(null)
  const running = useRef<AbortController | null>(null)
  const latest = useRef({ projects, apply, paused, failed, notice })
  const revision = useRef(0)
  const retry = useRef(0)
  const timer = useRef(0)
  const wasStudying = useRef(studying)
  const pendingSince = useRef<number | undefined>(undefined)
  const flushAfterWrite = useRef(false)
  useLayoutEffect(() => {
    latest.current = { projects, apply, paused, failed, notice }
  })
  function queue(delay: number) {
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void sync(), delay)
  }
  function refresh() {
    if (session.current && navigator.onLine && Date.now() >= retry.current) void sync()
  }
  function flushPending() {
    if (!session.current || pendingSince.current === undefined) return
    if (running.current) flushAfterWrite.current = true
    else refresh()
  }
  async function sync(candidate?: Connection, persist = false, restoring = false) {
    const id = revision.current
    if (running.current || (!session.current && !candidate)) return
    if (latest.current.failed) {
      set((s) => ({ ...s, status: 'error', message: '本地保存失败，已暂停同步。请先备份卡片。' }))
      return
    }
    if (!candidate && latest.current.paused) return
    clearTimeout(timer.current)
    const controller = new AbortController()
    const { signal } = controller
    running.current = controller
    const timeout = setTimeout(() => controller.abort(), 40000)
    const check = () => {
      if (signal.aborted || revision.current !== id) throw new SyncError('network')
    }
    try {
      let client = session.current
      if (candidate) {
        set((s) => ({ ...s, status: 'connecting', message: undefined }))
        const store = new GitHubStore(candidate)
        const saved = await loadCheckpoint(candidate.repo)
        check()
        client = { repo: candidate.repo, store, cache: saved?.snapshot, remembered: persist }
      } else set((s) => ({ ...s, status: 'syncing', message: undefined }))
      if (!client) return
      const { repo, store } = client
      if (restoring) session.current = client
      for (let attempt = 0; attempt < 3; attempt++) {
        const base = client.cache
        const remote = await store.read(signal, base)
        check()
        if (candidate) {
          if (!restoring) {
            if (persist) await remember(candidate)
            else await forget()
            check()
          }
          session.current = client
          set({ repo, status: 'syncing', remembered: persist })
          candidate = undefined
        }
        if (latest.current.paused || latest.current.failed) {
          set((s) => ({ ...s, status: 'paused', message: '结束编辑或关闭操作窗口后自动继续。' }))
          return
        }
        if (!remote && base)
          throw new SyncError('missing', '云端卡库文件已移除，请先在 GitHub 恢复 nuoji.json。')
        const local = latest.current.projects
        const mine = remote && !base ? local.filter((p) => !pristine(p)) : local
        const merged =
          !remote || base?.sha === remote.sha
            ? { projects: local, conflicts: 0 }
            : !mine.length || same(local, base?.projects)
              ? { projects: remote.projects, conflicts: 0 }
              : mergeLibraries(base?.projects ?? null, mine, remote.projects)
        const result = merged.projects
        let uploaded = remote
        if (!remote || !same(remote.projects, result)) {
          try {
            uploaded = await store.write(result, remote?.sha, signal)
          } catch (e) {
            if (e instanceof SyncError && e.code === 'conflict' && attempt < 2) continue
            throw e
          }
        }
        check()
        // A write may have finished while another edit was saved. Re-read and
        // merge with the previous common ancestor instead of replacing the edit.
        if (latest.current.projects !== local || latest.current.paused || latest.current.failed) {
          set((s) => ({ ...s, status: 'pending' }))
          queue(1600)
          return
        }
        if (!same(local, result)) {
          const raw = JSON.stringify(result)
          parseBackup(raw)
          await saveLibrary(result, raw)
          check()
          if (latest.current.projects !== local || latest.current.paused || latest.current.failed) {
            set((s) => ({ ...s, status: 'pending' }))
            queue(1600)
            return
          }
          latest.current.apply(result)
        }
        if (!uploaded) throw new SyncError('invalid')
        client.cache = uploaded
        const time = Date.now()
        if (base !== uploaded) await checkpoint(repo, uploaded, time)
        check()
        // A grade can land while IndexedDB is committing the checkpoint.
        // Never report the previous snapshot as the latest one in that case.
        if (latest.current.projects !== local && latest.current.projects !== result) {
          set((s) => ({ ...s, status: 'pending' }))
          queue(1600)
          return
        }
        pendingSince.current = undefined
        if (merged.conflicts)
          latest.current.notice('同步时处理了 ' + merged.conflicts + ' 处冲突，请检查合并结果')
        retry.current = 0
        set((s) => ({
          ...s,
          repo,
          status: 'ok',
          message: undefined,
          conflicts: merged.conflicts || s.conflicts,
          lastSync: time,
          remembered: persist || client.remembered,
        }))
        return
      }
    } catch (e) {
      if (revision.current !== id) return
      const problem = signal.aborted ? new SyncError('network') : e
      const active = session.current
      const offline = problem instanceof SyncError && problem.code === 'network'
      const rate = problem instanceof SyncError && problem.code === 'rate'
      retry.current = Date.now() + (rate ? 120000 : offline ? 20000 : 60000)
      set((s) => ({
        ...s,
        repo: active?.repo || '',
        remembered: active?.remembered,
        status: offline ? 'offline' : 'error',
        message:
          problem instanceof SyncError
            ? problem.message
            : '无法保存同步记录，请检查浏览器存储空间并导出备份。',
      }))
    } finally {
      clearTimeout(timeout)
      if (running.current === controller) {
        running.current = null
        if (flushAfterWrite.current) {
          flushAfterWrite.current = false
          flushPending()
        }
      }
    }
  }
  useEffect(() => {
    const version = revision.current
    restore()
      .then((c) => {
        if (c && revision.current === version) void sync(c, true, true)
      })
      .catch(() => {
        if (version === revision.current)
          set({ ...off, status: 'error', message: '无法读取同步设置，请允许本地存储并重新连接。' })
      })
    const resume = () => {
      if (!document.hidden) refresh()
    }
    const visibility = () => {
      if (document.hidden) flushPending()
      else resume()
    }
    const online = () => {
      retry.current = 0
      resume()
    }
    const interval = setInterval(resume, 30000)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', flushPending)
    window.addEventListener('online', online)
    window.addEventListener('focus', resume)
    return () => {
      revision.current++
      running.current?.abort()
      clearInterval(interval)
      clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', flushPending)
      window.removeEventListener('online', online)
      window.removeEventListener('focus', resume)
    }
  }, [])
  useLayoutEffect(() => {
    const ended = wasStudying.current && !studying
    wasStudying.current = studying
    if (!session.current || failed) return
    if (!same(session.current.cache?.projects, projects)) {
      const now = Date.now()
      pendingSince.current ??= now
      set((s) => ({ ...s, status: 'pending' }))
      if (paused) return
      if (ended || document.hidden) flushPending()
      // Batch rapid grading without postponing uploads indefinitely.
      const delay = Math.min(1800, pendingSince.current + 8000 - now)
      if (!running.current) queue(Math.max(0, delay, retry.current - now))
    } else {
      pendingSince.current = undefined
      if (!paused && !running.current) queue(Math.max(1200, retry.current - Date.now()))
    }
  }, [projects, paused, failed, studying])
  return {
    state,
    refresh,
    sync: () => void sync(),
    connect(repo: string, token: string, remembered: boolean) {
      if (running.current) return
      revision.current++
      void sync({ repo, token }, remembered)
    },
    async disconnect() {
      revision.current++
      clearTimeout(timer.current)
      pendingSince.current = undefined
      flushAfterWrite.current = false
      running.current?.abort()
      running.current = null
      session.current = null
      try {
        await forget()
        set(off)
      } catch {
        set({ ...off, status: 'error', message: '无法清除本机授权，请到 GitHub 撤销此令牌。' })
      }
    },
  }
}
