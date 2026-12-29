import { android } from './android'
import { accountCopy, dayAt, mergeStates, migrate, type MayorlyState } from '@core/index'
import { exported, type ExportKind } from '../shared/export'
import { IMPORT_BYTES, IMPORT_TYPES, textOf, type GroupPlan, type ImportFile, type Plan, type To } from '../shared/import'
import type { PhoneEngine } from './engine'
import { native } from './platform'

// Moving in and out on this phone (ui/MoveIn.tsx), the part with no screen: a file handed over, files read as they are
// picked, where a project may go, and Mayorly's own data put together with what is here or in the place of it.

// ------------------------------------------------------------------ out

export type OutKind = 'all' | ExportKind
/** A file to hand over: its name, what is in it, and what it is. `all` is what a computer's Export writes, and its Import takes. */
export function fileOf(s: MayorlyState, kind: OutKind, now: number): { name: string; text: string; type: string } {
  if (kind !== 'all') return { ...exported(s, kind, now), type: kind === 'markdown' ? 'text/markdown' : 'text/csv' }
  return { name: `Mayorly-${dayAt(now, s.settings.calendar.tz)}.json`, text: JSON.stringify({ app: 'mayorly', exportedAt: new Date(now).toISOString(), state: accountCopy(s) }, null, 2), type: 'application/json' }
}

/** What became of one handed over: to whoever was picked, into the downloads, onto the clipboard as text, or nowhere, as somebody thought better of it. */
export type Handed = 'shared' | 'saved' | 'copied' | 'left'
/**
 * Hands a file over. iOS's own sheet has Save to Files, Mail and every app that takes one; it opens only within the tap, so
 * nothing may be waited for first. A computer's browser downloads it.
 */
export async function handOver({ name, text, type }: ReturnType<typeof fileOf>): Promise<Handed> {
  const file = new File([text], name, { type })
  if ((native || matchMedia('(pointer: coarse)').matches) && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'left'
      // It would not have it after all: the other ways.
    }
  }
  if (native) {
    await navigator.clipboard.writeText(text)
    return 'copied'
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return 'saved'
}
export const HANDED: Record<Handed, string> = { shared: 'Handed over.', saved: 'It is in your downloads.', copied: `${android ? 'This phone' : 'This iPhone'} would not share the file, so it is copied as text. Paste it where you want it.`, left: '' }

// ------------------------------------------------------------------ in

/** What the picker offers. Named one by one: with nothing said iOS offers the camera too, which Mayorly may not use and has no need of. */
export const ACCEPT = [...IMPORT_TYPES.map((x) => `.${x}`), 'text/csv', 'text/plain', 'text/markdown', 'text/calendar', 'application/json'].join(',')

/** The files somebody picked, as text. */
export const filesOf = (picked: Pick<File, 'name' | 'size' | 'arrayBuffer'>[]): Promise<ImportFile[]> => Promise.all(picked.map(async (f) => {
  if (f.size > IMPORT_BYTES) throw new Error(`${f.name} is too big to be a list of tasks.`)
  return { name: f.name, text: textOf(new Uint8Array(await f.arrayBuffer())) }
}))

export const wordOf = (to: To): string => (to.kind === 'ledger' ? `ledger:${to.id}` : to.kind)
export const toOf = (word: string): To => (word.startsWith('ledger:') ? { kind: 'ledger', id: word.slice(7) } : { kind: word as 'new' })
/** Where a project of a file may go: a ledger, one of its own where the shelf has room, the tray, or nowhere. */
export function waysFor(s: Pick<MayorlyState, 'ledgers'>, plan: Pick<Plan, 'room'>, g: Pick<GroupPlan, 'name' | 'to'>): { word: string; label: string }[] {
  return [
    ...s.ledgers.map((l) => ({ word: `ledger:${l.id}`, label: l.name })),
    ...(g.name !== null && (plan.room > 0 || g.to.kind === 'new') ? [{ word: 'new', label: 'A new ledger' }] : []),
    { word: 'tray', label: 'The tray' }, { word: 'skip', label: 'Leave them out' },
  ]
}

/**
 * Mayorly's own data out of a file: put together with what is here, or in the place of it, as a computer does it
 * (src/main/index.ts). The file goes in as the copy that has heard of nothing since, or an old title would win. `back` puts
 * everything as it was: a phone's copies are for a save that broke, and nobody gets at them by hand.
 */
export function ownIn(engine: Pick<PhoneEngine, 'state' | 'dispatch' | 'deviceId' | 'snapshot'>, raw: unknown, how: 'merge' | 'replace'): { message: string; back?: () => void } {
  const file = migrate(raw)
  if (!file) return { message: 'That file is not a Mayorly export.' }
  engine.snapshot('before-import')
  const was = engine.state
  engine.dispatch({ type: 'sync/replace', state: how === 'replace' ? file : mergeStates(file, was, null, engine.deviceId) })
  const [has, had] = [engine.state.entries.length, was.entries.length]
  const n = has - had
  return {
    message: how === 'replace' ? `Replaced: ${has} ${has === 1 ? 'task' : 'tasks'} and ${engine.state.ledgers.length} ${engine.state.ledgers.length === 1 ? 'ledger' : 'ledgers'} now.` : `Merged: ${n} ${n === 1 ? 'task was' : 'tasks were'} not here.`,
    back: () => engine.dispatch({ type: 'sync/replace', state: accountCopy(was) }),
  }
}
