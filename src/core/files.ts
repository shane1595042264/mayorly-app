import { cut } from './format'
import type { FileRef, Id, MayorlyState } from './model'

// Pictures and files on a task or a couch item. The account keeps only what one is called, what kind it is, how big, and
// the sha256 of its bytes, which is its id: the bytes themselves lie beside the save and on the server (shared/files.ts,
// shared/filesync.ts), never in here. So the same picture on two tasks is kept once, and one that changed is another.

/** So many on one task. */
export const FILES_MOST = 20
const NAME_LONG = 120
const HASH = /^[0-9a-f]{64}$/
export const isFileId = (id: unknown): id is string => typeof id === 'string' && HASH.test(id)

/** What a file may be called: one line, no path in it and nothing that turns the direction of the words round, so "exe.txt" is what it ends in. */
export const cleanFileName = (raw: unknown): string =>
  typeof raw === 'string' ? cut(raw.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[\\/]/g, ' ').replace(/\s+/g, ' ').trim(), NAME_LONG).trim() : ''

const whole = (n: unknown, most = Number.MAX_SAFE_INTEGER): number | null => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= most ? Math.round(n) : null)

/** One as it should be, or null for what is none. */
export function cleanFile(raw: unknown): FileRef | null {
  const x = raw as Partial<FileRef> | null | undefined
  const size = whole(x?.size)
  if (!x || !isFileId(x.id) || size === null) return null
  const type = typeof x.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(x.type) ? cut(x.type.toLowerCase(), 100) : 'application/octet-stream'
  const [w, h] = [whole(x.w, 100_000), whole(x.h, 100_000)]
  return { id: x.id, name: cleanFileName(x.name) || 'File', type, size, at: whole(x.at) ?? 0, ...(w && h ? { w, h } : {}) }
}

/** A list of them, each once and as many as a task may have. */
export function cleanFiles(raw: unknown): FileRef[] {
  if (!Array.isArray(raw)) return []
  const all = new Map<string, FileRef>()
  for (const f of raw.map(cleanFile)) if (f && !all.has(f.id)) all.set(f.id, f)
  return [...all.values()].slice(0, FILES_MOST)
}

/** Files as they should be, of a save that has them; nothing for one that has none, or a load would write each task anew. */
export const filesOf = (x: { files?: FileRef[] }): { files?: FileRef[] } => (x.files === undefined ? {} : { files: cleanFiles(x.files) })

/** With one more, or several: what is on it already stays as it is, and past what a task may have nothing is added. `to`: at this place, for one that is put back. */
export function withFiles(have: FileRef[] | undefined, more: FileRef[], to?: number): FileRef[] {
  const all = [...(have ?? [])]
  const add = cleanFiles(more).filter((f) => !all.some((x) => x.id === f.id)).slice(0, Math.max(0, FILES_MOST - all.length))
  all.splice(to === undefined || !Number.isFinite(to) ? all.length : Math.max(0, Math.min(all.length, Math.round(to))), 0, ...add)
  return all
}

/**
 * What an app from before files sent on: it kept them on what it did not touch, and left them out of a task it wrote
 * anew. They are as this copy has them; taken off by hand the list is there and empty (`task/file-remove`).
 */
export const filesBack = <T extends { files?: FileRef[] }>(theirs: T, mine: T | undefined): T =>
  theirs.files !== undefined || !mine?.files ? theirs : { ...theirs, files: mine.files }

/** Every file something in the account names, the trash and what is over included, with one of the refs to it. */
export function filesNamed(s: Pick<MayorlyState, 'entries' | 'leisure' | 'trash'>): Map<string, FileRef> {
  const all = new Map<string, FileRef>()
  for (const list of [s.entries, s.leisure, s.trash]) for (const x of list) for (const f of x.files ?? []) if (!all.has(f.id)) all.set(f.id, f)
  return all
}

/** What was put on tasks and taken off them between two states, for an undo: only of tasks that are in both, since one that came or went took its files along. */
export function filesChanged(before: Pick<MayorlyState, 'entries' | 'leisure'>, after: Pick<MayorlyState, 'entries' | 'leisure'>): FileChange[] {
  const out: FileChange[] = []
  for (const [was, is] of [[before.entries, after.entries], [before.leisure, after.leisure]] as const) {
    if (was === is) continue
    const had = new Map<Id, { files?: FileRef[] }>(was.map((x) => [x.id, x]))
    for (const x of is) {
      const old = had.get(x.id)
      if (!old || old === x || old.files === x.files) continue
      const [a, b] = [old.files ?? [], x.files ?? []]
      for (const [at, f] of a.entries()) if (!b.some((y) => y.id === f.id)) out.push({ task: x.id, title: x.title, file: f, at, did: 'off' })
      for (const [at, f] of b.entries()) {
        const same = a.find((y) => y.id === f.id)
        if (!same) out.push({ task: x.id, title: x.title, file: f, at, did: 'on' })
        else if (same.name !== f.name) out.push({ task: x.id, title: x.title, file: f, at, did: 'named', was: same.name })
      }
    }
  }
  return out
}
export interface FileChange {
  task: Id
  title: string
  file: FileRef
  /** Where it stood on the task. */
  at: number
  did: 'on' | 'off' | 'named'
  /** What it was called. */
  was?: string
}
