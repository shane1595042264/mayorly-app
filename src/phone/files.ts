import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { isFileId } from '@core/index'
import { KEEP_MAX, safeName, type FilesHere } from '../shared/files'
import { filesHere, type FileStore, type FileSync } from '../shared/filesync'
import { filesWith } from '../renderer/src/lib/addFiles'
import { download, fileDb, fileMemory, webSha } from '../renderer/src/lib/filedb'
import { onSessionToken, sessionToken } from './account'
import type { PhoneEngine } from './engine'
import { API_URL, listFiles, native, readJson, removeFile, renameFile, writeJson } from './platform'
import { act, current } from './store'

// The bytes of the pictures and files on tasks, on the phone: in the app's own folder beside its save, in a browser in
// the browser's own database. Sent and fetched as on a computer (shared/filesync.ts), while Mayorly is in front.

const FOLDER = 'files'
const ROOT = `mayorly/${FOLDER}`
const DIR = Directory.Library

/** As the plugin takes them: a file's bytes go to iOS as base64. */
export const toBase64 = (bytes: Uint8Array): Promise<string> => new Promise((yes, no) => {
  const r = new FileReader()
  r.onload = () => yes(String(r.result).slice(String(r.result).indexOf(',') + 1))
  r.onerror = () => no(r.error ?? new Error('unreadable'))
  r.readAsDataURL(new Blob([bytes as Uint8Array<ArrayBuffer>]))
})

export const phoneStore: FileStore = {
  async list() {
    await Filesystem.mkdir({ path: ROOT, directory: DIR, recursive: true }).catch(() => {})
    return (await listFiles(FOLDER)).map((f) => f.name).filter(isFileId)
  },
  async read(id) {
    if (!isFileId(id) || !(await listFiles(FOLDER)).some((f) => f.name === id)) return null
    // The page's own server gives a file as it is, where the plugin would give it as text a third longer.
    const { uri } = await Filesystem.getUri({ path: `${ROOT}/${id}`, directory: DIR })
    const res = await fetch(Capacitor.convertFileSrc(uri))
    if (!res.ok) throw new Error('It could not be read.')
    return new Uint8Array(await res.arrayBuffer())
  },
  async write(id, bytes) {
    const beside = `.${id}.tmp`
    await Filesystem.writeFile({ path: `${ROOT}/${beside}`, data: await toBase64(bytes), directory: DIR, recursive: true })
    await renameFile(`${FOLDER}/${beside}`, `${FOLDER}/${id}`)
  },
  remove: (id) => removeFile(`${FOLDER}/${id}`),
  loadSince: async () => (await readJson<Record<string, number>>(`${FOLDER}-unnamed.json`)) ?? {},
  saveSince: (since) => writeJson(`${FOLDER}-unnamed.json`, since),
}

/** iOS's sheet, or the one of a browser that has one. Asked for within a tap, so the bytes are read before (FileLook.tsx). */
export const asShared = (name: string, type: string, bytes: Uint8Array): File => new File([bytes as Uint8Array<ArrayBuffer>], safeName(name), { type })
export const canShare = (f: File): boolean => typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] })
/** False when somebody thought better of it. */
export async function share(f: File): Promise<boolean> {
  try {
    await navigator.share({ files: [f] })
    return true
  } catch (err) {
    if ((err as { name?: string }).name === 'AbortError') return false
    throw err
  }
}

let sync: FileSync | null = null
let here: FilesHere | null = null
/** Begun once, by whoever is first: the app as it starts, or a task's sheet. */
export function startFiles(engine: PhoneEngine): FilesHere {
  if (here) return here
  const made = filesHere({
    store: engine.scratch ? fileMemory() : native ? phoneStore : fileDb(), api: engine.scratch ? '' : API_URL, token: sessionToken, state: () => engine.state, sha: webSha,
  }, {
    most: KEEP_MAX.phone,
    // An iPhone's app has nowhere to put a download: there it is shared, to Files or anywhere else.
    ...(native ? {} : { save: async (f) => (download(safeName(f.name), await here!.read(f.id), f.type), true) }),
  })
  here = made.here
  sync = made.sync
  filesWith({ here, act, state: current })
  if (engine.scratch) return here
  engine.on(() => sync!.look())
  onSessionToken((_token, renewed) => { if (!renewed) sync!.session() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync!.look() })
  setTimeout(() => void sync!.tidy().catch((err) => console.warn('[files] could not tidy up:', err instanceof Error ? err.message : err)), 60_000)
  return here
}
