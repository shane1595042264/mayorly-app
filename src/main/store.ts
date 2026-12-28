import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { firstRunState, migrate, type MayorlyState } from '../core/index'

// Local-first: one JSON file in the user's app data folder (AppData on Windows,
// Application Support on macOS), written atomically. Beside it, backups/: one copy a
// day (14 kept) and one before anything that replaces the whole state (a sync, an
// import; 6 kept). A save that cannot be read falls back to the newest backup that can.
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

/** Whole or not at all: beside the file first, then in its place. */
function replace(file: string, text: string) {
  writeFileSync(`${file}.tmp`, text)
  renameSync(`${file}.tmp`, file)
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
  /** The save as it was written and as it was read, for the sync to go by (Engine.takeSave). */
  opened: { raw: unknown; state: MayorlyState } | null = null

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    this.file = join(dir, 'mayorly.json')
    this.beatFile = join(dir, 'beat.json')
    this.backups = join(dir, 'backups')
  }

  load(newId: () => string): Saved {
    if (!existsSync(this.file)) return { lastBeat: null, state: firstRunState(Date.now(), newId), fresh: true }
    try {
      const saved = this.read(this.file, true)
      this.mark = saved.mark
      this.daily()
      return saved
    } catch (err) {
      // Never overwrite something we could not read. Park it beside the new file.
      const parked = join(this.dir, `mayorly.unreadable-${Date.now()}.json`)
      try {
        renameSync(this.file, parked)
      } catch {
        // Leave it; the next save goes through the temp file and rename anyway.
      }
      console.error(`[store] could not read save, moved to ${parked}:`, err)
      for (const name of this.list()) {
        try {
          const saved = this.read(join(this.backups, name))
          console.warn(`[store] restored from backup ${name}`)
          this.mark = saved.mark ?? null
          return { ...saved, restoredFrom: name }
        } catch {
          // Try the next one.
        }
      }
      return { lastBeat: null, state: firstRunState(Date.now(), newId) }
    }
  }

  private read(path: string, beats = false): Saved {
    const text = readFileSync(path, 'utf8')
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
    if (!existsSync(this.today())) {
      // The desk ran through midnight, and the day's copy is of the save as it is now.
      this.whole()
      this.daily()
      return
    }
    try {
      replace(this.beatFile, JSON.stringify({ at, after: this.written?.lastBeat }))
      this.failed.beat = false
    } catch (err) {
      // The next one is fifteen seconds away. Said once, or a full disk would fill the log.
      if (!this.failed.beat) console.error('[store] could not write the heartbeat:', err)
      this.failed.beat = true
    }
  }

  /** The save with the last heartbeat in it, for a copy, which has none beside it. */
  private whole() {
    if (this.written && this.written.lastBeat !== this.lastBeat) this.pending ??= { ...this.written, lastBeat: this.lastBeat }
    this.flush()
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

  /** A copy of the save as it is now, before something replaces the whole state. */
  backup(reason: string) {
    this.whole()
    if (!existsSync(this.file)) return
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    this.copy(`mayorly-${reason}-${stamp}.json`)
    this.prune(`mayorly-${reason}-`, EVENT_KEEP)
  }

  /** Backups, newest first: by when each was made, since a day's and one before a sync are named apart. */
  list(): string[] {
    try {
      const made = (n: string) => statSync(join(this.backups, n)).mtimeMs
      return readdirSync(this.backups).filter((n) => n.startsWith('mayorly-') && n.endsWith('.json'))
        .map((n) => ({ n, at: made(n) })).sort((a, b) => b.at - a.at || (a.n < b.n ? 1 : -1)).map((x) => x.n)
    } catch {
      return []
    }
  }

  /** One copy a day: at the first load of the day, or the first save when the app ran through midnight. */
  private daily() {
    const day = this.today()
    if (existsSync(day)) return
    this.copy(basename(day))
    this.prune('mayorly-day-', DAILY_KEEP)
  }

  /** Where today's copy is, once it is made. */
  private today(): string {
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return join(this.backups, `mayorly-day-${day}.json`)
  }

  private copy(name: string) {
    try {
      mkdirSync(this.backups, { recursive: true })
      copyFileSync(this.file, join(this.backups, name))
    } catch (err) {
      console.error('[store] could not write backup:', err)
    }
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
