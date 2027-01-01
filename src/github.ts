import { parseBackup } from './backup.ts'
import type { Project } from './model.ts'

export type Connection = { repo: string; token: string }
export type Snapshot = { sha: string; etag: string; projects: Project[] }

const messages = {
  conflict: '云端版本已变化或写入被拒绝，请重新读取后再同步。',
  auth: '无法授权，请检查 GitHub 令牌和仓库内容读写权限。',
  rate: 'GitHub 请求过于频繁，请稍后重试。',
  invalid: '卡片备份或 GitHub 返回的数据无效。',
  private: '无法确认目标为指定的私有仓库，已停止同步。',
  network: '无法连接 GitHub，请检查网络后重试。',
  missing: '找不到仓库或无权访问，请检查仓库名和令牌权限。',
}
type ErrorCode = keyof typeof messages

export class SyncError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message = messages[code]) {
    super(message)
    this.name = 'SyncError'
    this.code = code
  }
}

const file = '/contents/nuoji.json'
const decoder = new TextDecoder('utf-8', { fatal: true })

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('同步已取消。', 'AbortError')
}

function validSha(sha: unknown): sha is string {
  return typeof sha === 'string' && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(sha)
}

function encode(raw: string): string {
  const bytes = new TextEncoder().encode(raw)
  const chunks = []
  // Keep spreads small and avoid padding in the middle of the base64 stream.
  const step = 3 * 8192
  for (let i = 0; i < bytes.length; i += step) {
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + step))))
  }
  return chunks.join('')
}

async function body(response: Response, signal: AbortSignal) {
  let bytes: ArrayBuffer
  try {
    bytes = await response.arrayBuffer()
  } catch {
    checkAbort(signal)
    throw new SyncError('network')
  }
  checkAbort(signal)
  try {
    return decoder.decode(bytes)
  } catch {
    throw new SyncError('invalid')
  }
}

async function json(response: Response, signal: AbortSignal) {
  const text = await body(response, signal)
  try {
    return JSON.parse(text)
  } catch {
    // Native parse errors can include snippets from a private backup.
    throw new SyncError('invalid')
  }
}

export class GitHubStore {
  readonly #repo: string
  readonly #token: string

  constructor({ repo, token }: Connection) {
    this.#repo = repo.trim()
    this.#token = token.trim()
    if (!/^[a-z0-9][a-z0-9_-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/i.test(this.#repo)) {
      throw new SyncError('invalid', '仓库名请使用「所有者/仓库名」格式。')
    }
    if (!/^[\x21-\x7e]+$/.test(this.#token)) throw new SyncError('auth')
  }

  async #request(
    path: string,
    signal: AbortSignal,
    { accept, etag, payload }: { accept?: string; etag?: string; payload?: string } = {},
  ) {
    checkAbort(signal)
    const url = 'https://api.github.com/repos/' + this.#repo + path
    let response: Response
    try {
      response = await fetch(url, {
        method: payload ? 'PUT' : 'GET',
        headers: {
          Accept: accept || 'application/vnd.github+json',
          Authorization: 'Bearer ' + this.#token,
          ...(etag ? { 'If-None-Match': etag } : {}),
          ...(payload ? { 'Content-Type': 'application/json' } : {}),
        },
        body: payload,
        signal,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
      })
    } catch {
      checkAbort(signal)
      throw new SyncError('network')
    }
    checkAbort(signal)
    if (response.redirected || (response.url && response.url !== url)) throw new SyncError('private')
    const { status, headers } = response
    if (status === 304 && etag) return response
    if (status >= 300 && status < 400) throw new SyncError('private')
    if (status === 404 && path === file && !payload) return response
    if (status === 404) throw new SyncError('missing')
    if (
      status === 429 ||
      (status === 403 &&
        (headers.get('x-ratelimit-remaining') === '0' ||
          headers.has('retry-after') ||
          /rate limit/i.test(await body(response, signal))))
    )
      throw new SyncError('rate')
    if (status === 401 || status === 403) throw new SyncError('auth')
    if (payload && (status === 409 || status === 422)) throw new SyncError('conflict')
    if (!response.ok) throw new SyncError(status >= 500 ? 'network' : 'invalid')
    return response
  }

  async #checkRepo(signal: AbortSignal) {
    const repo = await json(await this.#request('', signal), signal)
    if (
      repo?.private !== true ||
      repo.visibility !== 'private' ||
      typeof repo.full_name !== 'string' ||
      repo.full_name.toLowerCase() !== this.#repo.toLowerCase()
    ) {
      throw new SyncError('private')
    }
  }

  async read(signal: AbortSignal, cache?: Snapshot): Promise<Snapshot | null> {
    await this.#checkRepo(signal)
    const response = await this.#request(file, signal, {
      accept: 'application/vnd.github.object+json',
      etag: cache?.etag,
    })
    if (response.status === 404) return null
    if (response.status === 304 && cache) return cache
    const item = await json(response, signal)
    if (item?.type !== 'file' || !validSha(item.sha)) throw new SyncError('invalid')
    let raw: string
    if (item.encoding === 'none') {
      // Large files omit inline base64. Pin the raw read to the exact blob,
      // never a mutable branch or a download URL supplied in the response.
      const blob = await this.#request('/git/blobs/' + item.sha, signal, {
        accept: 'application/vnd.github.raw+json',
      })
      raw = await body(blob, signal)
    } else {
      if (item.encoding !== 'base64' || typeof item.content !== 'string') throw new SyncError('invalid')
      try {
        raw = decoder.decode(Uint8Array.from(atob(item.content), (c) => c.charCodeAt(0)))
      } catch {
        throw new SyncError('invalid')
      }
    }
    try {
      return { sha: item.sha, etag: response.headers.get('etag') || '', projects: parseBackup(raw) }
    } catch {
      throw new SyncError('invalid')
    }
  }

  async write(projects: Project[], sha: string | undefined, signal: AbortSignal): Promise<Snapshot> {
    checkAbort(signal)
    if (sha !== undefined && !validSha(sha)) throw new SyncError('invalid')
    let snapshot: Project[]
    let payload: string
    try {
      const raw = JSON.stringify(projects)
      snapshot = parseBackup(raw)
      payload = JSON.stringify({ message: '同步糯记卡片', content: encode(raw), sha })
    } catch {
      throw new SyncError('invalid')
    }
    await this.#checkRepo(signal)
    const result = await json(await this.#request(file, signal, { payload }), signal)
    if (!validSha(result?.content?.sha)) throw new SyncError('invalid')
    // A PUT response describes the commit. Only the next GET has a valid
    // conditional tag for the contents representation.
    return { sha: result.content.sha, etag: '', projects: snapshot }
  }
}
