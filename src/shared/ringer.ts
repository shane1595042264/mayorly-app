import { onDeskId, ringGoes, ringsOf, ringStands, type Epoch, type MayorlyState, type Ring } from '@core/index'

// What rings on a computer (core/reminders.ts says what and when), for the desktop app and the browser build alike. It looks once a second, and works out what comes
// next only as the account or the day changes. What has rung, what an event was put off to and when it was last looked
// are kept beside the save, on this computer alone: a restart rings nothing twice, and what came due while the computer
// slept or Mayorly was closed is said once somebody is back, as missed.

/** Back after longer than this, and what was missed is not worth a card any more. */
const MISSED_MS = 12 * 60 * 60_000
/** Later than this it was missed, and its line says so. */
const LATE_MS = 2 * 60_000
/** So far ahead is worked out at once. */
const AHEAD_MS = 60 * 60_000
const KEPT = 400

/** One that is up. `late`: it was missed, and is said only now. */
export interface Up extends Ring { late: boolean }

export interface Kept { at: Epoch; rung: string[]; later: Ring[] }

/** What a page is told of it. `keys`: the shortcuts that answer the first one while it is up. */
export interface RingsShow { up: Up[]; fresh: string | null; keys: { main: string; later: string } | null }
/** `start`: onto the desk. `see`: the day's list. */
export type RingAnswer = 'ok' | 'start' | 'done' | 'see' | 'later'
/** What the first button of one does, and so its key. */
export const mainAnswer = (r: Pick<Ring, 'kind'>): RingAnswer => (r.kind === 'event' ? 'ok' : r.kind === 'day' ? 'see' : 'start')
/** So long "later" is: an event is about to begin, anything else can wait a little longer. */
export const laterMin = (r: Pick<Ring, 'kind'>): number => (r.kind === 'event' ? 5 : r.kind === 'day' ? 60 : 10)

/** Leads as they are chosen; `is`, set by voice or an agent, is among them. */
export const leadsWith = (is: number | null | undefined): number[] => [...new Set([0, 5, 10, 15, 30, 60, 120, 1440, ...(typeof is === 'number' ? [is] : [])])].sort((a, b) => a - b)
export const leadWord = (min: number | null, now = 'As it begins'): string => {
  if (min === null) return 'Never'
  if (min === 0) return now
  const [n, of] = min % 1440 === 0 ? [min / 1440, 'day'] : min % 60 === 0 ? [min / 60, 'hour'] : [min, 'minute']
  return `${n === 1 ? (of === 'hour' ? 'An' : 'A') : n} ${of}${n === 1 ? '' : 's'} before`
}

/** How long until it rings again, as it is chosen; `is`, set by voice or an agent, is among them. */
export const againsWith = (is: number | null | undefined): number[] => [...new Set([5, 10, 15, 30, ...(typeof is === 'number' ? [is] : [])])].sort((a, b) => a - b)

export interface RingShell {
  state: () => MayorlyState
  now: () => Epoch
  /** What was kept beside the save, as it was read; null for none. */
  load: () => unknown
  keep: (k: Kept) => void
  log: (line: string) => void
  /** Somebody can see and hear it: the computer is not locked, and no eye break has the screen. */
  free: () => boolean
  /** What is up changed; `fresh` has just come, and is what sounds. */
  show: (up: Up[], fresh: Up | null) => void
  clock: (t: Epoch) => string
}

export class Ringer {
  private kept: Kept
  private up: Up[] = []
  private ahead: Ring[] = []
  private until: Epoch = 0
  private of: unknown[] = []
  private saved = 0

  constructor(private readonly o: RingShell) {
    this.kept = this.read()
  }

  private read(): Kept {
    const now = this.o.now()
    const k = this.o.load() as Partial<Kept> | null
    if (!k || typeof k !== 'object') return { at: now, rung: [], later: [] }
    // A clock that was ahead once must not keep it quiet until then.
    const at = typeof k.at === 'number' && Number.isFinite(k.at) ? Math.min(now, k.at) : now
    return {
      at: Math.max(at, now - MISSED_MS), rung: Array.isArray(k.rung) ? k.rung.filter((x) => typeof x === 'string') : [],
      later: Array.isArray(k.later) ? k.later.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.at) && typeof r.title === 'string') : [],
    }
  }

  save() {
    this.saved = this.o.now()
    this.o.keep({ ...this.kept, rung: this.kept.rung.slice(-KEPT) })
  }

  list(): Up[] {
    return this.up
  }

  /** Once a second. */
  tick() {
    const s = this.o.state()
    const now = this.o.now()
    // One answered somewhere else, cleared or moved goes; so does an event that is well under way.
    const stay = this.up.filter((r) => ringStands(s, r) && now < Math.max(ringGoes(r), r.late ? now + 1 : 0))
    if (stay.length < this.up.length) this.set(stay)
    if (!this.o.free()) return
    // A clock put back rings nothing again: what has rung is known by name.
    if (now < this.kept.at) this.kept.at = now
    const of = [s.entries, s.calendar, s.settings, s.birthdays]
    if (now >= this.until || of.some((x, i) => x !== this.of[i])) {
      this.of = of
      this.until = now + AHEAD_MS
      this.ahead = ringsOf(s, this.kept.at, this.until)
    }
    const due = [...this.ahead, ...this.kept.later].filter((r) => r.at <= now)
    const missed = now - this.kept.at > LATE_MS
    if (!due.length) {
      this.kept.at = now
      if (now - this.saved > 5 * 60_000) this.save()
      return
    }
    this.ahead = this.ahead.filter((r) => r.at > now)
    this.kept.later = this.kept.later.filter((r) => r.at > now)
    this.kept.at = now
    const working = s.desk.status === 'running' && s.desk.heldAt === null ? onDeskId(s) : null
    let fresh: Up | null = null
    for (const r of due) {
      if (this.kept.rung.includes(r.id) || this.up.some((x) => x.id === r.id) || !ringStands(s, r)) continue
      this.kept.rung.push(r.id)
      // Its session begins and it is what is being done.
      if ((r.kind === 'plan' || r.first) && r.of === working) continue
      const late = missed && now - r.at > LATE_MS
      // The morning's word at three in the afternoon is still the day's; one of yesterday's is not.
      if (r.kind === 'day' && now - r.at > 8 * 60 * 60_000) continue
      const come: Up = { ...r, late, says: late ? `Missed: ${this.o.clock(r.when)}` : r.says }
      const others = this.up.filter((x) => x.of !== r.of || r.of === null)
      // An alarm stands before all else, and of two that come at once it is the one to be heard.
      this.up = r.alarm ? [come, ...others] : [...others.filter((x) => x.alarm), come, ...others.filter((x) => !x.alarm)]
      if (r.alarm || !fresh?.alarm) fresh = come
    }
    this.save()
    if (fresh) {
      // Never what it is called: that is the person's own.
      this.o.log(`${due.length} due (${due.map((r) => r.kind).join(', ')})${missed ? ', after a while away' : ''}`)
      this.set(this.up, fresh)
    }
  }

  /** Answered: it goes. */
  answer(id: string) {
    this.set(this.up.filter((r) => r.id !== id))
  }

  /** An event has no place in the account to be put off to: this computer says it again then. */
  later(id: string, min: number) {
    const r = this.up.find((x) => x.id === id)
    if (!r) return
    const at = this.o.now() + min * 60_000
    const { late: _late, ...ring } = r
    this.kept.later.push({ ...ring, id: `${r.id.replace(/~\d+$/, '')}~${at}`, at, says: at >= r.when ? `Now, ${this.o.clock(r.when)}` : `At ${this.o.clock(r.when)}` })
    this.save()
    this.answer(id)
  }

  private set(up: Up[], fresh: Up | null = null) {
    this.up = up
    this.o.show(up, fresh)
  }
}
