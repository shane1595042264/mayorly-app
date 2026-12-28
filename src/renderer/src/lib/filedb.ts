import type { FileStore } from '../../../shared/filesync'

// The bytes of the files on tasks in a browser: its own database, which holds them as they are. The page Mayorly has at
// /app/ and the HUD's preview both. A look at sample data (`scratch`) keeps nothing.

const NAME = 'mayorly-files'

const done = <T,>(r: IDBRequest<T>): Promise<T> => new Promise((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error) })

export function fileDb(): FileStore {
  let open: Promise<IDBDatabase> | null = null
  const db = () => (open ??= new Promise<IDBDatabase>((yes, no) => {
    const r = indexedDB.open(NAME, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('kept') }
    r.onsuccess = () => {
      // Another tab with a newer page may want it, or the browser took it away: opened again the next time.
      r.result.onversionchange = () => { r.result.close(); open = null }
      r.result.onclose = () => { open = null }
      yes(r.result)
    }
    r.onerror = () => { open = null; no(r.error) }
  }))
  /** Done once it is on the disk, or not at all. */
  const write = async (store: string, how: (s: IDBObjectStore) => void) => {
    const t = (await db()).transaction(store, 'readwrite')
    how(t.objectStore(store))
    await new Promise<void>((yes, no) => { t.oncomplete = () => yes(); t.onabort = t.onerror = () => no(t.error ?? new Error('This browser has no room for it.')) })
  }
  const read = async <T,>(store: string, key: string): Promise<T | undefined> => done((await db()).transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>)
  return {
    list: async () => (await done((await db()).transaction('files').objectStore('files').getAllKeys())).map(String),
    read: async (id) => (await read<Uint8Array>('files', id)) ?? null,
    write: (id, bytes) => write('files', (s) => void s.put(bytes, id)),
    remove: (id) => write('files', (s) => void s.delete(id)),
    loadSince: async () => (await read<Record<string, number>>('kept', 'unnamed')) ?? {},
    saveSince: (since) => write('kept', (s) => void s.put(since, 'unnamed')),
  }
}

export function fileMemory(): FileStore {
  const all = new Map<string, Uint8Array>()
  return { list: async () => [...all.keys()], read: async (id) => all.get(id) ?? null, write: async (id, b) => void all.set(id, b), remove: async (id) => void all.delete(id), loadSince: async () => ({}), saveSince: async () => {} }
}

export async function webSha(bytes: Uint8Array): Promise<string> {
  const is = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
  return [...is].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A copy into the folder the browser puts what one downloads in. */
export function download(name: string, bytes: Uint8Array, type = 'application/octet-stream') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
