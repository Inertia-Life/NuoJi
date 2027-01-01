import type { Connection, Snapshot } from './github'
import { parseBackup } from './backup'

const dbName = 'nuoji-sync-v1'
let opened: Promise<IDBDatabase> | undefined

function database() {
  if (!opened)
    opened = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('sync')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('IndexedDB blocked'))
    })
  return opened
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('sync', mode)
    const request = run(tx.objectStore('sync'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
function get<T>(key: string): Promise<T | undefined> {
  return transaction('readonly', (store) => store.get(key))
}

type Stored = { key: CryptoKey; iv: Uint8Array<ArrayBuffer>; cipher: ArrayBuffer; repo: string }
const aad = (repo: string) => new TextEncoder().encode('nuoji-v1:' + repo)

// Never serialize credentials to the library, exports, URLs or preferences.
// A local non-extractable key protects the bytes at rest, not against
// scripts executing on the same origin. Only persist after an explicit opt-in.
export async function remember(connection: Connection) {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(connection.repo) },
    key,
    new TextEncoder().encode(connection.token),
  )
  await transaction('readwrite', (store) =>
    store.put({ key, iv, cipher, repo: connection.repo }, 'connection'),
  )
}

export function forget() {
  return transaction('readwrite', (store) => store.delete('connection'))
}

export async function restore(): Promise<Connection | null> {
  const record = await get<Stored>('connection')
  if (!record) return null
  const { iv, key, repo, cipher } = record
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad(repo) }, key, cipher)
  return { repo, token: new TextDecoder().decode(data) }
}

type Checkpoint = { snapshot: Snapshot; time: number }
const checkpointKey = (repo: string) => 'base:' + repo.toLowerCase()
export async function loadCheckpoint(repo: string) {
  const saved = await get<Checkpoint>(checkpointKey(repo))
  if (saved) {
    parseBackup(JSON.stringify(saved.snapshot.projects))
    if (!/^[a-f0-9]{40,64}$/i.test(saved.snapshot.sha)) throw new Error('Invalid checkpoint')
  }
  return saved
}
export async function checkpoint(repo: string, snapshot: Snapshot, time: number) {
  await transaction('readwrite', (store) => store.put({ snapshot, time }, checkpointKey(repo)))
}
