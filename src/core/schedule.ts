import { byLevel } from './levels'
import type { Epoch, Id, Interval, Level, Ms, PlanMode } from './model'

// The planner: entries with real or assumed lengths become blocks, placed into work hours
// around everything fixed (the user's events, the clerk's pins, outside calendars). Pure and
// deterministic: the same input gives byte-identical output, and nothing here reads a clock.
//
// The rule is earliest deadline first; of two due alike the one that matters more (its level), and
// then the flow's own order, which is the list the user already keeps. The only tier above a
// deadline is `rush` (up next). In rotate mode the order after rush is a round: one task from each
// group (ledger) in turn, so no two in a row come from the same ledger while other groups remain
// (rush is exempt). Dues, and then levels, order each group's own tasks; rotation may delay a due
// across groups. Placements stick from one run to the next unless something fixed landed on them, so
// the calendar does not churn; stickiness yields once to a deadline it would make late. What cannot
// fit is reported as overflow, never thrown and never silently dropped. No weights, no scoring: a
// plan the user can predict beats one that is slightly cleverer.

const MIN = 60_000

/** A block starting this soon is what the calendar has you on now (the scheduled key, the schedule's nudge). */
export const SOON_MS = 5 * MIN

export interface PlanTask {
  id: Id
  /** Minutes still to place, after desk time and pins were credited by the caller. */
  needMin: number
  due: Epoch | null
  notBefore: Epoch | null
  /**
   * The end of the day it is for, where it has no deadline by then: put off to a day, or picked for today. It is
   * placed as if it were due by then, but it is no deadline: nothing is late for it, and it never makes anything late.
   */
  wish?: Epoch | null
  /** Its real due while it is placed by its wish: `plan` sets it, nobody else. */
  hard?: Epoch | null
  /** Up next: ahead of every deadline. */
  rush: boolean
  /** How much it matters: the tiebreak where the dues are alike, ahead of the flow's order. */
  level?: Level | null
  /** The flow's order; lower first. */
  order: number
  splittable: boolean
  minChunkMin: number | null
  maxChunkMin: number | null
  /** The ledger, for rotate mode; null is the tray. */
  group: string | null
}

export interface Placement extends Interval {
  taskId: Id
  /** Ends after the task's due. */
  late: boolean
  /** Ends after the day the task is for (its `wish`): no lateness, only so that it stays where it is until there is room that day. */
  past?: boolean
  /**
   * Placed at now only because the desk is on its task and nothing else was planned there: the plan
   * shows what the desk is doing, which is no schedule anyone made. It stays while the desk is on
   * the task, and goes once the desk has left it.
   */
  pulled?: boolean
}

export interface PlanOverflow {
  taskId: Id
  /** past-due: placed, but finishing `minutes` after the due. no-room: `minutes` found no window inside the horizon. */
  kind: 'past-due' | 'no-room'
  minutes: number
}

export interface PlanInput {
  now: Epoch
  horizonEnd: Epoch
  /** Work hours, absolute. Any order; overlaps are merged. */
  windows: Interval[]
  /** The user's events, the clerk's pins, outside busy time: untouchable. */
  busy: Interval[]
  tasks: PlanTask[]
  /** The last run's placements, for stickiness. */
  previous: Placement[]
  /** Smallest chunk when a task does not say, minutes. */
  minChunkMin: number
  /** Starts and lengths snap to this, minutes. */
  gridMin: number
  /** Padding after every placed chunk, minutes. */
  breakMin: number
  /** Keep placing past a due (flagged late) instead of reporting no-room. */
  spill: boolean
  /** done: by due then the flow. rotate: round-robin across groups after rush. */
  mode?: PlanMode
  /**
   * The task the desk is on and the minutes it really has left, not rounded: what it has after its
   * session in progress is counted from these, so its later sessions stay put as the clock runs
   * and move only when the desk gets ahead of them.
   */
  working?: { id: Id; left: number } | null
  /**
   * Minutes of a task last time's plan held beyond its pieces in `previous`: what it had no room
   * for, and blocks released since. The session in progress counts them with its task's later
   * pieces, as minutes still owed rather than time fallen behind, so they are placed again at once.
   */
  owed?: Record<Id, number>
  /**
   * false: never place the desk's task at now for the desk's sake. The plan as it would be without
   * the session the desk is in, for what the plan has at now when that session is off the plan.
   */
  pull?: boolean
  /**
   * The tasks the desk moves among by itself in this sitting (a superset's slots it has worked): the
   * session at now of one the desk has moved on from is the desk's, not the plan's, and gives way to
   * the desk's task as a session placed at now for the desk does.
   */
  sitting?: Id[]
}

export interface PlanResult {
  /** Sorted by start, then task id. */
  placements: Placement[]
  overflow: PlanOverflow[]
}

// ---------------------------------------------------------------- interval algebra
// Half-open [start, end) in epoch ms.

/** Valid, sorted by start, overlapping and touching ones merged. */
export function normalize(xs: Interval[]): Interval[] {
  const sorted = xs.filter((x) => Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start).sort((a, b) => a.start - b.start || a.end - b.end)
  const out: Interval[] = []
  for (const x of sorted) {
    const last = out[out.length - 1]
    if (last && x.start <= last.end) last.end = Math.max(last.end, x.end)
    else out.push({ start: x.start, end: x.end })
  }
  return out
}

/** What is left of `free` once `busy` is taken out. Both normalized. */
export function subtract(free: Interval[], busy: Interval[]): Interval[] {
  const out: Interval[] = []
  let j = 0
  for (const f of free) {
    let cursor = f.start
    while (j < busy.length && busy[j].end <= cursor) j++
    let k = j
    while (k < busy.length && busy[k].start < f.end) {
      const b = busy[k]
      if (b.start > cursor) out.push({ start: cursor, end: Math.min(b.start, f.end) })
      cursor = Math.max(cursor, b.end)
      if (cursor >= f.end) break
      k++
    }
    if (cursor < f.end) out.push({ start: cursor, end: f.end })
  }
  return out.filter((x) => x.end > x.start)
}

/** The parts of `xs` inside [start, end). */
export function clip(xs: Interval[], start: Epoch, end: Epoch): Interval[] {
  const out: Interval[] = []
  for (const x of xs) {
    const s = Math.max(x.start, start)
    const e = Math.min(x.end, end)
    if (e > s) out.push({ start: s, end: e })
  }
  return out
}

/** True when one of `free` holds all of `x`. `free` normalized. */
export function containedIn(free: Interval[], x: Interval): boolean {
  let lo = 0
  let hi = free.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const f = free[mid]
    if (f.end <= x.start) lo = mid + 1
    else if (f.start > x.start) hi = mid - 1
    else return x.end <= f.end
  }
  return false
}

const roundUp = (t: number, stepMs: number) => Math.ceil(t / stepMs) * stepMs

/**
 * Whether `n` minutes can be cut into pieces each `least` to `most` minutes long: k pieces hold
 * n when k * least <= n <= k * most, and the fewest pieces short enough to hold it are the ones
 * most likely to be long enough. Nothing left over always can.
 */
function cuts(n: number, least: number, most: number): boolean {
  if (n <= 0) return true
  if (n < least) return false
  return Math.max(1, Math.ceil(n / most)) * least <= n
}

// ---------------------------------------------------------------- the plan

export function plan(input: PlanInput): PlanResult {
  const wishes = new Map(input.tasks.flatMap((t) => (t.wish && (t.due === null || t.wish < t.due) ? [[t.id, t] as const] : [])))
  if (!wishes.size) return asDue(input)
  const tasks = input.tasks.map((t) => (wishes.has(t.id) ? { ...t, due: t.wish!, hard: t.due } : t))
  // What ends after its day only is late to nobody: said as `past`, and measured against the real due alone.
  const plain = (r: PlanResult): PlanResult => {
    const placements = r.placements.map((p): Placement => {
      const t = wishes.get(p.taskId)
      if (!t) return p
      const { past: _, ...rest } = p
      return { ...rest, late: t.due !== null && p.end > t.due, ...(p.end > t.wish! ? { past: true } : {}) }
    })
    const overflow = r.overflow.flatMap((o) => {
      const t = wishes.get(o.taskId)
      if (!t || o.kind === 'no-room') return [o]
      const end = placements.reduce((e, p) => (p.taskId === t.id ? Math.max(e, p.end) : e), -Infinity)
      return t.due !== null && end > t.due ? [{ ...o, minutes: Math.ceil((end - t.due) / MIN) }] : []
    })
    return { placements, overflow }
  }
  const wished = (from: Placement[], owed: PlanInput['owed'], keep: boolean) => plain(asDue({
    ...input, tasks, owed, previous: from.map((p) => (wishes.has(p.taskId) ? { ...p, late: p.late || (keep && !!p.past) } : p)),
  }))
  const past = (r: PlanResult) => r.placements.reduce((n, p) => (p.past ? n + (p.end - p.start) : n), 0)
  const over = (r: PlanResult, kind: PlanOverflow['kind']) => r.overflow.reduce((n, o) => (o.kind === kind ? n + o.minutes : n), 0)
  let best = wished(input.previous, input.owed, true)
  // A day somebody would like never costs a deadline: where it does, the plan is the one with no such wishes.
  if (over(best, 'past-due') > 0) {
    const without = plain(asDue(input))
    if (over(without, 'past-due') < over(best, 'past-due')) best = without
  }
  // Its day was too full and may not be any more: it is tried there again, from where all stands, for as long as that
  // helps. With no room it is left where it is, so a plan made again at the same moment is the same plan.
  for (let i = 0; i < 6 && past(best) > 0; i++) {
    const owed: Record<Id, number> = {}
    for (const o of best.overflow) if (o.kind === 'no-room') owed[o.taskId] = (owed[o.taskId] ?? 0) + o.minutes
    const again = wished(best.placements, owed, false)
    if (past(again) >= past(best) || over(again, 'no-room') > over(best, 'no-room') || over(again, 'past-due') > over(best, 'past-due')) break
    best = again
  }
  return best
}

function asDue(input: PlanInput): PlanResult {
  // The plan shows the session the desk is in. When nothing kept from last time holds now and the
  // plan has the desk's task elsewhere, it is planned again with the desk's task placed at now first
  // (`pulled`), as long as a session of it may be, and the rest after it.
  const r = planned(input, false)
  if (input.pull === false || !wantsPull(input, r)) return r
  return planned(input, true)
}

/** Whether the plan lacks the desk's task at now with nothing kept from last time holding now. */
function wantsPull(input: PlanInput, r: PlanResult): boolean {
  const w = input.working
  const { now } = input
  if (!w || !input.tasks.some((t) => t.id === w.id && t.needMin > 0)) return false
  const sitting = new Set(input.sitting ?? [])
  const keptAtNow = (id: Id) => !sitting.has(id) && input.previous.some((q) => q.taskId === id && !q.pulled && q.start <= now && now < q.end)
  return !r.placements.some((p) => p.start <= now && now < p.end && (p.taskId === w.id || keptAtNow(p.taskId)))
}

function planned(input: PlanInput, pull: boolean): PlanResult {
  // Placed afresh, each task takes the cut that places more of it (`choose`). A replan keeps that
  // choice for every task, so last time's pieces are judged by the cut that made them, whatever
  // pieces of other tasks were kept around them.
  // Last time's pieces came from a plan made with the desk's session pulled to now while that
  // session is still the desk's: the fresh pass is made the same way, so they are judged alike.
  const pulled = pull || input.previous.some((p) => p.pulled && p.taskId === input.working?.id)
  const fresh = run(input, [], null, true, pulled)
  if (input.previous.length === 0) return fresh.result
  const afresh: Afresh = { old: fresh.old }
  const firstRun = run(input, input.previous, afresh, true, pull)
  const first = firstRun.result
  // Stickiness yields once to a deadline: when a task is placed to finish late, kept placements of
  // tasks ranked below it that sit before its due are released and the plan runs again. A task
  // kept where it was, late, released them when it was placed there.
  const pastDue = first.overflow.filter((o) => o.kind === 'past-due')
  if (!pastDue.some((o) => firstRun.placedLate.has(o.taskId)) && (firstRun.grew === null || pastDue.length === 0)) return first
  const ranked = order(input.tasks, input.mode)
  const rankOf = new Map(ranked.map((t, i) => [t.id, i]))
  const byId = new Map(input.tasks.map((t) => [t.id, t]))
  // Whether `id` ranks below the late task `t` and is not due sooner (rotate mode may rank one lower).
  const yields = (id: Id, t: PlanTask, r: number) => {
    const pr = rankOf.get(id)
    const pt = byId.get(id)
    return pr !== undefined && pr > r && !!pt && !(pt.due !== null && t.due !== null && pt.due <= t.due)
  }
  const released = new Set<string>()
  let ungrow = false
  for (const o of pastDue) {
    const t = byId.get(o.taskId)
    const r = rankOf.get(o.taskId)
    if (!t || t.due === null || r === undefined) continue
    // A session at now that moved on into room a task past its due could have had keeps its end,
    // the task placed there now or kept there, so a plan made again at the same moment agrees.
    if (firstRun.grew !== null && yields(firstRun.grew, t, r)) ungrow = true
    if (!firstRun.placedLate.has(o.taskId)) continue
    for (const p of input.previous) {
      if (!yields(p.taskId, t, r)) continue
      // Never the session in progress, nor the desk's starting at this very moment.
      const under = p.start < input.now || (p.start === input.now && p.taskId === input.working?.id)
      if (p.start < t.due && !(under && input.now < p.end)) released.add(key(p))
    }
  }
  if (released.size === 0 && !ungrow) return first
  return run(input, input.previous.filter((p) => !released.has(key(p))), afresh, !ungrow, pull).result
}

const key = (p: Placement) => `${p.taskId}|${p.start}|${p.end}`

/** rush, then earliest due, then the level, then the flow's order, then id: a total order. */
function byDue(a: PlanTask, b: PlanTask): number {
  return Number(b.rush) - Number(a.rush) ||
    (a.due ?? Infinity) - (b.due ?? Infinity) ||
    byLevel(a, b) ||
    a.order - b.order ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** The order tasks are placed in. done: byDue. rotate: rush first, then rounds across the groups. */
export function order(tasks: PlanTask[], mode: PlanMode = 'done'): PlanTask[] {
  const sorted = [...tasks].sort(byDue)
  if (mode !== 'rotate') return sorted
  // Its day comes before the rounds, as up next does.
  const rush = sorted.filter((t) => t.rush || t.hard !== undefined)
  const rest = sorted.filter((t) => !t.rush && t.hard === undefined)
  // Groups in the order their first task comes in; each group's tasks keep the due order.
  const groups = new Map<string | null, PlanTask[]>()
  for (const t of rest) groups.set(t.group, [...(groups.get(t.group) ?? []), t])
  const queues = [...groups.values()]
  const out = [...rush]
  for (let round = 0; queues.some((q) => q.length > round); round++) for (const q of queues) if (q[round]) out.push(q[round])
  return out
}

/** What the plan made afresh at the same moment says of each task, for a replan to go by. */
interface Afresh {
  /** The tasks it cut as before the rule. */
  old: ReadonlySet<Id>
}

/**
 * One pass of the placing. With `afresh` null it is the plan made afresh, which chooses each task's
 * cut and returns the tasks it cut as before the rule. `placedLate` is the tasks this pass placed to
 * end past their due, as against kept there. With `grow` false the session at now nobody is on
 * keeps its end instead of moving on; `grew` is the task whose session moved on. With `pulling` the
 * desk's task is placed at now first when nothing kept holds now.
 */
function run(input: PlanInput, previous: Placement[], afresh: Afresh | null, grow: boolean, pulling: boolean): { result: PlanResult; old: Set<Id>; placedLate: Set<Id>; grew: Id | null } {
  const { now, horizonEnd } = input
  const step = Math.max(1, Math.round(input.gridMin))
  const grid = step * MIN
  const breakMs = Math.max(0, input.breakMin) * MIN
  const windows = clip(normalize(input.windows), now, horizonEnd)
  const busy = normalize(input.busy)
  let free = subtract(windows, busy)
  const open0 = free
  // The room the desk's session at now has: from now to the first busy time, whatever the windows
  // say, since the desk is working now; none while busy time holds now.
  const roomEnd = busy.some((b) => b.start <= now && now < b.end) ? now : busy.reduce((e, b) => (b.start > now ? Math.min(e, b.start) : e), horizonEnd)
  // The tasks of the sitting whose session at now gives way to the desk's, while the desk is placed at now.
  const sitting = new Set(pulling ? input.sitting ?? [] : [])
  const tasks = order(input.tasks, input.mode)
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const desk = input.working ?? null
  const remaining = new Map(tasks.map((t) => [t.id, Math.max(0, roundUp(t.needMin, step))]))
  const placements: Placement[] = []
  // The time a piece holds: itself and a break on either side, so a piece placed next to it later,
  // before it or after it, keeps the break too, and a replan keeps both where they are.
  const held = (p: Interval): Interval => ({ start: p.start - breakMs, end: p.end + breakMs })
  const take = (p: Placement) => {
    placements.push(p)
    free = subtract(free, [held(p)])
  }
  const onGrid = (n: number) => Math.floor(n / step) * step
  // Every piece of a task is on the grid, from its shortest to its longest; a task that may not be split is one piece, however long.
  const shortest = (t: PlanTask) => roundUp(Math.max(t.minChunkMin ?? input.minChunkMin, step), step)
  const longest = (t: PlanTask) => (t.splittable ? onGrid(t.maxChunkMin ?? Infinity) : Infinity)
  // What a piece may leave of its task. The rule: what can still be cut into pieces from the
  // shortest to the longest. The cut from before the rule, `old`: nothing, or at least one
  // shortest piece. Where every remainder of at least the shortest can be cut, as at the default
  // 30 to 120, the two are the same.
  const leaves = (t: PlanTask, old: boolean) => {
    const least = shortest(t)
    const most = longest(t)
    return old ? (n: number) => n <= 0 || n >= least : (n: number) => cuts(n, least, most)
  }
  const cutOf = (t: PlanTask) => leaves(t, afresh?.old.has(t.id) ?? false)

  // Cutting `need` minutes of a task into `gaps`, without taking any of it yet: the pieces, what
  // found no room, and whether the due stopped it. `after` is where the task's latest piece kept
  // from last time ends.
  const cut = (t: PlanTask, need: number, fits: (n: number) => boolean, gaps: Interval[], after: number) => {
    let rem = need
    const pieces: Placement[] = []
    const from = Math.max(now, t.notBefore ?? 0)
    const working = t.id === input.working?.id
    // What pieces of the task kept ahead hold already: the desk's session at now leaves it to them.
    const ahead = Math.max(0, t.needMin - need)
    const least = shortest(t)
    const most = longest(t)
    let last = after
    // The longest piece from `lo` to `cap` minutes that leaves what may be left, 0 when there is none.
    const piece = (cap: number, lo: number) => {
      for (let c = onGrid(Math.min(cap, rem)); c >= lo; c -= step) if (fits(rem - c)) return c
      return 0
    }
    let stoppedAtDue = false
    for (let i = 0; i < gaps.length && rem > 0; i++) {
      // A need smaller than the smallest chunk is placed whole: the minimum is a floor on splitting, not on the task.
      const lo = Math.min(least, rem)
      // A piece shorter than the shortest is the task's last, after every other piece it has, so
      // the next plan meets it last and keeps it.
      const begin = rem < least ? Math.max(from, last) : from
      const gap = gaps[i]
      if (gap.end <= begin) continue
      // The desk's task, with nothing else planned now, starts where the desk is: its piece is the
      // session in progress, counted from the grid step it is in, as a kept one is. Every other piece
      // starts on the grid.
      const open = Math.max(gap.start, begin)
      const s = working && open === now ? now : roundUp(open, grid)
      const base = Math.floor(s / grid) * grid
      let len = Math.floor((gap.end - base) / grid) * step
      if (len < lo) continue
      const stop = t.hard === undefined ? t.due : t.hard
      if (stop !== null && !input.spill) {
        // No spilling: nothing is placed past the due, and what would cross it is cut at it.
        if (s >= stop) {
          stoppedAtDue = true
          break
        }
        len = Math.min(len, Math.floor((stop - base) / grid) * step)
        if (len < lo) {
          stoppedAtDue = true
          break
        }
      }
      // It ends where the desk finishes the task, as the session in progress does a minute on; a task
      // that may not be split takes the gap only when all of it fits there.
      if (s === now && working) {
        const d = deskAt(t, rem, base + len * MIN, fits, ahead)
        if (d && (t.splittable || d.whole)) {
          pieces.push({ taskId: t.id, start: now, end: d.end, late: t.due !== null && d.end > t.due })
          gaps = subtract(gaps, [held({ start: now, end: d.end })])
          last = Math.max(last, d.end)
          rem = d.after
          i = -1
          continue
        }
        if (!t.splittable) continue
      }
      let chunk = rem
      if (!t.splittable) {
        if (chunk > len) continue
      } else {
        // Each piece is the longest the gap allows that leaves what may be left, so sessions stay
        // as long as allowed and nothing is left over at the end. A gap too small for such a piece
        // is skipped, since a later one may hold it. Only when no piece of any length leaves such
        // a remainder (20 minutes in pieces of exactly 15) is the longest piece the gap allows cut
        // anyway, so the task is never stranded for it, and its last piece is what remains,
        // shorter than the shortest.
        chunk = piece(Math.min(len, most), lo)
        if (chunk === 0) {
          if (fits(rem)) continue
          chunk = onGrid(Math.min(rem, len, most))
          if (chunk < lo) continue
        }
      }
      const end = base + chunk * MIN
      pieces.push({ taskId: t.id, start: s, end, late: t.due !== null && end > t.due })
      gaps = subtract(gaps, [held({ start: s, end })])
      last = Math.max(last, end)
      rem -= chunk
      i = -1
    }
    return { pieces, rem, stoppedAtDue }
  }
  // A remainder that can be cut is only worth keeping for gaps that hold its pieces. When the
  // free time cannot hold the task cut by the rule (the cut needs gaps longer than there are, or
  // the due comes first) and the cut from before places more minutes, the task is cut as before.
  const choose = (t: PlanTask, need: number, gaps: Interval[], after: number) => {
    const rule = cut(t, need, leaves(t, false), gaps, after)
    if (rule.rem <= 0 || !t.splittable) return { ...rule, old: false }
    const old = cut(t, need, leaves(t, true), gaps, after)
    return old.rem < rule.rem ? { ...old, old: true } : { ...rule, old: false }
  }

  // Where a piece from last time can stay: the session in progress from now to its end, or to
  // anything fixed that has landed on it since; any other where it was, while it is still ahead,
  // inside the horizon and free. Neither before its task may start, nor past its due unless it
  // was already late. A replan at the same moment meets the session in progress starting now, and
  // keeps it on the same terms.
  const stays = (p: Placement, t: PlanTask): Interval | null => {
    // The desk's session placed at now for it keeps its room, up to the first busy time, whatever the
    // windows or its task's start say: it is what the desk is doing.
    if (p.pulled && t.id === desk?.id && p.start <= now && now < p.end) return roomEnd > now ? { start: now, end: Math.min(p.end, roomEnd) } : null
    if (p.start < now && now < p.end) {
      if (t.notBefore !== null && now < t.notBefore) return null
      const open = free.find((f) => f.start <= now && now < f.end)
      return open ? { start: now, end: Math.min(p.end, open.end) } : null
    }
    if (p.start < now || p.end > horizonEnd || !containedIn(free, p)) return null
    if (t.notBefore !== null && p.start < t.notBefore) return null
    if (t.due !== null && p.end > t.due && !p.late) return null
    return { start: p.start, end: p.end }
  }

  // A piece holds its whole minutes rounded up to the grid, as the need is rounded up.
  const holds = (from: number, to: number) => roundUp(Math.ceil((to - from) / MIN), step)
  // The desk's session from now to as late as `until`, which is on the grid: it ends where the desk
  // finishes its task, on the grid, never later than `until` nor longer than a session of the task may
  // be, and what the task has after it is the whole minutes it really has left past that end, cut as
  // its pieces are. Counted as the session in progress is a minute on, so it holds still as the desk
  // works it. `whole`: it holds all the task has left. Null when it would end by now. `ahead`: what
  // pieces of the task kept ahead already hold of its minutes left, which the session leaves to them.
  const deskAt = (t: PlanTask, rem: number, until: number, fits: (n: number) => boolean, ahead = 0) => {
    if (!desk || until <= now) return null
    const most = longest(t)
    const left = (Number.isFinite(desk.left) && desk.left > 0 ? desk.left : rem + ahead) - ahead
    if (left <= 0) return null
    const cap = holds(now, until) > most ? Math.floor((now + most * MIN) / grid) * grid : until
    const finish = roundUp(now + left * MIN, grid)
    const end = Math.min(cap, finish)
    if (end <= now) return null
    const used = Math.min(holds(now, end), rem)
    // What it has after the session: what the desk really has left past it, on the grid, as the
    // session in progress counts it. Beside pieces of the task kept ahead, sized before the session
    // was, a remainder too short to be a piece is the minutes of the grid step the session started in
    // that it does not cover: the pieces ahead hold them, as they would the session in progress's,
    // when what the session leaves of the need cuts as the task's pieces do.
    const rest = Math.max(0, roundUp(Math.round(left * MIN) - (end - now), grid) / MIN)
    const less = Math.max(0, Math.min(rest, rem - used))
    let after = !t.splittable ? 0 : Math.max(ahead > 0 && rest > 0 && !fits(rest) && (less === 0 || fits(less)) ? less : rest, rem - most)
    if (after > 0 && !fits(after)) {
      let n = after + step
      while (n < rem - used && !fits(n)) n += step
      if (n <= rem - used && fits(n)) after = n
    }
    return { end, after: Math.min(rem, after), whole: end >= finish }
  }
  // What last time's plan held of a task after one of its pieces: its later pieces, a piece released
  // for a task due sooner or one something fixed has landed on since among them, and what it had no
  // room for or held in blocks released since (`owed`). Those minutes are placed again, never hidden.
  const heldAfter = (p: Placement) =>
    input.previous.reduce((n, q) => (q.taskId === p.taskId && q.start >= p.end ? n + holds(q.start, q.end) : n), 0) + Math.max(0, Number(input.owed?.[p.taskId]) || 0)
  // The pieces from last time that stay where they are as far as anything fixed says, released ones
  // included: none of a task no longer planned, with something fixed on it, past the horizon, before
  // its task may start or newly past its due, nor one placed at now for a desk that has left its task.
  const standing = input.previous.filter((q) => {
    const t = byId.get(q.taskId)
    if (!t || q.start < now || q.end > horizonEnd || !containedIn(open0, q)) return false
    if (q.pulled && q.taskId !== desk?.id) return false
    if (t.notBefore !== null && q.start < t.notBefore) return false
    return !(t.due !== null && q.end > t.due && !q.late)
  })

  // Stickiness: keep last time's chunks where nothing fixed landed on them.
  const kept = [...previous].sort((a, b) => a.start - b.start || (a.taskId < b.taskId ? -1 : 1))
  // Whether a piece from last time after `p` would lose its place, break and all, to `p` grown to end
  // at `end`: another task's, or with `own` any. A piece that grows never pushes another out, nor
  // takes room one released for a task due sooner had: that room is the other task's.
  const pushes = (p: Placement, end: number, own: boolean) =>
    standing.some((q) => q !== p && (own || q.taskId !== p.taskId) && q.start >= p.end && q.start < end + breakMs)
  // Whether a piece of a task with a due may end at `end`: before the due, or already late.
  const dueAllows = (t: PlanTask, p: Placement, end: number) => t.due === null || end <= t.due || p.late
  let grew: Id | null = null
  // The desk's task at now, when nothing kept from last time holds now: from now, in whatever room
  // there is (inside the windows or not, however short), up to the first busy time and the first piece
  // of another task kept from last time, which it never pushes out, and no longer than a session of the
  // task may be. It ends where the desk finishes the task and counts what the task has after it from
  // what it really has left, as the session in progress does a minute on, so it holds still as the desk
  // works; the task's own pieces ahead hold what is left.
  let pulledYet = !pulling
  const pull = () => {
    if (pulledYet) return
    pulledYet = true
    const t = desk ? byId.get(desk.id) : undefined
    const rem = t ? remaining.get(t.id) ?? 0 : 0
    if (!desk || !t || rem <= 0 || placements.some((q) => q.start <= now && now < q.end)) return
    const stop = standing.reduce((e, q) => (q.taskId !== t.id && q.start >= now ? Math.min(e, q.start - breakMs) : e), roomEnd)
    const d = deskAt(t, rem, Math.floor(stop / grid) * grid, cutOf(t))
    if (!d) return
    take({ taskId: t.id, start: now, end: d.end, late: t.due !== null && d.end > t.due, pulled: true })
    remaining.set(t.id, d.after)
  }
  for (const p of kept) {
    if (p.start > now) pull()
    const t = byId.get(p.taskId)
    if (!t) continue
    const rem = remaining.get(t.id) ?? 0
    if (rem <= 0) continue
    const at = stays(p, t)
    if (!at) continue
    const { start } = at
    // Every piece ends on the grid, so the session in progress keeps the end it had, and one cut short
    // by a meeting that starts between two grid steps ends at the step before it.
    const until = Math.floor(at.end / grid) * grid
    if (until <= start) continue
    const least = shortest(t)
    const most = longest(t)
    const fits = cutOf(t)
    // Where a piece holding `n` minutes ends.
    const endOf = (n: number) => Math.floor((start + n * MIN) / grid) * grid
    // The session in progress, cut at now, is a few minutes short of the grid, as the need is
    // rounded up as it falls, so those minutes are never a piece to place. A kept piece is never
    // longer than the task's longest, even one planned before a shorter one was set.
    const hold = (to: number) => Math.min(holds(start, to), rem, most)
    let used = hold(until)
    if (used <= 0) continue
    // As short as a piece ahead may shrink to make what it leaves cut as its task's pieces are.
    const floor = Math.min(least, rem)
    // The session in progress, or one starting now (a plan made again at this moment meets the
    // session in progress there). It stays at now, however short the clock has made it. What its
    // task falls behind while it runs (a late start, a rest, a pause, nobody on it) is planned when
    // it is over, once, rather than a few minutes at a time as the clock runs, so nothing after it
    // moves: its later sessions keep what they held. The desk's keeps its end and counts what its
    // task has after it from what the task really has left, so the two fall together as the desk
    // works it (counted in rounded minutes, each stepped at its own minute and moved the later
    // sessions a step and back). Nobody on it, a task's last session moves on instead, keeping its
    // length, into room nothing kept from last time is in. Minutes something fixed took from a
    // session go at once, to the first room, and a session stands for no more than the longest, so a
    // task with no room for the rest says so.
    if (start === now) {
      const mine = desk !== null && t.id === desk.id
      // Placed here only for the desk, it goes once the desk has left its task; so does the session of
      // a slot the sitting has moved on from, while the desk's is placed at now.
      if ((p.pulled || sitting.has(t.id)) && !mine) continue
      const whole = Math.floor(p.end / grid) * grid
      const took = Math.max(0, holds(start, whole) - holds(start, until))
      const later = heldAfter(p)
      // A task that may not be split, cut by something fixed, goes, and is placed whole where it
      // fits; under the desk it stays, and what it has left is planned once it is over.
      if (!t.splittable && took > 0 && !mine) continue
      let end: number
      let after: number
      if (mine) {
        // The desk's session ends where the desk finishes the task, on the grid, never later than it
        // was planned to end nor longer than the longest. Counted from the minutes the task really has
        // left, that end holds still as the desk works.
        const left = Number.isFinite(desk.left) && desk.left > 0 ? desk.left : rem
        const cap = holds(start, until) > most ? endOf(most) : until
        end = Math.min(cap, roundUp(start + left * MIN, grid))
        used = Math.min(holds(start, end), rem)
        after = t.splittable ? roundUp(Math.min(Math.round(left * MIN) - (end - start), (later + took) * MIN), grid) / MIN : 0
      } else {
        if (later === 0 && took === 0 && grow) {
          for (let n = Math.min(rem, most); n > used; n -= step) {
            const to = endOf(n)
            if (fits(rem - n) && dueAllows(t, p, to) && containedIn(free, { start, end: to }) && !pushes(p, to, true)) {
              used = n
              grew = t.id
              break
            }
          }
        }
        // What it falls behind is the most it can hide, as long as what is placed after it cuts as
        // the task's pieces do; with nothing hidden, it shrinks as a piece ahead does to make that so.
        // A task that may not be split is this one piece: all it has left is planned once it is over.
        let hide = t.splittable ? Math.max(0, Math.min(rem - used - later - took, most - used)) : rem - used
        while (hide > 0 && later === 0 && !fits(rem - used - hide)) hide -= step
        hide = Math.max(0, hide)
        if (hide === 0 && !fits(rem - used)) {
          let shorter = used - step
          while (shorter >= floor && !fits(rem - shorter)) shorter -= step
          if (shorter >= floor) used = shorter
        }
        after = rem - used - hide
        end = endOf(used)
      }
      after = Math.max(0, after, t.splittable ? rem - most : 0)
      // What it places after it cuts as the task's pieces do: it hides less to make that so, the least
      // that does, and none at all when nothing does. What last time's plan held after it is placed as
      // it was, cut or not.
      if (after > 0 && after !== later && !fits(after)) {
        let n = after + step
        while (n < rem - used && !fits(n)) n += step
        if (n <= rem - used && fits(n)) after = n
      }
      take({ taskId: t.id, start, end, late: t.due !== null && end > t.due, ...(p.pulled ? { pulled: true } : {}) })
      remaining.set(t.id, Math.min(rem, after))
      continue
    }
    // A piece still ahead holds what it held. One shorter than a piece of its task may be goes, and
    // the task is placed again below.
    if (used < floor) continue
    // What a piece leaves of the task must be what its cut may leave, as the placing below cuts
    // it. Otherwise the piece grows to hold all the task has left, when that is no longer than the
    // longest, before its due, and there is room no piece of another task kept from last time is in
    // the way of; else it shrinks as little as it must; else it goes too, unless the task cannot be
    // cut that way at all, when it stays as the piece the placing below would cut anyway.
    if (!fits(rem - used)) {
      const to = endOf(rem)
      if (rem <= most && containedIn(free, { start, end: to }) && dueAllows(t, p, to) && !pushes(p, to, false)) used = rem
      else {
        let shorter = used - step
        while (shorter >= floor && !fits(rem - shorter)) shorter -= step
        if (shorter >= floor) used = shorter
        else if (fits(rem)) continue
      }
    }
    // A task that may not be split is one piece: one that cannot hold all of it goes, and the task
    // is placed whole below, where it fits.
    if (!t.splittable && used < rem) continue
    const end = endOf(used)
    take({ taskId: t.id, start, end, late: t.due !== null && end > t.due })
    remaining.set(t.id, rem - used)
  }
  pull()

  const old = new Set<Id>(afresh?.old ?? [])
  const overflow: PlanOverflow[] = []
  const placedLate = new Set<Id>()
  for (const t of tasks) {
    const need = remaining.get(t.id) ?? 0
    if (need > 0) {
      const after = placements.reduce((e, p) => (p.taskId === t.id ? Math.max(e, p.end) : e), -Infinity)
      let best: ReturnType<typeof cut>
      if (afresh) best = cut(t, need, cutOf(t), free, after)
      else {
        const chosen = choose(t, need, free, after)
        if (chosen.old) old.add(t.id)
        best = chosen
      }
      for (const p of best.pieces) take(p)
      // A piece the desk's session at now leaves that runs on from a piece of its task kept ahead is
      // one session with it, as the session in progress's next plan makes it, as long as one may be.
      if (desk !== null && t.id === desk.id && t.splittable) {
        const mine = placements.filter((p) => p.taskId === t.id && p.start > now).sort((a, b) => a.start - b.start)
        for (let k = mine.length - 1; k > 0; k--) {
          const [a, b] = [mine[k - 1], mine[k]]
          if (a.end !== b.start || holds(a.start, b.end) > longest(t) || !best.pieces.includes(b) || best.pieces.includes(a)) continue
          a.end = b.end
          a.late = t.due !== null && a.end > t.due
          placements.splice(placements.indexOf(b), 1)
        }
      }
      remaining.set(t.id, best.rem)
      if (best.rem > 0) {
        overflow.push({ taskId: t.id, kind: 'no-room', minutes: best.rem })
        continue
      }
      if (best.pieces.some((p) => p.late)) placedLate.add(t.id)
    }
    // Every plan says how late a task finishes, kept where it was or placed this time, so a plan
    // made again from its own placements says it too.
    if (t.due === null) continue
    const lastEnd = placements.reduce((e, p) => (p.taskId === t.id ? Math.max(e, p.end) : e), -Infinity)
    if (lastEnd > t.due) overflow.push({ taskId: t.id, kind: 'past-due', minutes: Math.ceil((lastEnd - t.due) / MIN) })
  }

  placements.sort((a, b) => a.start - b.start || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
  return { result: { placements, overflow }, old, placedLate, grew }
}

/** Minutes between two epochs, for callers that credit time. */
export const minutesBetween = (a: Epoch, b: Epoch): number => Math.max(0, Math.round((b - a) / MIN))
export type { Ms }
