import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { firstRunState, hourCycle, migrate, type MayorlyState } from '../core/index'
import { isCopy, packOld, textOf } from './pack'
import { replace, settle, settleFolder } from './whole'

// Local-first: one JSON file in the user's app data folder (AppData on Windows,
// Application Support on macOS), written atomically. Beside it, backups/: one copy a
// day (14 kept) and one before anything that replaces the whole state (a sync, an
// import, one put back by hand from Settings (restore.ts); 6 kept), all but the newest two of them packed (pack.ts). A save that cannot be read, or is gone, falls back to the newest backup
// that can be read, and either way it says so (`trouble`): it never passes for a first run.
// It is written when something in it changed. While the desk only runs on, the heartbeat
// goes into beat.json by itself, some bytes in place of years of them every fifteen seconds.
// The spec's long-term target is SQLite; everything goes through this module
// so swapping the backend touches nothing else.

interface Saved {
  lastBeat: number | null
  state: MayorlyState
  /** What the sync last matched the server on (sync.ts), in the one file, so a save and a backup each have their own. */
  mark?: unknown
  /** Set when the save could not be read and this came from a backup. */
  restoredFrom?: string
  /** No save existed: the first launch on this machine. */
  fresh?: boolean
}

const DAILY_KEEP = 14
const EVENT_KEEP = 6
/** How soon after a change it is written, with what else changes meanwhile. */
const WAIT_MS = 400
/** How soon a write that failed is tried again, for as long as there is something to write. */
const RETRY_MS = 10_000
/** A copy is packed this long after it was made: at a launch there is enough to do without it. */
const PACK_MS = 60_000

/** Something else has the file for a moment: a virus scanner, a program that copies the folder somewhere. */
const HELD = ['EBUSY', 'EPERM', 'EACCES', 'EAGAIN', 'EMFILE', 'ENFILE', 'EIO']
const HELD_TRIES = 10
const HELD_MS = 100

/** The save as it lies there. Nothing of Mayorly runs before it is read, so this waits where it stands, a second at most. */
function readHeld(path: string): Buffer {
  for (let i = 1; ; i++) {
    try {
      return readFileSync(path)
    } catch (err) {
      if (i === HELD_TRIES || !HELD.includes((err as NodeJS.ErrnoException).code ?? '')) throw err
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, HELD_MS)
    }
  }
}

/** What was wrong with the save as it was opened, for the shell to say. */
export interface SaveTrouble {
  /** It could not be read, or there was none though this computer had one. */
  kind: 'damaged' | 'gone'
  /** What it is called now, beside the new one. Null when it could not be moved, or there was none. */
  parked: string | null
  /** The copy that stands in for it, and from when that is. Null: there is none that can be read, and the list is empty. */
  from: { name: string; at: number } | null
}

/** Said on the pet when a copy stands in for the save. */
export function restoredWords(t: SaveTrouble, account: boolean): string {
  const day = new Date(t.from!.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() })
  return `Your save ${t.kind === 'gone' ? 'was gone' : 'could not be read'}, so this is the copy from ${day}.${account ? ' What came after it comes back from your account.' : t.parked ? ' The damaged one is kept beside it.' : ''}`
}

/** Asked before anything else when nothing stands in for it: an empty list with nothing said would look as if nobody had ever been here. */
export function lostQuestion(t: SaveTrouble, account: boolean) {
  return {
    type: 'warning' as const,
    message: t.kind === 'gone' ? 'Your save is gone' : 'Your save is damaged',
    detail: [
      t.kind === 'gone' ? 'Mayorly kept your tasks on this computer before, and the file is no longer there, nor a copy of it that can be read.' : 'It could not be read, and there is no copy of it on this computer that can.',
      account
        ? 'You are signed in: go on, and your tasks come back from your account.'
        : 'You are not signed in, so you would go on with an empty list. An account you used here before still has its tasks: sign in again in Settings, Account. If you keep copies of this computer, Mayorly\'s folder is in them.',
      ...(t.parked ? [`Nothing was thrown away. The damaged save is still in Mayorly's folder, as ${t.parked}.`] : []),
    ].join('\n\n'),
    buttons: ['Go on', 'Show the folder', 'Quit'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }
}

/** Why a write failed, to go behind "could not be saved:". */
function whyNot(err: unknown): string {
  const { code, message } = err as NodeJS.ErrnoException
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'the disk is full'
  if (code === 'EROFS') return 'the disk can only be read'
  if (code === 'EACCES' || code === 'EPERM' || code === 'EBUSY') return 'the system does not let Mayorly write its file'
  return code ? `the disk says ${code}` : (message ?? String(err))
}

export class Store {
  readonly file: string
  readonly backups: string
  /** The last heartbeat, and the one in the save it was written after: beside any other save it says nothing. */
  private readonly beatFile: string
  private timer: NodeJS.Timeout | null = null
  private pending: Saved | null = null
  /** What is on the disk, by reference: the state never changes in place, so the same one need not go there again. */
  private written: Saved | null = null
  /** The last heartbeat on the disk, in the save or beside it. */
  private lastBeat: number | null = null
  private failed = { times: 0, why: '', beat: false }
  /** How long the save is, as it was last read or written. */
  size = 0
  /**
   * Told once the save could not be written twice running, and why, and once it is again. A single miss that the next
   * try makes good is nobody's business: a virus scanner may hold the file for a moment.
   */
  onSaved: ((saved: boolean, why: string | null) => void) | null = null
  /** The mark of the save that was read. Undefined when an app from before it was kept there wrote it; null when it stands for nothing. */
  mark: unknown = null
  /** Set as it is loaded, when the save was no good or was not there. Null for a good one, and on a real first run. */
  trouble: SaveTrouble | null = null
  /** The save as it was written and as it was read, for the sync to go by (Engine.takeSave). */
  opened: { raw: unknown; state: MayorlyState } | null = null

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'mayorly.json')
    this.beatFile = join(dir, 'beat.json')
    this.backups = join(dir, 'backups')
  }

  load(newId: () => string): Saved {
    if (!existsSync(this.file)) {
      if (!this.hadOne()) return { lastBeat: null, state: firstRunState(Date.now(), newId), fresh: true }
      console.error('[store] there is no save, though there was one')
      return this.standIn('gone', null, newId)
    }
    try {
      const saved = this.read(this.file, true)
      this.mark = saved.mark
      this.daily()
      // The ones there are, of an app from before they were packed.
      this.packSoon()
      return saved
    } catch (err) {
      // Never overwrite something we could not read. Park it beside the new file.
      let parked: string | null = `mayorly.unreadable-${Date.now()}.json`
      try {
        renameSync(this.file, join(this.dir, parked))
      } catch {
        // Leave it; the next save goes through the temp file and rename anyway.
        parked = null
      }
      console.error(`[store] could not read save, ${parked ? `moved to ${parked}` : 'and it does not move'}:`, err)
      return this.standIn('damaged', parked, newId)
    }
  }

  /** Whether Mayorly has kept something here before: a copy, a heartbeat, a save that was put aside. */
  private hadOne(): boolean {
    return existsSync(this.beatFile) || this.list().length > 0 || readdirSync(this.dir).some((n) => n.startsWith('mayorly.unreadable-'))
  }

  /** The newest copy that can be read in the place of the save, or a list with nothing in it. */
  private standIn(kind: SaveTrouble['kind'], parked: string | null, newId: () => string): Saved {
    for (const name of this.list()) {
      const path = join(this.backups, name)
      try {
        const saved = this.read(path)
        console.warn(`[store] restored from backup ${name}`)
        this.mark = saved.mark ?? null
        this.trouble = { kind, parked, from: { name, at: statSync(path).mtimeMs } }
        return { ...saved, restoredFrom: name }
      } catch {
        // Try the next one.
      }
    }
    this.trouble = { kind, parked, from: null }
    return { lastBeat: null, state: firstRunState(Date.now(), newId) }
  }

  private read(path: string, beats = false): Saved {
    const text = textOf(readHeld(path))
    const raw = JSON.parse(text) as Partial<Saved>
    const state = migrate(raw.state)
    if (!state) throw new Error('unrecognised schema')
    this.opened = { raw: raw.state, state }
    this.size = text.length
    const lastBeat = raw.lastBeat ?? null
    return { lastBeat: beats ? this.lastOf(raw, lastBeat) : lastBeat, state, mark: raw.mark }
  }

  /**
   * The later of the save's own heartbeat and the one beside it: by which was written last, not by the clock, which
   * may have been set back since. After a crash it goes into the save, so today's copy of that has it too.
   */
  private lastOf(raw: Partial<Saved>, own: number | null): number | null {
    let beat: { at?: unknown; after?: unknown }
    try {
      beat = JSON.parse(readFileSync(this.beatFile, 'utf8')) as typeof beat
    } catch {
      return own
    }
    if (typeof beat?.at !== 'number' || beat.after !== own) return own
    try {
      replace(this.file, JSON.stringify({ ...raw, lastBeat: beat.at }))
    } catch (err) {
      console.error('[store] could not put the last heartbeat into the save:', err)
    }
    return beat.at
  }

  save(state: MayorlyState, lastBeat: number | null) {
    if (!this.pending && this.written?.state === state && this.written.mark === this.mark && existsSync(this.file)) {
      // Only a desk found running is paused where the last heartbeat landed (Engine), so only then does it matter.
      if (state.desk.status === 'running') this.beat(lastBeat)
      return
    }
    this.pending = { state, lastBeat, mark: this.mark }
    this.timer ??= setTimeout(() => this.flush(), WAIT_MS)
  }

  /** The heartbeat alone, beside a save that has everything else. */
  private beat(at: number | null) {
    this.lastBeat = at
    if (!this.hasDay(this.today())) {
      // The desk ran through midnight, and the day's copy is of the save as it is now.
      this.whole()
      this.daily()
      return
    }
    try {
      // Every fifteen seconds, and no loss: one that a power cut left empty is not gone by (lastOf).
      replace(this.beatFile, JSON.stringify({ at, after: this.written?.lastBeat }), false)
      this.failed.beat = false
    } catch (err) {
      // The next one is fifteen seconds away. Said once, or a full disk would fill the log.
      if (!this.failed.beat) console.error('[store] could not write the heartbeat:', err)
      this.failed.beat = true
    }
  }

  /** The save with the last heartbeat in it, for a copy, which has none beside it. */
  private whole(): boolean {
    if (this.written && this.written.lastBeat !== this.lastBeat) this.pending ??= { ...this.written, lastBeat: this.lastBeat }
    return this.flush()
  }

  /** Whether what there was to write is written. When not, it is tried again until it is. */
  flush(): boolean {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (!this.pending) return true
    try {
      const text = JSON.stringify(this.pending)
      replace(this.file, text)
      this.size = text.length
    } catch (err) {
      this.timer = setTimeout(() => this.flush(), RETRY_MS)
      this.missed(err)
      return false
    }
    this.written = this.pending
    this.lastBeat = this.pending.lastBeat
    this.pending = null
    this.made()
    this.daily()
    return true
  }

  private missed(err: unknown) {
    const f = this.failed
    const why = whyNot(err)
    // Once for each reason: every ten seconds would fill the log.
    if (!f.times || why !== f.why) console.error('[store] could not save:', err)
    f.times++
    if (f.times === 2 || (f.times > 2 && why !== f.why)) this.onSaved?.(false, why)
    f.why = why
  }

  private made() {
    const { times } = this.failed
    if (!times) return
    this.failed.times = 0
    console.warn(`[store] saved again, after ${times} tries that failed`)
    if (times > 1) this.onSaved?.(true, null)
  }

  /** A copy of the save as it is now, before something replaces the whole state. What it is called; null when there is none, or not of all there is. */
  backup(reason: string): string | null {
    const whole = this.whole()
    if (!existsSync(this.file)) return null
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const name = `mayorly-${reason}-${stamp}.json`
    const made = this.copy(name)
    this.prune(`mayorly-${reason}-`, EVENT_KEEP)
    return whole && made ? name : null
  }

  /** Backups, newest first: by when each was made, since a day's and one before a sync are named apart. */
  list(): string[] {
    try {
      const made = (n: string) => statSync(join(this.backups, n)).mtimeMs
      return readdirSync(this.backups).filter(isCopy)
        .map((n) => ({ n, at: made(n) })).sort((a, b) => b.at - a.at || (a.n < b.n ? 1 : -1)).map((x) => x.n)
    } catch {
      return []
    }
  }

  /** One copy a day: at the first load of the day, or the first save when the app ran through midnight. */
  private daily() {
    const day = this.today()
    if (this.hasDay(day)) return
    this.copy(basename(day))
    this.prune('mayorly-day-', DAILY_KEEP)
  }

  /** Three copies before a sync, and the one of today is packed already. */
  private hasDay(day: string): boolean {
    return existsSync(day) || existsSync(`${day}.gz`)
  }

  /** Where today's copy is, once it is made. */
  private today(): string {
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return join(this.backups, `mayorly-day-${day}.json`)
  }

  private copy(name: string): boolean {
    try {
      mkdirSync(this.backups, { recursive: true })
      // As the save itself: half a copy would stand there as the day's.
      const to = join(this.backups, name)
      copyFileSync(this.file, `${to}.tmp`)
      settle(`${to}.tmp`, 'r+')
      renameSync(`${to}.tmp`, to)
      settleFolder(this.backups)
      this.packSoon()
      return true
    } catch (err) {
      console.error('[store] could not write backup:', err)
      return false
    }
  }

  private packing = false
  /** The older ones packed, in a while, with whatever else is copied until then. Mayorly is not kept from quitting by it. */
  private packSoon() {
    if (this.packing) return
    this.packing = true
    setTimeout(() => void this.pack().finally(() => (this.packing = false)), PACK_MS).unref()
  }
  /** And at once. How many it packed. */
  pack(): Promise<number> {
    return packOld(this.backups, this.list()).catch((err: Error) => {
      console.warn('[store] could not look at the copies:', err.message)
      return 0
    })
  }

  private prune(prefix: string, keep: number) {
    const old = this.list().filter((n) => n.startsWith(prefix)).slice(keep)
    for (const n of old) {
      try {
        unlinkSync(join(this.backups, n))
      } catch {
        // Next time.
      }
    }
  }
}
