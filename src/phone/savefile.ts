import { migrate, type MayorlyState } from '@core/index'
import { copyFile, listFiles, readJson, readText, removeFile, renameFile, writeJson } from './platform'
import { readSecret } from './shared'

// The phone's save and its copies. A save that is there and cannot be read is never written over: first the
// newest copy that can be read takes its place, and the file itself is kept under another name. Where there is
// no such copy, or iOS does not hand the file over at all, nothing is written until somebody has been told and has
// said to go on (main.tsx shows it). A copy is made once a day, as on a computer (src/main/store.ts), and one
// before a sync brings the account's; each has the sync's mark of that time in it, so one put back is merged
// with the account and never taken for in step with it.

export const STATE = 'state.json'
/** What the sync last matched the server on (account.ts). */
export const MARK = 'sync.json'
const COPIES = 'copies'
/** A week of days. A computer keeps two, but a phone's Library goes into its iCloud backup. */
const DAILY_KEEP = 7
/** iOS may need a moment after a restart or an unlock before it hands a file over. */
const AGAIN_MS = [300, 900]

/**
 * There is a save and it did not open: `closed`, iOS would not hand it over, so it may well be whole; `broken`, it was
 * read, makes no sense, and neither does any copy; `stuck`, it could not be kept under another name either. Nothing
 * has been written.
 */
export class SaveTrouble extends Error {
  constructor(readonly kind: 'closed' | 'broken' | 'stuck', detail: string, /** Signed in here, so the account has the tasks too. */ readonly account: boolean) {
    super(detail)
    this.name = 'SaveTrouble'
  }
}

export interface Save {
  /** As it was written, and as it was read. */
  raw: unknown
  state: MayorlyState
  mark: unknown
  /** Set when this is a copy: when it was made, and whether the save itself was there at all. */
  copy?: { at: number; gone: boolean }
}

interface Copy { at: number; state: unknown; mark?: unknown }

const parsed = (text: string): { raw: unknown; state: MayorlyState } | null => {
  try {
    const raw: unknown = JSON.parse(text)
    const state = migrate(raw)
    return state && { raw, state }
  } catch {
    return null
  }
}
const words = (err: unknown) => (err instanceof Error ? err.message : String(err))

async function patient(name: string): Promise<string | null> {
  for (const ms of AGAIN_MS) {
    try {
      return await readText(name)
    } catch {
      await new Promise((r) => setTimeout(r, ms))
    }
  }
  return readText(name)
}

/** The newest copy that can be read, and those on the way to it that make no sense. One an older app made before a sync is the state alone, with no mark. */
async function newestCopy(): Promise<{ copy: { raw: unknown; state: MayorlyState; mark: unknown; at: number } | null; spoilt: string[] }> {
  const spoilt: string[] = []
  const of = async (folder: string, is: RegExp) => (await listFiles(folder).catch(() => [])).filter((f) => is.test(f.name)).map((f) => ({ name: folder ? `${folder}/${f.name}` : f.name, at: f.at }))
  const all = [...await of(COPIES, /^day-.*\.json$/), ...await of('', /^backup-.*\.json$/)].sort((a, b) => b.at - a.at)
  for (const { name, at } of all) {
    const text = await readText(name).catch(() => null)
    if (text === null) continue
    try {
      const c = JSON.parse(text) as Partial<Copy>
      const kept = c && typeof c === 'object' && c.state ? { state: c.state, mark: c.mark ?? null, at: Number.isFinite(c.at) ? c.at! : at } : { state: c, mark: null, at }
      const state = migrate(kept.state)
      if (state) return { copy: { raw: kept.state, state, mark: kept.mark, at: kept.at }, spoilt }
    } catch {
      // The next one.
    }
    spoilt.push(name)
  }
  return { copy: null, spoilt }
}

/** The file under another name, copied where that can be done, so that it stays in its place until something better is there. */
async function putAside(): Promise<void> {
  const to = `state.unreadable-${Date.now()}.json`
  await copyFile(STATE, to).catch(() => renameFile(STATE, to))
}

/** Damaged copies out of the days' names, or a day with one would get no other. */
async function outOfTheWay(names: string[]): Promise<void> {
  for (const name of names) if (name.startsWith(`${COPIES}/`)) await renameFile(name, name.replace('/', '/unreadable-')).catch(() => {})
}

/**
 * What this phone starts from; null on a first run. `goOn`: somebody has been told that the save does not open, and
 * goes on without it, with a copy or with nothing.
 */
export async function openSave(goOn = false): Promise<Save | null> {
  const account = async () => (await readSecret<{ token?: string }>('session').catch(() => null))?.token !== undefined
  let gone = false
  let closed: string | null = null
  try {
    const text = await patient(STATE)
    const whole = text === null ? null : parsed(text)
    if (whole) return { ...whole, mark: await readJson(MARK) }
    gone = text === null
  } catch (err) {
    closed = words(err)
  }
  if (closed !== null && !goOn) throw new SaveTrouble('closed', closed, await account())
  const { copy, spoilt } = await newestCopy()
  // The last save's mark is not this one's. Left there, a launch or two later it would have the sync take all that
  // is missing here for deleted on this phone, and take it off every device.
  if (!copy && gone) {
    await removeFile(MARK)
    await outOfTheWay(spoilt)
    return null
  }
  if (!copy && !goOn) throw new SaveTrouble('broken', 'The save and its copies could not be read', await account())
  if (!gone) {
    try {
      await putAside()
    } catch (err) {
      throw new SaveTrouble('stuck', words(err), await account())
    }
  }
  await removeFile(MARK)
  await outOfTheWay(spoilt)
  if (!copy) return null
  try {
    // In its place before anything else happens: an app closed here finds it, and its own mark after it.
    await writeJson(STATE, copy.raw)
    if (copy.mark) await writeJson(MARK, copy.mark)
  } catch (err) {
    console.error('[save] the copy could not be written in its place yet:', err)
  }
  return { raw: copy.raw, state: copy.state, mark: copy.mark, copy: { at: copy.at, gone } }
}

/** The day a copy is named after, by the phone's own clock. */
export const copyDay = (now: number): string => {
  const d = new Date(now)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The first of a day is kept, and a week of them. */
export async function dailyCopy(state: unknown, mark: unknown, now = Date.now()): Promise<void> {
  const name = `day-${copyDay(now)}.json`
  const days = (await listFiles(COPIES).catch(() => [])).map((f) => f.name).filter((n) => /^day-.*\.json$/.test(n))
  if (days.includes(name)) return
  await writeJson(`${COPIES}/${name}`, { at: now, mark, state } satisfies Copy)
  for (const old of [...days, name].sort().reverse().slice(DAILY_KEEP)) await removeFile(`${COPIES}/${old}`)
}

/** As it is now, before something replaces the whole of it. The next one takes its place. */
export const copyBefore = (reason: string, state: MayorlyState, mark: unknown): Promise<void> =>
  writeJson(`backup-${reason}.json`, { at: Date.now(), mark, state } satisfies Copy)
