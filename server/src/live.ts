// A change reaches the other devices when it happens. A device asks GET /sync/wait with the revision it
// has and the request is held open; the moment another device or an AI agent writes a new one, it is
// answered, and the device pulls. "Switch to Baldur's Gate 3" said to Claude is on the Mac's desk in
// about a second, where the poll took up to a minute.
//
// Held in this process's memory, never on a database connection. The API runs as one instance; a write
// another instance took (two overlap for a moment in a deploy) is found by the poll every device still
// makes, only later.

/** Answered with nothing new after this long, and the device asks again: under any proxy's patience with a quiet connection. */
export const WAIT_MS = 45_000
/** Devices waiting at once for one account; past it the one that has waited longest is let go. */
export const WAIT_PER_USER = 12
/** For every account together; past it a device is told to go on polling. */
const WAIT_IN_ALL = 4_000

interface Waiter {
  device: string | null
  answer: (revision: number | null) => void
}

const waiting = new Map<string, Set<Waiter>>()
let held = 0
let closing = false

/**
 * The computers that run desks, by account and the id the desk names them with: how many requests each holds now,
 * when its last word came: a request arriving, or one it let go of, and how far ahead of this one its clock runs. Never
 * an answer of ours, which may go to nobody: a computer that got it would have asked again at once. One signed out of
 * an account and into another is there for the other alone.
 */
const here = new Map<string, { holding: number; at: number; ahead: number }>()
const placeOf = (userId: string, computer: string) => `${userId} ${computer}`
/** More than this many and the ones gone longest are forgotten: nothing is known of them again until they ask. */
const HERE_MOST = 20_000

/** Two clocks closer than this say the same: some of it is the request's way here. */
const CLOCKS_AGREE_MS = 2000

/** When an account's computer was last heard from, now while it holds a request, and how far ahead its clock is. Null when it has not asked since this server started. */
export function lastHeard(userId: string, computer: string, now: number): { at: number; ahead: number } | null {
  const x = here.get(placeOf(userId, computer))
  return x ? { at: x.holding > 0 ? now : x.at, ahead: x.ahead } : null
}

export interface Held {
  /** The revision another device wrote, or null when none did for WAIT_MS (or the server is stopping). */
  news: Promise<number | null>
  /** The device let go of it. Safe to call again, and once it is answered. */
  end(): void
}

/**
 * Holds a request for an account's next revision; null when the server is stopping or holds too many.
 * Take it before reading the revision there is, so a write in between is told and not missed. `device` is
 * the name it pushes under, `computer` the id its desk is claimed with, `clock` the time it has.
 */
export function hold(userId: string, device: string | null, { computer = null, clock = NaN, ms = WAIT_MS }: { computer?: string | null; clock?: number; ms?: number } = {}): Held | null {
  if (closing || held >= WAIT_IN_ALL) return null
  const place = computer && placeOf(userId, computer)
  const seen = place ? (here.get(place) ?? { holding: 0, at: 0, ahead: 0 }) : null
  if (place && seen) {
    // Set again, so the map stays in the order they were heard.
    here.delete(place)
    here.set(place, seen)
    seen.holding++
    seen.at = Date.now()
    const ahead = clock - seen.at
    seen.ahead = Number.isFinite(ahead) && Math.abs(ahead) > CLOCKS_AGREE_MS ? ahead : 0
    for (const [id, x] of here) {
      if (here.size <= HERE_MOST) break
      if (x.holding === 0) here.delete(id)
    }
  }
  const mine = waiting.get(userId) ?? new Set<Waiter>()
  waiting.set(userId, mine)
  if (mine.size >= WAIT_PER_USER) for (const w of mine) { w.answer(null); break }
  const w: Waiter = { device, answer: () => {} }
  const news = new Promise<number | null>((done) => {
    const timer = setTimeout(() => w.answer(null), ms)
    w.answer = (revision) => {
      clearTimeout(timer)
      if (mine.delete(w)) {
        held--
        if (seen) seen.holding--
      }
      if (!mine.size && waiting.get(userId) === mine) waiting.delete(userId)
      done(revision)
    }
  })
  mine.add(w)
  held++
  const end = () => {
    if (seen && mine.has(w)) seen.at = Date.now()
    w.answer(null)
  }
  return { news, end }
}

/** Who else hears of a write, whoever made it (push.ts). */
export const onTell: ((userId: string) => void)[] = []

/** A new revision of an account's document: every device waiting for one is answered, but the one that wrote it. */
export function tell(userId: string, revision: number, by: string | null) {
  for (const f of onTell) f(userId)
  for (const w of [...(waiting.get(userId) ?? [])]) if (by === null || w.device !== by) w.answer(revision)
}

/** The server is stopping: everyone waiting is answered, so it can close, and nobody is held again. */
export function letGo() {
  closing = true
  for (const set of [...waiting.values()]) for (const w of [...set]) w.answer(null)
}

/** How many requests are held, for the tests. */
export const heldNow = () => held
