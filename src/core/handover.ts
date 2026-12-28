import type { Block, Desk, Entry, Id, MayorlyState, Segment, TokenTx, Word } from './model'
import { couchTomatoes, entryTomatoes, focusFromLog, harvestedTomatoes, ledgerKey, ledgerTomatoes, unharvestedTomatoes, wholeTomatoes } from './accounting'
import { peekNext } from './planner'
import { blockEndsAt, restSession } from './reducer'
import { SLEEP_GAP_MS, WORD_CAP } from './rules'
import { timersOf } from './scope'

// One desk, several copies of it. The device that runs it moves its clock on by itself, the others hold it
// and watch, and an AI agent acts for it on the server's copy. Each copy keeps the words the desk was given.
// When two meet, the one with the last word has the desk as it is, and each one's clock counts only for as long
// as that copy had heard the last word: after one it had not, it was timing a desk that was elsewhere. Pure.

/** How a phone's own id begins. A computer's is a bare UUID. */
export const PHONE_ID = 'phone-'

/** Whether a device is a phone: locked through most of every block, and meant to run on. */
export const isPhone = (deviceId: string | undefined): boolean => !!deviceId?.startsWith(PHONE_ID)

/**
 * Since when nobody has been at the computer running this desk, with its timer left going (settings.runWhenClosed),
 * or null. Every copy reads it off the desk, so they agree on what a closed laptop's desk has come to without a word
 * from it: the block in progress ran to its end, a rest may have followed, and the next block waits. A person's claim
 * ends it; one from a build that does not know that comes later than it. An agent's does not: nobody sat down.
 */
export const awaySince = (d: Desk): number | null =>
  d.away !== undefined && (d.device?.asked || d.away >= (d.device?.at ?? 0)) ? d.away : null

/**
 * When the running block stops by itself, or null when only a person ends it. One with no end, from an app before
 * 2026-12-27, never does, unless nobody is there: then it runs for one focus block, and no further than they stayed past that.
 */
export function stopsAt(s: MayorlyState): number | null {
  const end = blockEndsAt(s)
  const d = s.desk
  const away = awaySince(d)
  if (end !== null || away === null || !d.block || d.runStartedAt === null) return end
  return Math.max(away, d.runStartedAt + Math.max(0, (d.block.durationMs ?? timersOf(s).focusMin * 60_000) - d.bankMs))
}

/** The run a held desk was in: its interval, which the hold ended here. */
export function heldRun(s: MayorlyState): Segment | undefined {
  const d = s.desk
  if (d.heldAt === null) return undefined
  const at = d.heldAt
  const mine = s.segments.filter((x) => x.sittingId === d.sittingId)
  // Or the one that was going then: another copy of it may say that it went on.
  return mine.findLast((x) => x.end === Math.max(x.start, at)) ?? mine.findLast((x) => x.start <= at && x.end !== null && x.end > at)
}

/** The desk of a held one as it runs over there. */
function deskThere(s: MayorlyState, run = heldRun(s)): Desk {
  const d = s.desk
  if (d.heldAt === null || d.status !== 'paused' || !d.block) return d
  // From where its run began, which it ran from without a stop, and not from when it was heard of here: that can be hours later.
  const from = run ? Math.min(run.start, d.heldAt) : d.heldAt
  return { ...d, status: 'running', runStartedAt: from, bankMs: Math.max(0, d.bankMs - (d.heldAt - from)), heldAt: null }
}

/**
 * A held desk as the computer running it has it: running, its interval open. A hold is this computer's
 * view of a run that goes on over there; sent on, or acted on, as it stood, it ended that run at the hold.
 */
export function unheld(s: MayorlyState): MayorlyState {
  const run = heldRun(s)
  const desk = deskThere(s, run)
  return desk === s.desk ? s : focusFromLog({ ...s, desk, segments: s.segments.map((x) => (x === run ? { ...x, end: null } : x)) })
}

/** Whether a desk stands still by `now`, its block having ended at `end`: what comes next begins by itself only as the timers of the device running it say. */
function waitsAfter(s: MayorlyState, end: number, now: number): boolean {
  const { autoStartRest, autoStartFocus } = timersOf(s)
  const next = peekNext(s, now)
  if (next?.kind !== 'rest') return !next || !autoStartFocus
  return !autoStartRest || (!autoStartFocus && now >= end + (next.durationMs ?? 0))
}

/**
 * The clock of a desk held here, where it runs: how long its block has gone, and whether it has ended there, though no
 * word of that has come. One with no end goes on, unless nobody is at that computer, and a phone, locked in a
 * pocket, goes on to its next block, unless that waits. Null when none is held.
 */
export function thereNow(s: MayorlyState, now: number): { elapsedMs: number; over: boolean } | null {
  if (s.desk.heldAt === null) return null
  const desk = deskThere(s)
  const stops = stopsAt({ ...s, desk })
  const ended = stops !== null && now >= stops
  return {
    elapsedMs: desk.bankMs + Math.max(0, Math.min(now, stops ?? now) - (desk.runStartedAt ?? now)),
    over: ended && (!isPhone(desk.device?.id) || awaySince(desk) !== null || waitsAfter({ ...s, desk }, stops, now)),
  }
}

// ---- The words the desk was given ----

/** What the desk was told: the task and its block, and whether it runs. Not its clock, nor what its things are called. */
export function toldOf(s: MayorlyState): string {
  const on = (b: Block | null | undefined) => b && [b.kind, b.leisureId ?? b.entryId ?? b.ledgerId, b.slotIndex, b.round]
  return JSON.stringify([s.desk.status, s.desk.sittingId, on(s.desk.block), on(restSession(s)?.block)])
}

/** The words a copy knows, oldest first. An app from before there were words said as much with each claim it made. */
export function wordsOf(s: MayorlyState): Word[] {
  const words = s.words ?? []
  const d = s.desk.device
  if (!d || words.some((w) => w.at === d.at)) return words
  return [...words, { at: d.at, by: d.id, ...(d.asked ? { asked: true as const } : {}), bare: true as const }].sort((a, b) => a.at - b.at)
}

/** Somebody was at that device, and it is a word whoever had heard what. */
export const inPerson = (w: Word | undefined, device: Id): boolean => w?.by === device && !w.asked && (!w.kind || w.kind === 'used')

/** When somebody last did anything at that device, as far as this copy has heard. */
export const lastAt = (s: MayorlyState, device: Id): number | null => wordsOf(s).filter((w) => inPerson(w, device)).at(-1)?.at ?? null

/** Whether this copy has heard what somebody did at that device at `at`. Of a time its words no longer reach back to, it is taken to have. */
export function heardOf(s: MayorlyState, device: Id, at: number): boolean {
  const words = wordsOf(s)
  return words.some((w) => inPerson(w, device) && w.at >= at) || (words.length >= WORD_CAP && words[0].at > at)
}

function give(s: MayorlyState, before: Word[], w: Word) {
  const [first, last] = before.slice(-2)
  // Of a device used again and again: the first time after anybody else, or after something it did by itself, and the last.
  const again = w.kind === 'used' && last?.kind === 'used' && last.by === w.by && inPerson(first, w.by)
  s.words = [...(again ? before.slice(0, -1) : before), w].slice(-WORD_CAP)
}

/**
 * Somebody is at this device, or an agent acts for it: the desk is its from here on, whatever they do. `before`: the
 * words the desk had until this claim. `gone`: since when the computer it ran on was taken to be, on a guess.
 */
export function giveClaim(s: MayorlyState, before: Word[], gone: number | null = null): void {
  const { at, id: by, asked } = s.desk.device!
  give(s, before, { at, by, ...(asked ? { asked } : { kind: 'used', ...(gone === null ? {} : { gone }) }) })
}

/**
 * What an action told the desk, as of `at`: a person's, whose claim came just before it, or one this device
 * did by itself. `order`: said to the desk itself, which is a word even when it stands as it did (Resume on a
 * phone, of a desk it shows running elsewhere).
 */
export function giveWord(was: MayorlyState, s: MayorlyState, ctx: { now: number; device: Id }, at: number, order: boolean): void {
  const d = s.desk.device
  // A desk held here is another's: it is claimed before anything is done to it.
  if (!ctx.device || d?.id !== ctx.device || was.desk.heldAt !== null) return
  const words = wordsOf(s)
  const last = words.at(-1)!
  const claimed = d.at >= ctx.now && last.at === d.at
  if ((claimed && last.asked) || (toldOf(was) === toldOf(s) && !(claimed && order))) return
  if (claimed && last.kind === 'used') s.words = [...words.slice(0, -1), { at: last.at, by: last.by }]
  else give(s, words, { at: Math.max(at, last.at + 1), by: ctx.device, kind: s.desk.status === 'running' ? 'self' : 'away' })
}

/** The desk stopped by itself at `at` on the computer running it, with nobody there (stopsAt): a word of that computer's own, as its going away is. */
export function giveStop(s: MayorlyState, device: Id, at: number): void {
  if (!device || s.desk.device?.id !== device) return
  const words = wordsOf(s)
  give(s, words, { at: Math.max(at, words.at(-1)!.at + 1), by: device, kind: 'away' })
}

// ---- Two copies ----

/** A stretch of a copy's clock: from a word it had not heard to the next one it has. */
export type Span = [from: number, to: number]

/** What of one of two copies' clocks counts. */
export interface Clock {
  /** Counts for nothing: the desk had been told something else. */
  off: Span[]
  /** The same desk ran on another device as well, somebody having used that one: this clock counts where that one's does not. */
  twice: Span[]
  /** Since when this copy has not heard the last word, or null when it has. */
  since: number | null
}

export interface Meeting {
  /** The words that stand, oldest first. */
  words: Word[]
  mine: Clock
  theirs: Clock
  /** The copy that has the last word, or null when both do. */
  last: 'mine' | 'theirs' | null
}

const key = (w: Word) => `${w.at} ${w.by} ${w.kind ?? ''}${w.asked ? 'asked' : ''}`

/**
 * How far a copy knows an interval to have gone. One still open ran as this device's own clock says, or, of a desk
 * elsewhere, when it was last heard of there: at the last word it was given, or as its last tomato ripened or took its coin.
 */
export function knownEnd(s: MayorlyState, x: Segment, self?: Id): number {
  if (x.end !== null) return x.end
  const d = s.desk
  if (d.status !== 'running') return x.start
  // One left going with nobody there goes no further than its block, also before its own clock has caught up with that.
  if (self !== undefined && d.device?.id === self) return awaySince(d) === null ? Infinity : Math.max(x.start, stopsAt(s) ?? Infinity)
  const { kind, leisureId } = d.block ?? {}
  const seen = kind === 'focus' && d.runStartedAt !== null ? [seenTo(s)] : kind === 'leisure' ? s.tokens.flatMap((t) => (t.reason === 'leisure' && t.leisureId === leisureId ? [t.at] : [])) : []
  return Math.max(x.start, wordsOf(s).at(-1)?.at ?? 0, ...seen)
}

/**
 * One of two copies, as the words are gone through: whose clock it has (`device`), since when it has not heard a word,
 * since when what the desk was told is another thing than it has (`told`), or its own rule put another there for nothing (`astray`).
 */
function side(copy: MayorlyState, self?: Id) {
  const s = unheld(copy)
  const words = wordsOf(copy)
  const has = new Set(words.map(key))
  // A full list has let go of its oldest words, which this copy had heard.
  const start = words.length < WORD_CAP ? -Infinity : words[0].at
  // And of a device used again and again, of the times in between. One that did not stand is not here either: it came after somebody else's.
  const between = (w: Word) => {
    const before = words.findLast((x) => x.at < w.at)
    return w.kind === 'used' && inPerson(before, w.by) && words.some((x) => x.by === w.by && !x.asked && x.at > w.at)
  }
  /** Whether it says that the desk ran at some time from `from` until `to`. */
  const ran = (from: number, to = from) => s.segments.some((x) => x.start <= to && knownEnd(s, x, self) > from)
  const x = {
    device: null as Id | null,
    /** It went away itself, by the last word it has. */
    away: false,
    since: null as number | null,
    /** The first of them, and whether it gave the desk to another device than the computer it ran on, which ran on. */
    first: null as Word | null,
    apart: false,
    told: null as number | null,
    astray: null as number | null,
    clock: { off: [], twice: [], since: null } as Clock,
    /** The words that took the desk from it while it ran on, by how far it did. */
    ranOn: new Map<string, number>(),
    ran,
    has: (w: Word) => has.has(key(w)),
    // An app from before there were words may have heard any until its last claim. And a desk that ran on on a
    // computer did so there, whether it has been told yet or not.
    knows: (w: Word) => has.has(key(w)) || w.at < start || between(w) || !!words.find((y) => y.at > w.at)?.bare ||
      (w.kind === 'still' && x.device === w.by && x.told === null && x.astray === null && ran(w.at)),
    /** `from`: when what it counts from then on is no other device's. */
    miss: (w: Word, from = w.at) => {
      // A phone in a pocket counts on whatever happens, and nobody sees it do so.
      if (x.since === null) [x.first, x.apart] = [w, x.device !== null && x.device !== w.by && !isPhone(x.device)]
      x.since ??= from
      if (!w.kind || w.kind === 'self') x.told ??= w.at
    },
    /** It has heard again, at that time. */
    back: (at: number) => {
      if (x.since === null) return
      const off = x.apart ? Math.min(at, x.told ?? at, x.astray ?? at) : x.since
      if (x.since < off) {
        x.clock.twice.push([x.since, off])
        x.ranOn.set(key(x.first!), Math.max(...s.segments.map((g) => (g.start < off ? Math.min(off, knownEnd(s, g, self)) : 0))))
      }
      if (off < at) x.clock.off.push([off, at])
      x.since = x.told = x.astray = null
    },
  }
  return x
}

/**
 * What two copies know of the desk, put together. What a person or an agent told it always stands. What a
 * device did by itself, and the desk going to a device because somebody used it, stand only if that copy had
 * heard what the desk was told before: a line captured on a phone that has not heard of a switch does not undo it.
 * One captured there after the computer it ran on had gone does take it, as it would have had it been known. But
 * a desk nobody told anything runs on where it ran: a line captured on another device never stops it, neither
 * because that one took the computer for gone, having heard nothing of it, nor by going away itself.
 */
export function meet(mine: MayorlyState, theirs: MayorlyState, self?: Id): Meeting {
  const [a, b] = [side(mine, self), side(theirs)]
  /** The same word with the later of its two times (`until`). */
  const further = (w: Word, until = 0): Word => (until > (w.until ?? w.at) ? { ...w, until } : w)
  const all = [...[...wordsOf(mine), ...wordsOf(theirs)].reduce((list, w) => list.set(key(w), further(w, list.get(key(w))?.until)), new Map<string, Word>()).values()]
    .sort((x, y) => x.at - y.at || (key(x) < key(y) ? -1 : 1))
  let last: Meeting['last'] = null
  // How far a computer is known to have run on that the desk was taken from: one that goes away then took no time from it.
  let past = 0
  const words = all.flatMap((w): Word[] => {
    past = Math.max(past, w.until ?? 0)
    const [on, off] = [[a, b].filter((x) => x.knows(w)), [a, b].filter((x) => !x.knows(w))]
    const [one, other] = [on[0], off[0]]
    const itself = w.kind === 'self' || w.kind === 'away'
    if (other && w.kind && (one.told !== null || (itself && one.since !== null))) {
      if (w.kind === 'self') one.astray ??= w.at
      return []
    }
    if (other && other.told === null && other.astray === null && other.device !== null && other.device !== w.by && !isPhone(other.device) && (w.kind === 'away' || w.gone !== undefined)) {
      const still: Word = { at: w.at, by: other.device, kind: 'still' }
      if (other.has(still) || (w.kind === 'away' ? other.ran(w.at) : !other.away && other.ran(w.gone!, w.at))) {
        other.back(w.at)
        one.since ??= w.at
        one.told ??= w.at
        last = other === a ? 'mine' : 'theirs'
        return [still]
      }
    }
    for (const x of on) {
      if (!itself) x.back(w.at)
      x.device = w.by
      x.away = w.kind === 'away'
    }
    other?.miss(w, w.kind === 'away' ? Math.max(w.at, past) : w.at)
    last = !other ? null : one === a ? 'mine' : 'theirs'
    return [w]
  })
  for (const [x, copy, those] of [[a, mine, theirs], [b, theirs, mine]] as const) {
    const [known, others] = [wordsOf(copy).at(-1)?.at, wordsOf(those)]
    // Away for longer than the words go back: the other's log says when the desk first went on without it.
    if (x.since !== null && known !== undefined && others.length >= WORD_CAP && known < others[0].at) {
      const has = new Set(copy.segments.map((g) => g.id))
      x.apart = false
      x.since = Math.min(x.since, ...those.segments.filter((g) => g.start > known && !has.has(g.id)).map((g) => g.start))
    }
    x.clock.since = x.since
    x.back(Infinity)
  }
  const said = words.map((w) => further(w, Math.max(a.ranOn.get(key(w)) ?? 0, b.ranOn.get(key(w)) ?? 0)))
  return { words: [...new Map(said.map((w) => [key(w), w])).values()].slice(-WORD_CAP), mine: a.clock, theirs: b.clock, last }
}

/** Where in those spans one copy counted the desk and the other did as well, in intervals that are not one and the same. `self`: the device whose own copy is one of them, by which one that is. */
export function overlaps(spans: Span[], one: MayorlyState, other: MayorlyState, self: { one?: Id; other?: Id }): Span[] {
  if (!spans.length) return []
  const within = (s: MayorlyState, who?: Id) => s.segments.flatMap((x) => {
    const to = knownEnd(s, x, who)
    return to > spans[0][0] ? [{ id: x.id, from: x.start, to }] : []
  })
  const others = within(other, self.other)
  return within(one, self.one).flatMap((x) => others.filter((y) => y.id !== x.id && y.from < x.to && y.to > x.from).flatMap((y) => spans.flatMap(([from, to]): Span[] => {
    const both: Span = [Math.max(from, x.from, y.from), Math.min(to, x.to, y.to)]
    return both[1] > both[0] ? [both] : []
  }))).sort((x, y) => x[0] - y[0])
}

/**
 * This copy without what its clock counted in those spans, timing a desk that had been told something
 * else: the time, the coins it paid or took for it, and the end it may have put to a sitting that went on.
 */
export function without(mine: MayorlyState, theirs: MayorlyState, spans: Span[], now: number): MayorlyState {
  if (!spans.length) return mine
  const cut = mine.segments.flatMap((x) => {
    const parts = spans.reduce<Span[]>((list, [from, to]) => list.flatMap(([start, end]): Span[] =>
      end <= from || start >= to ? [[start, end]] : [...(start < from ? [[start, from] as Span] : []), ...(end > to ? [[to, end] as Span] : [])],
    ), [[x.start, x.end ?? Infinity]])
    // An open run has got as far as now: a word stamped by a clock that is ahead ends it no later.
    const until = (start: number, end: number) => (end === Infinity ? null : x.end === null ? Math.max(start, Math.min(end, now)) : end)
    return parts.map(([start, end]) => ({ ...x, id: start === x.start ? x.id : `${x.id}:${start}`, start, end: until(start, end) }))
  })
  const left = new Map(cut.map((x) => [x.id, x]))
  const gone = mine.segments.filter((x) => left.get(x.id)?.end !== x.end)
  if (!gone.length) return mine
  const s: MayorlyState = { ...mine, segments: cut }
  // A run that is open counts as far as this copy has seen it get, which its last coin tells: more of it, and what that pays, is said later.
  const seen = (x: MayorlyState) => {
    const run = x.segments.find((g) => g.end === null)
    return run ? Math.max(run.start, ...mine.tokens.filter((t) => t.at > run.start && t.at <= now).map((t) => t.at)) : now
  }
  const voided = (t: number) => spans.some(([from, to]) => t > from && t <= to)

  // A coin for ledger time and one for the couch are numbered by the tomato they stand for, so those of the tomatoes
  // that are cut are the clock's. Any past what this copy had were paid by older rules, and stay.
  const wasCut = (n: number, count: (x: MayorlyState, at: number) => number) => n > wholeTomatoes(count(s, seen(s))) && n <= wholeTomatoes(count(mine, seen(mine)))
  const clocks = (t: TokenTx) => {
    if (t.reason === 'leisure' && t.leisureId) return wasCut(Number(/^couch:.*:(\d+)$/.exec(t.id)?.[1] ?? 0), (x, at) => couchTomatoes(x, t.leisureId!, at))
    const ledger = t.reason === 'tomato' ? /:ledger:(.*):(\d+)$/.exec(t.id) : null
    return !!ledger && wasCut(Number(ledger[2]), (x, at) => ledgerTomatoes(x, t.sittingId, ledger[1] || null, at))
  }
  const undone = mine.tokens.filter(clocks)
  // What was harvested for time that is cut, taken off the last harvests: never more, whatever was paid by older rules.
  const over = new Map([...new Set(gone.map((x) => x.entryId))].map((id) => {
    const [had, has] = [mine, s].map((x) => (id ? wholeTomatoes(entryTomatoes(x, id, seen(x))) : 0))
    return [id, id ? Math.max(0, Math.min(had - has, harvestedTomatoes(mine, id) - has)) : 0]
  }))
  s.tokens = [...mine.tokens].reverse().flatMap((t) => {
    if (undone.includes(t)) return []
    const off = t.reason === 'harvest' && t.entryId && t.at > spans[0][0] ? over.get(t.entryId) ?? 0 : 0
    if (!off) return [t]
    const grown = t.tomatoes ?? Math.max(0, t.amount)
    const due = Math.max(0, grown - off)
    over.set(t.entryId!, off - (grown - due))
    return due ? [{ ...t, tomatoes: due, amount: Math.round((t.amount * due) / grown) }] : []
  }).reverse()

  const counted = (x: MayorlyState, e: Entry, tomatoes: number) => harvestedTomatoes(x, e.id) + (e.doneAt === null ? tomatoes : 0)
  const on = new Set(gone.map((x) => x.entryId))
  s.entries = mine.entries.map((e) => (on.has(e.id) ? { ...e, tomatoes: Math.min(e.tomatoes, unharvestedTomatoes(s, e.id, now)) } : e))
  s.sittings = mine.sittings.map((x) => {
    const ended = x.endedAt !== null && voided(x.endedAt) && !theirs.sittings.some((y) => y.id === x.id && y.endedAt !== null)
    const coins = undone.filter((t) => t.reason === 'tomato' && t.sittingId === x.id)
    const mineOn = new Set(gone.flatMap((g) => (g.sittingId === x.id && g.kind === 'focus' && g.entryId ? [g.entryId] : [])))
    const lost = s.entries.reduce((n, e, i) => (mineOn.has(e.id) ? n + Math.max(0, counted(mine, e, mine.entries[i].tomatoes) - counted(s, e, e.tomatoes)) : n), coins.length)
    if (!lost && !ended) return x
    const settled = { ...x.ledgerTomatoes }
    for (const t of coins) {
      const ledger = ledgerKey(/:ledger:(.*):\d+$/.exec(t.id)![1] || null)
      settled[ledger] = Math.max(0, (settled[ledger] ?? 0) - 1)
    }
    const earned = (y: MayorlyState) => y.tokens.reduce((n, t) => (t.sittingId === x.id && t.reason !== 'leisure' ? n + t.amount : n), 0)
    return { ...x, endedAt: ended ? null : x.endedAt, tomatoes: Math.max(0, x.tomatoes - lost), tokens: Math.max(0, x.tokens - earned(mine) + earned(s)), ledgerTomatoes: settled }
  })
  return s
}

/** How far this copy has seen the run on the desk get: a computer that is up tells of each tomato as it ripens. */
function seenTo(s: MayorlyState): number {
  const { block, runStartedAt, sittingId } = s.desk
  // From when it went onto this task: a swap keeps the block's clock.
  const run = s.segments.findLast((x) => x.end === null)
  const [from, { entryId, ledgerId }] = [run?.start ?? runStartedAt!, block!]
  const sitting = s.sittings.find((x) => x.id === sittingId)
  if (!sitting) return from
  const before = { ...s, segments: s.segments.filter((x) => x.end !== null) }
  const grown = entryId
    ? harvestedTomatoes(s, entryId) + (s.entries.find((e) => e.id === entryId)?.tomatoes ?? 0) - entryTomatoes(before, entryId, from)
    : (sitting.ledgerTomatoes?.[ledgerKey(ledgerId)] ?? 0) - ledgerTomatoes(before, sitting.id, ledgerId, from)
  return from + Math.max(0, Math.round(grown * (run?.tomatoMs ?? sitting.tomatoMs)))
}

/**
 * When a desk left running on a computer stopped, or null when it runs on. Time the app could not see is
 * not desk time. `last`: when that computer was last heard from, null when nothing says. Its own run ended
 * when it went; one an agent started for it later runs to the end of the block that was asked for. With
 * nothing to say when it went, a block the clock ended long ago does, since a computer that is up tells of
 * that within a second: then all that is sure of its own run is that it began, or that somebody was there.
 * A block of an older app may have no end of its own, but grows a tomato every so often, as long as its block's are,
 * and a computer that is up tells of that too.
 * One closed with the timer left going said so itself (awaySince), and its clock is caught up instead.
 * `patience`: how long past its end a block may go unheard of.
 */
export function leftAt(s: MayorlyState, now: number, last: number | null, patience = SLEEP_GAP_MS): number | null {
  const d = s.desk
  if (d.status !== 'running' || d.runStartedAt === null || !d.block || awaySince(d) !== null) return null
  const end = blockEndsAt(s)
  const asked = !!d.device?.asked
  // Stamped after the claim before it, which a clock that is ahead may have made: then all it says is that the run on now began.
  const stamp = d.device?.at ?? 0
  const claimed = stamp > now ? s.segments.findLast((x) => x.end === null)?.start ?? d.runStartedAt : stamp
  const known = asked ? d.runStartedAt : Math.max(d.runStartedAt, claimed)
  const gone = last !== null && now - last > SLEEP_GAP_MS
  // It was there when the desk was last claimed, or claimed it itself.
  if (gone && (claimed <= last || !asked)) return Math.min(end ?? Infinity, Math.max(known, last))
  if (end !== null) return now - end <= patience ? null : asked ? end : Math.min(end, known)
  if (last !== null && !gone) return null
  // Of one with no end, one of its tomatoes; an agent asked for one focus block from when it did: a swap keeps the clock.
  const tomato = timersOf(s).focusMin * 60_000
  const ripe = d.block.tomatoMs ?? s.sittings.find((x) => x.id === d.sittingId)?.tomatoMs ?? tomato
  const from = asked ? Math.max(d.runStartedAt, claimed) : d.runStartedAt
  const left = (d.block.durationMs ?? 0) - d.bankMs - (from - d.runStartedAt)
  const [until, seen] = [from + (left > 0 ? left : asked ? tomato : ripe), seenTo(s)]
  if (now - Math.max(until, seen + ripe) <= patience) return null
  return Math.max(seen, asked ? until : known)
}
