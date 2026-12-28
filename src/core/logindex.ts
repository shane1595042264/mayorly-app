import type { Id, MayorlyState, Segment, Sitting, TokenTx } from './model'

// Years of intervals and coins, looked up instead of walked. The log of a busy year is ten thousand intervals, and
// every row that says how long its task took went through all of them. So it is worked out once for each array and
// kept beside it (a WeakMap, so it goes as the array does): where the intervals of each entry, couch item and sitting
// are, what they add up to, and which of them touch a day.
//
// What makes that safe: an interval that has ended, and a coin, never change again, and a list of them only grows at
// its end. The reducer keeps to that inside one array, and makes a new array for anything else. The interval that is
// open, and whatever came after the index was made, are looked at each time ("live"), so an index stays right while
// the reducer writes on, and the array of the next state takes it over (`carry`) instead of having it made again.

/** Live ones are walked at every read, so with this many of them the index is made anew. */
const LIVE_MAX = 64

/** The intervals of one task or sitting. */
interface Uses {
  /** Where in the log, first to last. */
  at: number[]
  /** What they add up to, worked out when first asked for. */
  sum?: Sum
}

/** Time by how long a tomato was in it: the length the intervals say themselves, else the sitting that says it, in the order the log has them. */
interface Sum {
  ms: number
  parts: { first: number; length: number | Id; ms: number }[]
}

interface LogIndex {
  /** The index is of the log up to here. */
  upTo: number
  /** Those before that were open. */
  open: number[]
  /** The rest is made as it is asked for. Focus by entry, couch time by couch item, and entries named by an interval of another kind. */
  tasks?: { focus: Map<Id, Uses>; couch: Map<Id, Uses>; named: Set<Id> }
  /** Everything by sitting. */
  sitting?: Map<Id, number[]>
  /** Focus by when it began, with how far those up to each one reach: in an older app's log they may overlap. */
  days?: { at: number[]; reach: number[] }
  /** The tasks, the one worked on last in front. */
  lately?: { at: number; id: Id; couch: boolean }[]
}

const logs = new WeakMap<Segment[], LogIndex>()

function indexed(log: Segment[]): LogIndex {
  const had = logs.get(log)
  if (had && had.open.length + log.length - had.upTo <= LIVE_MAX) return had
  const x: LogIndex = { upTo: log.length, open: [] }
  for (let at = 0; at < log.length; at++) if (log[at].end === null) x.open.push(at)
  logs.set(log, x)
  return x
}

function put(to: Map<Id, number[]>, id: Id, at: number): void {
  const list = to.get(id)
  if (list) list.push(at)
  else to.set(id, [at])
}

/** Every place the index is of. One that was open as it was made may have ended since, in this array and not in the one before: it stays a live one. */
function each(x: LogIndex, log: Segment[], see: (seg: Segment, at: number) => void): void {
  let next = 0
  for (let at = 0; at < x.upTo; at++) {
    if (at === x.open[next]) next++
    else see(log[at], at)
  }
}

function tasks(x: LogIndex, log: Segment[]): NonNullable<LogIndex['tasks']> {
  if (x.tasks) return x.tasks
  const [focus, couch, named] = [new Map<Id, Uses>(), new Map<Id, Uses>(), new Set<Id>()]
  const add = (to: Map<Id, Uses>, id: Id, at: number) => {
    const uses = to.get(id)
    if (uses) uses.at.push(at)
    else to.set(id, { at: [at] })
  }
  each(x, log, (seg, at) => {
    if (seg.kind === 'focus' && seg.entryId !== null) add(focus, seg.entryId, at)
    else if (seg.entryId !== null) named.add(seg.entryId)
    if (seg.kind === 'leisure' && seg.leisureId) add(couch, seg.leisureId, at)
  })
  return (x.tasks = { focus, couch, named })
}

/** Where the live ones are: those that were open, and whatever came since. */
function live(x: LogIndex, log: Segment[]): number[] {
  const out = [...x.open]
  for (let at = x.upTo; at < log.length; at++) out.push(at)
  return out
}

const inOrder = (at: number[], more: number[]) => (more.length ? [...at, ...more].sort((a, b) => a - b) : at)

/** The array of the next state holds the same intervals, but for the open ones: what is known of the one is known of the other. */
export function carry(from: MayorlyState, to: MayorlyState): void {
  const [log, coins, sat] = [logs.get(from.segments), purses.get(from.tokens), sittings.get(from.sittings)]
  if (log) logs.set(to.segments, log)
  if (coins) purses.set(to.tokens, coins)
  if (sat) sittings.set(to.sittings, sat)
}

export type Task = { focus: Id } | { couch: Id }

const of = (task: Task) => ('focus' in task
  ? { from: 'focus' as const, id: task.focus, is: (x: Segment) => x.kind === 'focus' && x.entryId === task.focus }
  : { from: 'couch' as const, id: task.couch, is: (x: Segment) => x.kind === 'leisure' && x.leisureId === task.couch })

/** The intervals of a task, in the log's order. */
export function intervalsOf(s: MayorlyState, task: Task): Segment[] {
  const { from, id, is } = of(task)
  const x = indexed(s.segments)
  return inOrder(tasks(x, s.segments)[from].get(id)?.at ?? [], live(x, s.segments).filter((at) => is(s.segments[at]))).map((at) => s.segments[at])
}

/** The intervals of a sitting, in the log's order. */
export function intervalsIn(s: MayorlyState, sittingId: Id): Segment[] {
  const x = indexed(s.segments)
  if (!x.sitting) {
    const sitting = (x.sitting = new Map<Id, number[]>())
    each(x, s.segments, (seg, at) => put(sitting, seg.sittingId, at))
  }
  return inOrder(x.sitting.get(sittingId) ?? [], live(x, s.segments).filter((at) => s.segments[at].sittingId === sittingId)).map((at) => s.segments[at])
}

/** Both time and tomatoes come from the same start/end intervals. */
export function segmentMs(seg: Segment, now: number): number {
  return Math.max(0, (seg.end ?? now) - seg.start)
}

const lengthOf = (x: Segment): number | Id => x.tomatoMs ?? x.sittingId

function summed(uses: Uses, log: Segment[]): Sum {
  if (uses.sum) return uses.sum
  const parts = new Map<number | Id, Sum['parts'][number]>()
  let ms = 0
  for (const at of uses.at) {
    const [length, time] = [lengthOf(log[at]), segmentMs(log[at], 0)]
    ms += time
    const part = parts.get(length)
    if (part) part.ms += time
    else parts.set(length, { first: at, length, ms: time })
  }
  return (uses.sum = { ms, parts: [...parts.values()] })
}

const NONE: Sum = { ms: 0, parts: [] }

/** All the time ever spent on a task, with the interval that is open as far as `now`. */
export function spentOn(s: MayorlyState, task: Task, now: number): number {
  const { from, id, is } = of(task)
  const [x, log] = [indexed(s.segments), s.segments]
  const uses = tasks(x, log)[from].get(id)
  let { ms } = uses ? summed(uses, log) : NONE
  for (const at of live(x, log)) if (is(log[at])) ms += segmentMs(log[at], now)
  return ms
}

/** How long a tomato is in each sitting, as it began: that never changes, and new sittings come at the end. */
const sittings = new WeakMap<Sitting[], Map<Id, number>>()

function tomatoIn(list: Sitting[]): Map<Id, number> {
  const had = sittings.get(list)
  if (had?.size === list.length) return had
  const map = new Map(list.map((x) => [x.id, x.tomatoMs]))
  sittings.set(list, map)
  return map
}

/** How long a tomato is in each interval: as long as the focus block it grew in, whatever Settings say now. */
export function lengths(s: MayorlyState): (x: Segment) => number {
  const sat = tomatoIn(s.sittings)
  return (x) => x.tomatoMs ?? sat.get(x.sittingId) ?? s.settings.focusMin * 60_000
}

/** Time in tomatoes, added up by their length in the order the lengths come: the same sum to the last digit, whoever makes it. */
function inTomatoes(parts: { interval: number; ms: number }[]): number {
  const time = new Map<number, number>()
  for (const { interval, ms } of parts) if (interval > 0) time.set(interval, (time.get(interval) ?? 0) + ms)
  return [...time].reduce((n, [interval, ms]) => n + ms / interval, 0)
}

/** Tomatoes in these intervals. */
export function tomatoesIn(s: MayorlyState, list: Segment[], now: number): number {
  const length = lengths(s)
  return inTomatoes(list.map((x) => ({ interval: length(x), ms: segmentMs(x, now) })))
}

/** All the tomatoes ever grown on a task, or spent on a couch item, the one ripening now included. */
export function tomatoesOn(s: MayorlyState, task: Task, now: number): number {
  const { from, id, is } = of(task)
  const [x, log] = [indexed(s.segments), s.segments]
  const uses = tasks(x, log)[from].get(id)
  let { parts } = uses ? summed(uses, log) : NONE
  const open = live(x, log).filter((at) => is(log[at]))
  if (open.length) parts = [...parts, ...open.map((at) => ({ first: at, length: lengthOf(log[at]), ms: segmentMs(log[at], now) }))].sort((a, b) => a.first - b.first)
  if (!parts.length) return 0
  const sat = tomatoIn(s.sittings)
  return inTomatoes(parts.map(({ length, ms }) => ({ interval: typeof length === 'number' ? length : sat.get(length) ?? s.settings.focusMin * 60_000, ms })))
}

/** Whether any interval names this entry, whatever it was. */
export function everOn(s: MayorlyState, entryId: Id): boolean {
  const [x, log] = [indexed(s.segments), s.segments]
  const { focus, named } = tasks(x, log)
  return focus.has(entryId) || named.has(entryId) || live(x, log).some((at) => log[at].entryId === entryId)
}

const taskAt = (x: Segment): { id: Id; couch: boolean } | null => {
  const id = x.kind === 'leisure' ? x.leisureId : x.kind === 'focus' ? x.entryId : null
  return id ? { id, couch: x.kind === 'leisure' } : null
}

/** What was worked on, by the last interval of each, the latest first. */
export function* latest(s: MayorlyState): Generator<{ id: Id; couch: boolean }> {
  const [x, log] = [indexed(s.segments), s.segments]
  if (!x.lately) {
    const { focus, couch } = tasks(x, log)
    const last = (of: Map<Id, Uses>, isCouch: boolean) => [...of].map(([id, uses]) => ({ at: uses.at.at(-1)!, id, couch: isCouch }))
    x.lately = [...last(focus, false), ...last(couch, true)].filter((t) => t.id).sort((a, b) => b.at - a.at)
  }
  const open = live(x, log)
  const seen = new Set<Id>()
  for (let i = 0; open.length || i < x.lately.length;) {
    const at = open.length && (i >= x.lately.length || open.at(-1)! > x.lately[i].at) ? open.pop()! : null
    const task = at === null ? x.lately[i++] : taskAt(log[at])
    if (!task || seen.has(task.id)) continue
    seen.add(task.id)
    yield { id: task.id, couch: task.couch }
  }
}

/** How many of these places, which are by their time, come before `t`. */
function before(places: number[], timeOf: (at: number) => number, t: number): number {
  let [lo, hi] = [0, places.length]
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (timeOf(places[mid]) < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Places in a list by a time each has. A log is in that order as it is, but for what another copy brought. */
function byTime(places: number[], timeOf: (at: number) => number): number[] {
  for (let i = 1; i < places.length; i++) if (timeOf(places[i]) < timeOf(places[i - 1])) return places.sort((a, b) => timeOf(a) - timeOf(b) || a - b)
  return places
}

/** The focus that touches a stretch of time, in the log's order; an open interval is always among it. */
export function focusBetween(s: MayorlyState, from: number, to: number): Segment[] {
  const [x, log] = [indexed(s.segments), s.segments]
  if (!x.days) {
    const places: number[] = []
    each(x, log, (seg, i) => { if (seg.kind === 'focus') places.push(i) })
    const at = byTime(places, (i) => log[i].start)
    let far = -Infinity
    x.days = { at, reach: at.map((i) => (far = Math.max(far, log[i].end!))) }
  }
  const { at, reach } = x.days
  const hits = live(x, log).filter((i) => log[i].kind === 'focus')
  for (let i = before(at, (n) => log[n].start, to) - 1; i >= 0 && reach[i] > from; i--) if (log[at[i]].end! > from) hits.push(at[i])
  return hits.sort((a, b) => a - b).map((i) => log[i])
}

// ---- The coins ----

interface CoinIndex {
  upTo: number
  /** Harvests by the entry, and everything a couch item cost. */
  on?: { harvest: Map<Id, number[]>; couch: Map<Id, number[]> }
  days?: number[]
}

const purses = new WeakMap<TokenTx[], CoinIndex>()

function counted(coins: TokenTx[]): CoinIndex {
  const had = purses.get(coins)
  if (had && coins.length - had.upTo <= LIVE_MAX) return had
  const x: CoinIndex = { upTo: coins.length }
  purses.set(coins, x)
  return x
}

function paid(x: CoinIndex, coins: TokenTx[]): NonNullable<CoinIndex['on']> {
  if (x.on) return x.on
  const [harvest, couch] = [new Map<Id, number[]>(), new Map<Id, number[]>()]
  for (let at = 0; at < x.upTo; at++) {
    const t = coins[at]
    if (t.reason === 'harvest' && t.entryId) put(harvest, t.entryId, at)
    if (t.leisureId) put(couch, t.leisureId, at)
  }
  return (x.on = { harvest, couch })
}

const since = (x: CoinIndex, coins: TokenTx[], is: (t: TokenTx) => boolean) => coins.slice(x.upTo).filter(is)

/** The coins each harvest of an entry paid, in the order they were. */
export function harvestsOf(s: MayorlyState, entryId: Id): TokenTx[] {
  const x = counted(s.tokens)
  return [...(paid(x, s.tokens).harvest.get(entryId) ?? []).map((at) => s.tokens[at]), ...since(x, s.tokens, (t) => t.reason === 'harvest' && t.entryId === entryId)]
}

/** Every coin record that names a couch item, in the order they were. */
export function coinsOf(s: MayorlyState, leisureId: Id): TokenTx[] {
  const x = counted(s.tokens)
  return [...(paid(x, s.tokens).couch.get(leisureId) ?? []).map((at) => s.tokens[at]), ...since(x, s.tokens, (t) => t.leisureId === leisureId)]
}

/** The coin records dated from `from` until just before `to`, in the order they were. */
export function coinsBetween(s: MayorlyState, from: number, to: number): TokenTx[] {
  const [x, coins] = [counted(s.tokens), s.tokens]
  const datedAt = (i: number) => coins[i].at
  x.days ??= byTime(Array.from({ length: x.upTo }, (_, i) => i), datedAt)
  const hits = x.days.slice(before(x.days, datedAt, from), before(x.days, datedAt, to)).sort((a, b) => a - b)
  return [...hits.map((at) => coins[at]), ...since(x, coins, (t) => t.at >= from && t.at < to)]
}
