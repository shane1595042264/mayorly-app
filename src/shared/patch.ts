import type { MayorlyState, Segment, Sitting, TokenTx } from '../core/model'
import { carry } from '../core/logindex'

// A page hears what changed, never all there is. The main process has the one state and every page has a copy of it. All
// of it went to every page at every act: at some years of a busy desk that is a tenth of a second in which no key is
// answered, dozens of times a day. So a page is given all of it once, when it asks, and after that what is new.
//
// What did not change stays the very same object in the page, which its lists and the index of the log (logindex.ts) go
// by. Each patch has the number of the state it is for and of the one it makes. A page that finds a number missing asks
// for all of it again, whatever it was that got lost.

/** A list, put together from stretches of what it was ([from where, how many]) and from things that are new or changed. */
export type Run = [from: number, count: number] | { add: unknown[] }

export type Change =
  /** Another value, all of it. */
  | { to: unknown }
  /** An object, by its keys, and those it has no more. */
  | { of: Record<string, Change>; gone?: string[] }
  | { list: Run[] }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** The same through and through. Two states share most of what they hold, and what is shared is not looked into. */
function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  if (!isObject(a) || !isObject(b)) return false
  // Each has every key the other has: one that holds undefined is not one that is not there.
  let keys = 0
  for (const k in a) {
    keys++
    const [x, y] = [a[k], b[k]]
    if (x === y ? x === undefined && !Object.hasOwn(b, k) : !same(x, y)) return false
  }
  for (const _ in b) keys--
  return keys === 0
}

/** What tells a thing in a list from the others: its id, else what it is. */
const nameOf = (x: unknown): unknown => (isObject(x) ? (typeof x.id === 'string' ? x.id : JSON.stringify(x)) : Array.isArray(x) ? JSON.stringify(x) : x)

/** What to do to `was` to have `is`; null when they say the same, whichever objects they are made of. */
export function changeOf(was: unknown, is: unknown): Change | null {
  if (Object.is(was, is)) return null
  if (Array.isArray(was) && Array.isArray(is)) return listChange(was, is)
  if (!isObject(was) || !isObject(is)) return { to: is }
  const of: Record<string, Change> = {}
  for (const [k, v] of Object.entries(is)) {
    const c = Object.hasOwn(was, k) ? changeOf(was[k], v) : { to: v }
    if (c) of[k] = c
  }
  const gone = Object.keys(was).filter((k) => !Object.hasOwn(is, k))
  if (!gone.length && !Object.keys(of).length) return null
  return gone.length ? { of, gone } : { of }
}

function listChange(was: unknown[], is: unknown[]): Change | null {
  const list: Run[] = []
  let kept: [number, number] | null = null
  let added: unknown[] | null = null
  const keep = (at: number) => {
    if (kept && kept[0] + kept[1] === at) return void kept[1]++
    list.push((kept = [at, 1]))
    added = null
  }
  const add = (x: unknown) => {
    if (added) return void added.push(x)
    list.push({ add: (added = [x]) })
    kept = null
  }
  /** Where each thing was. Only looked up once something has moved, since it goes through all of them. */
  let places: Map<unknown, number> | null = null
  // How far things have moved so far: most of a list stands where it did, or some places off.
  let moved = 0
  for (let i = 0; i < is.length; i++) {
    const x = is[i]
    const at = i + moved
    if (at < was.length && (was[at] === x || same(was[at], x))) keep(at)
    // The same thing in its place, and it has changed. Or the list only grew, and nothing is to be looked for.
    else if (at < was.length ? nameOf(was[at]) === nameOf(x) : !places) add(x)
    else {
      places ??= new Map(was.map((y, n) => [nameOf(y), n]))
      const from = places.get(nameOf(x))
      if (from !== undefined) moved = from - i
      if (from !== undefined && same(was[from], x)) keep(from)
      else {
        add(x)
        // One that came in between: what stood here stands one further on.
        if (from === undefined) moved--
      }
    }
  }
  const [first] = list
  return is.length === was.length && (!is.length || (list.length === 1 && Array.isArray(first) && first[0] === 0)) ? null : { list }
}

/** `was` with the change made to it: a new object where something in it changed, and the very same one where nothing did. */
export function changed<T>(was: T, c: Change): T {
  if ('to' in c) return c.to as T
  if ('list' in c) {
    if (!Array.isArray(was)) throw new Error('a list was expected')
    const out: unknown[] = []
    for (const run of c.list) {
      const things = Array.isArray(run) ? was : run.add
      const [from, count] = Array.isArray(run) ? run : [0, run.add.length]
      if (from + count > things.length) throw new Error('the list is shorter than it was said to be')
      for (let i = from; i < from + count; i++) out.push(things[i])
    }
    return out as T
  }
  if (!isObject(was)) throw new Error('an object was expected')
  const out: Record<string, unknown> = { ...was }
  for (const [k, x] of Object.entries(c.of)) out[k] = changed(was[k], x)
  for (const k of c.gone ?? []) delete out[k]
  return out as T
}

/** One list only grew out of the other: each thing stands where it did, but for those that may be another now. */
const grew = <T>(was: T[], is: T[], may: (x: T, now: T) => boolean) => is.length >= was.length && was.every((x, i) => x === is[i] || may(x, is[i]))

/** The state with the change made to it, and what the page knows of its log known of the next one, as from one state to the next in the reducer. */
export function follow(was: MayorlyState, c: Change): MayorlyState {
  const is = changed(was, c)
  // An interval that was open may have ended, and one put in at the end is new. Anything else, as a sync brings it: the index is made anew.
  const log = grew<Segment>(was.segments, is.segments, (x, now) => x.end === null && x.id === now.id)
  const coins = grew<TokenTx>(was.tokens, is.tokens, () => false)
  const sat = grew<Sitting>(was.sittings, is.sittings, (x, now) => x.id === now.id && x.tomatoMs === now.tomatoMs)
  carry({ ...was, segments: log ? was.segments : [], tokens: coins ? was.tokens : [], sittings: sat ? was.sittings : [] }, is)
  return is
}

/** All of it, and its number. */
interface Told {
  n: number
  state: MayorlyState
}

/**
 * All of it on its way to a page, written out as the save is: a page is reached through its preload, where every object is
 * copied one by one, and fifty thousand of them take a third of a second. A text goes through as it is.
 */
export interface Whole {
  n: number
  json: string
}

/** What turns the state with the number `from` into the one with the number `n`. */
export interface Patch {
  from: number
  n: number
  change: Change
}

/** The two ways a page of the desktop app hears of the state. */
export interface StateLine {
  whole(): Promise<Whole>
  onPatch(fn: (p: Patch) => void): () => void
}

/**
 * The main process's side. `state` is the one there is now, `send` gives a patch to every page there is. A page that has
 * not asked for all of it yet hears patches it can do nothing with, and lets them go.
 */
export function teller(state: () => MayorlyState, send: (p: Patch) => void) {
  let told: Told = { n: 1, state: state() }
  /** The state is another one: the pages hear in what. */
  const tell = () => {
    const now = state()
    if (now === told.state) return
    const change = changeOf(told.state, now)
    // New objects that say what the old ones did. Nobody needs to hear of it, and the next one is compared with these.
    if (!change) return void (told = { n: told.n, state: now })
    const p = { from: told.n, n: told.n + 1, change }
    told = { n: p.n, state: now }
    send(p)
  }
  return {
    tell,
    whole(): Whole {
      tell()
      return { n: told.n, json: JSON.stringify(told.state) }
    },
  }
}

/** How long a page waits before it asks again, when nobody answered. */
const AGAIN_MS = 1000

/**
 * The page's side: it asks for all of it once somebody there wants to know, goes on from there by what it is sent, and
 * asks again when a number is missing. `later` is setTimeout.
 */
export function follower(line: StateLine, later: (fn: () => void, ms: number) => void = (fn, ms) => void setTimeout(fn, ms)) {
  let have: Told | null = null
  /** Those that came before what they are for, as while all of it is on its way. */
  let early: Patch[] = []
  let asking = false
  /** Nobody in this page has asked yet, so it needs nothing: a caption has no use for a state. */
  let wanted = false
  const waiting: ((s: MayorlyState) => void)[] = []
  const heard = new Set<(s: MayorlyState) => void>()

  const ask = () => {
    if (asking) return
    asking = true
    line.whole().then(
      (w) => {
        asking = false
        // It may be older than what came meanwhile; then there is nothing in it.
        if (!have || w.n > have.n) have = { n: w.n, state: JSON.parse(w.json) as MayorlyState }
        takeIn(true)
      },
      () => later(() => ((asking = false), ask()), AGAIN_MS),
    )
  }
  /** Takes in, one after the other, all that now follows on what there is, and shows it. */
  const takeIn = (news: boolean) => {
    try {
      for (let p = next(); have && p; p = next()) {
        have = { n: p.n, state: follow(have.state, p.change) }
        news = true
      }
    } catch {
      // It does not fit what is here: all of it, then. Until that comes the page shows what it did.
      have = null
      early = []
    }
    early = early.filter((p) => !have || p.n > have.n)
    if (!have || early.length) ask()
    if (!have || !news) return
    for (const fn of waiting.splice(0)) fn(have.state)
    for (const fn of heard) fn(have.state)
  }
  const next = () => early.find((p) => p.from === have?.n)

  line.onPatch((p) => {
    if (!wanted) return
    early.push(p)
    takeIn(false)
  })
  return {
    getState(): Promise<MayorlyState> {
      wanted = true
      if (have) return Promise.resolve(have.state)
      ask()
      return new Promise((done) => waiting.push(done))
    },
    onState(fn: (s: MayorlyState) => void): () => void {
      heard.add(fn)
      return () => heard.delete(fn)
    },
  }
}
