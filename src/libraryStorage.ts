import { examples, loadProjects, storageKey, type Project } from './model'
import { parseBackup } from './backup'

// Small libraries stay compatible with the original standalone file. Once the
// library moves to IndexedDB, this key only holds a pointer, never a stale copy.
const smallLimit = 1_500_000
const storeName = 'libraries'
let expected: string | null
let libraryId: string | undefined
let revision = 0
let lastSaved: Project[] | undefined
let pending = Promise.resolve()

async function transaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('nuoji-library-v1', 1)
    open.onupgradeneeded = () => open.result.createObjectStore(storeName)
    open.onerror = () => reject(open.error)
    open.onblocked = () => {
      open.onsuccess = () => open.result.close()
      reject(new Error('卡库被其他页面占用'))
    }
    open.onsuccess = () => resolve(open.result)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode)
      const request = run(tx.objectStore(storeName))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error || new Error('卡库已在其他页面更新'))
    })
  } finally {
    db.close()
  }
}

export async function loadLibrary(): Promise<ReturnType<typeof loadProjects>> {
  try {
    expected = localStorage.getItem(storageKey)
    if (!expected?.trimStart().startsWith('{')) {
      const state = loadProjects()
      if (expected && !state.failed && expected.length <= smallLimit) lastSaved = state.projects
      return state
    }
    const id = JSON.parse(expected).indexedDB
    if (!id || typeof id !== 'string') throw new Error('无效的卡库地址')
    const raw: string = await transaction('readonly', (store) => {
      const version = store.get('version:' + id)
      version.onsuccess = () => (revision = version.result)
      return store.get(id)
    })
    if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('卡库版本无效')
    lastSaved = parseBackup(raw)
    libraryId = id
    return { projects: lastSaved, failed: false }
  } catch {
    // The caller blocks autosave and cloud sync on a failed load.
    return { projects: [examples()], failed: true }
  }
}

function ensureCurrent() {
  if (localStorage.getItem(storageKey) !== expected) throw new Error('卡库已在其他页面更新')
}

async function persist(raw: string) {
  ensureCurrent()
  if (!libraryId && raw.length <= smallLimit) {
    try {
      localStorage.setItem(storageKey, raw)
      expected = raw
      return
    } catch {
      // Other origin data can exhaust the Web Storage quota early.
    }
  }
  const id = libraryId || crypto.randomUUID()
  const versionKey = 'version:' + id
  try {
    await transaction('readwrite', (store) => {
      const previous = store.get(versionKey)
      previous.onsuccess = () => {
        // Validate the revision inside the same transaction as the write.
        // Reading a separate version key avoids copying the entire old library.
        if ((previous.result ?? 0) !== revision) return store.transaction.abort()
        store.put(raw, id)
        store.put(revision + 1, versionKey)
      }
      return previous
    })
  } catch (error) {
    // Some private browsers disable IndexedDB but still allow Web Storage.
    if (libraryId || raw.length <= smallLimit) throw error
    ensureCurrent()
    localStorage.setItem(storageKey, raw)
    expected = raw
    return
  }
  if (!libraryId) {
    // Publish the pointer only after the entire IndexedDB write has committed.
    const marker = JSON.stringify({ indexedDB: id })
    try {
      ensureCurrent()
      localStorage.setItem(storageKey, marker)
    } catch (error) {
      // A concurrent migration may have won. Drop only our unpublished copy.
      await transaction('readwrite', (store) => {
        store.delete(versionKey)
        return store.delete(id)
      }).catch(() => {})
      throw error
    }
    expected = marker
    libraryId = id
  }
  revision++
}

export function saveLibrary(projects: Project[], raw?: string): Promise<void> {
  const write = pending.then(async () => {
    if (projects === lastSaved) return
    await persist(raw ?? JSON.stringify(projects))
    lastSaved = projects
  })
  // Report failures to the caller without poisoning the queue for later retries.
  pending = write.catch(() => {})
  return write
}
