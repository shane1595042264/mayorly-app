import { pastText } from './chorewords'
import { coinsBetween, focusBetween, intervalsOf, segmentMs, spentOn } from './logindex'
import { saidLike } from './format'
import type { Entry, Epoch, Id, MayorlyState, Ms, Segment, TokenTx } from './model'
import { openFlow, putOff } from './planner'
import { foldOnce } from './search'
import { waitingOf, waitSaid } from './facts'
import { searchWords, tomatoesOf } from './selectors'
import { dayAt, epochOf } from './when'
import { startOfDayIn, wallClock } from './zone'

// What the desk has to say of a day, a week, a month and a year; how long things take against what was said of them;
// and a look back over the week. All of it is worked out of the log as it is asked for, through its index, and nothing
// is kept. It counts and compares nothing with what was before: there is no better or worse day here.

const MIN = 60_000
const DAY = 86_400_000

// ---- A stretch of time ----

export type RecordSpan = 'day' | 'week' | 'month' | 'year'
export interface Stretch { span: RecordSpan; from: Epoch; to: Epoch }

/** The first moment of the day so many days on, by the clock of the zone: a day is not always 24 hours. */
const dayOn = (t: Epoch, n: number, tz: string): Epoch => startOfDayIn(startOfDayIn(t, tz) + n * DAY + DAY / 2, tz)
const monthOn = (t: Epoch, n: number, tz: string): Epoch => {
  const w = wallClock(t, tz)
  const m = w.y * 12 + w.m - 1 + n
  return epochOf({ day: `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`, min: 0 }, tz)
}

/** The day, the week (from the day the calendar has it begin on here), the month or the year a moment is in. */
export function stretchOf(span: RecordSpan, at: Epoch, tz: string, first = saidLike().firstDay ?? 0): Stretch {
  const { m, weekday } = wallClock(at, tz)
  const from = span === 'day' ? dayOn(at, 0, tz) : span === 'week' ? dayOn(at, -((weekday - first + 7) % 7), tz) : span === 'month' ? monthOn(at, 0, tz) : monthOn(at, 1 - m, tz)
  return { span, from, to: span === 'day' ? dayOn(from, 1, tz) : span === 'week' ? dayOn(from, 7, tz) : monthOn(from, span === 'month' ? 1 : 12, tz) }
}
/** The one before it, or the one after. */
export const stretchBeside = (x: Stretch, by: -1 | 1, tz: string): Stretch => stretchOf(x.span, by < 0 ? x.from - 1 : x.to, tz)

/** What its chart has a bar for: the days of a week or a month, the months of a year, and for a day the week that ends with it. */
export function barsOf(x: Stretch, tz: string): Stretch[] {
  if (x.span === 'day') return [-6, -5, -4, -3, -2, -1, 0].map((n) => stretchOf('day', dayOn(x.from, n, tz), tz))
  const out: Stretch[] = []
  for (let b = stretchOf(x.span === 'year' ? 'month' : 'day', x.from, tz); b.from < x.to; b = stretchBeside(b, 1, tz)) out.push(b)
  return out
}

const said = (t: Epoch, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }).format(Date.parse(dayAt(t, tz)))

/** "Today", "Fri, Dec 26", "This week", "Dec 20 to 26", "December 2026", "2026". */
export function stretchSaid(x: Stretch, now: Epoch, tz: string): string {
  const year = wallClock(x.from, tz).y === wallClock(now, tz).y ? {} : { year: 'numeric' as const }
  if (x.span === 'day') {
    if (now >= x.from && now < x.to) return 'Today'
    return stretchBeside(x, 1, tz).from === dayOn(now, 0, tz) ? 'Yesterday' : said(x.from, tz, { weekday: 'short', month: 'short', day: 'numeric', ...year })
  }
  if (x.span === 'week') {
    if (now >= x.from && now < x.to) return 'This week'
    const last = x.to - 1
    const oneMonth = wallClock(x.from, tz).m === wallClock(last, tz).m
    return `${said(x.from, tz, { month: 'short', day: 'numeric' })} to ${said(last, tz, oneMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}${year.year ? `, ${wallClock(last, tz).y}` : ''}`
  }
  return x.span === 'month' ? said(x.from, tz, { month: 'long', year: 'numeric' }) : String(wallClock(x.from, tz).y)
}

// ---- What there is of it ----

export interface LedgerTime { ledgerId: Id | null; focusMs: Ms; cleared: number; tomatoes: number; earned: number }
export interface TimeRecord {
  focusMs: Ms
  /** Time on the couch, which belongs to no ledger. */
  couchMs: Ms
  /** Paid in it, as the coins are: a harvest counts where the task was cleared. */
  tomatoes: number
  earned: number
  /** On the couch and in the market, less what was undone. */
  spent: number
  /** The last one first. */
  cleared: Entry[]
  /** Those with time, coins or anything cleared in it, the most time first. */
  ledgers: LedgerTime[]
}

/** The ledger a coin was earned in: its task's as it is filed now, or the one its id names, which time with no task is paid under (`ledgerCoin`). */
const earnedIn = (t: TokenTx, of: Map<Id, Id | null>): Id | null =>
  t.entryId ? of.get(t.entryId) ?? null : /:ledger:(.+):\d+$/.exec(t.id)?.[1] ?? null

/** How much of an interval lies in a stretch. */
const within = (x: Segment, from: Epoch, to: Epoch, now: Epoch): Ms => Math.max(0, Math.min(x.end ?? now, to) - Math.max(x.start, from))

/** Couch time that touches a stretch, looked up by couch item. */
const couchBetween = (s: MayorlyState, from: Epoch, to: Epoch): Segment[] =>
  s.leisure.flatMap((x) => intervalsOf(s, { couch: x.id }).filter((g) => g.start < to && (g.end ?? Infinity) > from))

export function recordOf(s: MayorlyState, { from, to }: Pick<Stretch, 'from' | 'to'>, now: Epoch): TimeRecord {
  const by = new Map<Id | null, LedgerTime>()
  const of = (ledgerId: Id | null) => by.get(ledgerId) ?? by.set(ledgerId, { ledgerId, focusMs: 0, cleared: 0, tomatoes: 0, earned: 0 }).get(ledgerId)!
  let focusMs = 0
  for (const x of focusBetween(s, from, to)) {
    const ms = within(x, from, to, now)
    if (!ms) continue
    focusMs += ms
    of(x.ledgerId).focusMs += ms
  }
  const cleared = s.entries.filter((e) => e.doneAt !== null && e.doneAt >= from && e.doneAt < to).sort((a, b) => b.doneAt! - a.doneAt!)
  for (const e of cleared) of(e.ledgerId).cleared++
  let [tomatoes, earned, spent] = [0, 0, 0]
  const coins = coinsBetween(s, from, to)
  const filed = new Map<Id, Id | null>()
  if (coins.some((t) => t.entryId)) for (const e of [...s.trash, ...s.entries]) filed.set(e.id, e.ledgerId)
  for (const t of coins) {
    if (t.reason !== 'tomato' && t.reason !== 'harvest') { spent -= t.amount; continue }
    const l = of(earnedIn(t, filed))
    tomatoes += tomatoesOf(t)
    l.tomatoes += tomatoesOf(t)
    earned += t.amount
    l.earned += t.amount
  }
  return {
    focusMs, couchMs: couchBetween(s, from, to).reduce((n, x) => n + within(x, from, to, now), 0), tomatoes, earned, spent: Math.max(0, spent), cleared,
    ledgers: [...by.values()].sort((a, b) => b.focusMs - a.focusMs || b.cleared - a.cleared),
  }
}

/** Focus a ledger has had this week, and the hours somebody would like it to have. */
export function weekOf(s: MayorlyState, ledgerId: Id, now: Epoch): number {
  const { from, to } = stretchOf('week', now, s.settings.calendar.tz)
  return focusBetween(s, from, to).reduce((n, x) => n + (x.ledgerId === ledgerId ? within(x, from, to, now) : 0), 0)
}

/** One bar: its time by ledger, in the order given to them all, so one colour stands at one height. */
export interface Bar extends Stretch { focusMs: Ms; couchMs: Ms; ledgers: { ledgerId: Id | null; ms: Ms }[] }

/** The bars of a chart, from one walk over what touches them. They follow each other in time. */
export function chartOf(s: MayorlyState, bars: Stretch[], now: Epoch): Bar[] {
  if (!bars.length) return []
  const [from, to] = [bars[0].from, bars.at(-1)!.to]
  const sums = bars.map(() => ({ couch: 0, by: new Map<Id | null, Ms>() }))
  const all = new Map<Id | null, Ms>()
  const share = (x: Segment, put: (i: number, ms: Ms) => void) => {
    // The bar it begins in, and on through those it runs over into.
    let [lo, hi] = [0, bars.length - 1]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (bars[mid].to <= x.start) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < bars.length && bars[i].from < (x.end ?? now); i++) put(i, within(x, bars[i].from, bars[i].to, now))
  }
  for (const x of focusBetween(s, from, to)) share(x, (i, ms) => {
    sums[i].by.set(x.ledgerId, (sums[i].by.get(x.ledgerId) ?? 0) + ms)
    all.set(x.ledgerId, (all.get(x.ledgerId) ?? 0) + ms)
  })
  for (const x of couchBetween(s, from, to)) share(x, (i, ms) => { sums[i].couch += ms })
  const order = [...all].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  return bars.map((b, i) => {
    const ledgers = order.flatMap((ledgerId) => ((ms) => (ms ? [{ ledgerId, ms }] : []))(sums[i].by.get(ledgerId) ?? 0))
    return { ...b, focusMs: ledgers.reduce((n, l) => n + l.ms, 0), couchMs: sums[i].couch, ledgers }
  })
}

// ---- How long things take ----

/** Under this many there is nothing to say. */
export const TOOK_LEAST = 5
/** The last so many: how long things take now, not years ago. */
const TOOK_LAST = 20
/** Less than this on the desk and it was done away from it: its time says nothing. */
const TIMED = MIN

const median = (xs: number[]): number => ((v) => (v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2))([...xs].sort((a, b) => a - b))
const byClearing = (s: MayorlyState) => s.entries.filter((e) => e.doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!)

/** What the tasks of a ledger took against what was said they would: the one in the middle, of `n` that say. */
export interface Took { ledgerId: Id | null; n: number; times: number }

/** By ledger, for the last ones cleared that had an estimate and time on the desk; no ledger with fewer than five. */
export function tookOf(s: MayorlyState): Took[] {
  const by = new Map<Id | null, number[]>()
  for (const e of byClearing(s)) {
    if (!e.estimateMin) continue
    const had = by.get(e.ledgerId) ?? by.set(e.ledgerId, []).get(e.ledgerId)!
    if (had.length >= TOOK_LAST) continue
    const ms = spentOn(s, { focus: e.id }, e.doneAt!)
    if (ms >= TIMED) had.push(ms / (e.estimateMin * MIN))
  }
  const place = new Map(s.ledgers.map((l, i) => [l.id, i]))
  return [...by].flatMap(([ledgerId, xs]) => (xs.length >= TOOK_LEAST ? [{ ledgerId, n: xs.length, times: median(xs) }] : []))
    .sort((a, b) => (place.get(a.ledgerId ?? '') ?? Infinity) - (place.get(b.ledgerId ?? '') ?? Infinity))
}

/** What a plan makes of an estimate, by ledger (`calendar.asTaken`): never under half of what was said, nor over three times that. */
export const usualTimes = (s: MayorlyState): Map<Id | null, number> => new Map(tookOf(s).map((x) => [x.ledgerId, Math.min(3, Math.max(0.5, x.times))]))

/** What that comes to now, under its switch: "Legal is planned at 1.4 times its estimates, Home at half." */
export function usualTimesSaid(s: MayorlyState): string {
  const off = [...usualTimes(s)].flatMap(([id, times]) => ((x) => (x === 1 ? [] : [{ name: s.ledgers.find((l) => l.id === id)?.name ?? 'The tray', x }]))(Math.round(times * 10) / 10))
  if (!off.length) return 'For a ledger with five cleared tasks that had an estimate. What you typed stays, only the plan gives it more room or less.'
  const at = (x: number) => (x === 2 ? 'twice' : x === 0.5 ? 'half' : `${x} times`)
  const [first, ...rest] = off.slice(0, 3)
  return `${first.name} is planned at ${at(first.x)} its estimates${rest.map((l) => `, ${l.name} at ${at(l.x)}`).join('')}${off.length > 3 ? `, and ${off.length - 3} more` : ''}.`
}

/** "Legal takes about 1.4 times what you say." */
export function tookSaid(name: string, { times }: Pick<Took, 'times'>): string {
  const x = Math.round(times * 10) / 10
  if (x === 1) return `${name} takes about as long as you say.`
  if (x > 1) return `${name} takes about ${x === 2 ? 'twice' : `${x < 10 ? x : Math.round(x)} times`} what you say.`
  return `${name} takes about ${x === 0.5 ? 'half' : `${Math.max(5, Math.round(times * 20) * 5)}%`} of what you say.`
}

/** The words of a title that say what kind of thing it is: no numbers, dates or small words. Text without spaces goes by two letters at a time. */
function kindWords(title: string): Set<string> {
  const words = searchWords(foldOnce(title)).filter((w) => w && !/\p{N}/u.test(w))
  return new Set(words.flatMap((w) => (/[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}]/u.test(w) && w.length > 2 ? Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2)) : [w])))
}
/** More than half of the words of the longer one are in both. */
function alike(a: Set<string>, b: Set<string>): boolean {
  let both = 0
  for (const w of a) if (b.has(w)) both++
  return both * 2 > Math.max(a.size, b.size)
}

/**
 * What a new task will likely take: what the last ones like it took on the desk, the one in the middle, in whole five
 * minutes; null with fewer than five of them. Like it is the same ledger, where one is known, and most of the words.
 */
export function usualLength(s: MayorlyState, title: string, ledgerId?: Id | null): { min: number; n: number } | null {
  const words = kindWords(title)
  if (!words.size) return null
  const took: Ms[] = []
  for (const e of byClearing(s)) {
    if (took.length >= TOOK_LAST) break
    if ((ledgerId && e.ledgerId !== ledgerId) || !alike(words, kindWords(e.title))) continue
    const ms = spentOn(s, { focus: e.id }, e.doneAt!)
    if (ms >= TIMED) took.push(ms)
  }
  return took.length < TOOK_LEAST ? null : { min: Math.max(5, Math.round(median(took) / MIN / 5) * 5), n: took.length }
}

// ---- A look back ----

/** Waiting this long with no time on it, a task is one to decide about. */
export const WAITS_MS = 30 * DAY
/** Put off this often, too. */
const OFTEN = 3

/** One that is not getting done: how often it was put off, where that is counted, since when it waits, and when it was last worked on. */
export interface Waiting { entry: Entry; putOffs: number; since: Epoch; workedAt: Epoch | null }

export interface LookBack {
  /** The seven days up to now, today among them, and the seven to come. */
  from: Epoch
  to: Epoch
  focusMs: Ms
  cleared: Entry[]
  /** Due by a moment that is gone, the oldest first. */
  late: Entry[]
  /** Due in the days to come, or put off to one of them, the soonest first. */
  ahead: Entry[]
  waiting: Waiting[]
  /** Out of the flow until something happens, the longest there first, and then what is for some day: once a week is when to ask again. */
  held: Entry[]
}

/** The day a task is for next: when its turn comes, else when it is due. */
export const nextDay = (e: Entry, now: Epoch): Epoch | null => (putOff(e, now) ? e.notBefore! : e.due ?? null)

export function lookBack(s: MayorlyState, now: Epoch): LookBack {
  const tz = s.settings.calendar.tz
  const [from, to] = [dayOn(now, -6, tz), dayOn(now, 8, tz)]
  const { focusMs, cleared } = recordOf(s, { from, to: now + 1 }, now)
  const [late, ahead, waiting]: [Entry[], Entry[], Waiting[]] = [[], [], []]
  for (const e of openFlow(s)) {
    const day = nextDay(e, now)
    if (e.due && e.due < now) late.push(e)
    else if (day && day < to) ahead.push(e)
    // One that comes back is there on its day, and one put off further has its day too.
    else if (!e.repeat) {
      // Counted by the reducer once it does (`putOffs`); until then only the time it waits says anything.
      const putOffs = (e as Entry & { putOffs?: number }).putOffs ?? 0
      const last = intervalsOf(s, { focus: e.id }).at(-1)
      const workedAt = last ? last.start + segmentMs(last, now) : null
      const since = Math.max(e.createdAt, workedAt ?? 0)
      if (putOffs >= OFTEN || (!day && now - since >= WAITS_MS)) waiting.push({ entry: e, putOffs, since: e.createdAt, workedAt })
    }
  }
  return {
    from, to, focusMs, cleared, held: waitingOf(s),
    late: late.sort((a, b) => a.due! - b.due!),
    ahead: ahead.sort((a, b) => nextDay(a, now)! - nextDay(b, now)!),
    waiting: waiting.sort((a, b) => b.putOffs - a.putOffs || (a.workedAt ?? a.since) - (b.workedAt ?? b.since)),
  }
}

/** What one that waits is waiting for, and since when: "waiting for the bank's reply, since Dec 3". */
export const heldSaid = (s: MayorlyState, e: Entry, now: Epoch, tz: string): string => (e.wait ? `${waitSaid(s, e.wait)}, since ${pastText(dayAt(e.wait.at, tz), dayAt(now, tz)).replace('Today', 'today').replace('Yesterday', 'yesterday')}` : '')

/** Why it is there: "put off 4 times", "written Nov 12, no time on it yet", "last worked on Nov 20". */
export function waitsSaid(w: Waiting, now: Epoch, tz: string): string {
  const day = (t: Epoch) => pastText(dayAt(t, tz), dayAt(now, tz)).replace('Today', 'today')
  const since = w.workedAt === null ? `written ${day(w.since)}, no time on it yet` : `last worked on ${day(w.workedAt)}`
  return w.putOffs >= OFTEN ? `put off ${w.putOffs} times, ${since}` : since
}
