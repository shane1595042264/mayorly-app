import { blockEndsAt, type EyeSettings, type MayorlyState } from '../core/index'

/**
 * The 20-20-20 eye break (MAYOR-76 on the computers, MAYOR-78 on the iPhone): after 20 minutes at the
 * screen it goes black for 20 seconds, so the eyes rest on something 20 feet away. Pure: the shell
 * passes the time and what it sees, once a second, and does what comes back. The break has a clock of
 * its own, never the desk's: nothing is paused, earned or counted.
 *
 * It is a meter (MAYOR-84): the eye drains over 20 minutes at the screen, and any rest fills it sixty
 * times as fast, all of it in 20 seconds. A stat over the tomato shows how full it is (eyeRing,
 * hud/EyeMeter.tsx).
 *
 * Never on top of a game, a call or a film, and never while you type: a break waits for a pause of two
 * seconds, and for as long as something holds it. It is always 20 seconds, with a way out
 * unless the person wants none (`skipped`).
 *
 * In force mode (MAYOR-90) it waits for nothing. On its first day it brought the founder not one break: three
 * minutes without a touch were a rest, a rest started it over, and what was left of a block was too short.
 * So there the time counts as long as the computer is on and unlocked, and the black comes on its minute.
 *
 * And nothing need go black at all (`tell`, MAYOR-191; the founder: "force mode, I can't even pause the game"): the pet
 * says that it is time, waits for the hands to rest, a minute at most, and counts the 20 seconds down.
 */
export const EYE = {
  /** Time at the screen before a break. */
  everyMs: 20 * 60_000,
  /** How long the screen is black. */
  restMs: 20_000,
  /** The word on the pet before it. */
  leadMs: 5_000,
  /** This long without a key or the mouse, paused or on the couch is a break taken already. */
  awayMs: 3 * 60_000,
  /** A silence between two looks longer than this: the computer slept. */
  gapMs: 20_000,
  /** The pause in typing a break waits for. */
  pauseMs: 2_000,
  /** One that only tells waits so long for the hands to rest, after the lead, and then counts all the same: a game on a pad says nothing of its hands. */
  handsMs: 55_000,
  /** Nobody has touched the computer for this long: a film, slides, or you left. No word then. */
  stillMs: 60_000,
  /** Quiet after a game or a call before a break may come. */
  freeMs: 30_000,
  /** A block that ends this soon brings its own rest. */
  tailMs: 2 * 60_000,
  /** The shell starts looking for a call or a full screen this long before a break may come. */
  probeMs: 45_000,
  /** The phone: a sheet open when a break comes is something being typed or chosen, and the break waits this long for it. */
  sheetMs: 2 * 60_000,
  /** The phone: how far ahead a block with no end of its own has breaks, so one nobody picks up again goes quiet. */
  openMs: 2 * 3_600_000,
  /** Force mode: this long without a touch is longer than a film, and nobody is there. Windows says nothing of a screen that went to sleep. */
  goneMs: 3 * 3_600_000,
} as const

/** How much faster a rest fills the eye than looking at the screen drains it: the whole of it in one break. */
const FILL = EYE.everyMs / EYE.restMs

export interface EyeClock {
  /** The last look. */
  at: number
  /** How much of the 20 minutes is used up: time at the screen, less what a rest since gave back. While black, as it was before. */
  seen: number
  /** How much fuller the eye gets in a millisecond, by what the last look saw: the time up to the next goes by it, as the ring does that was told of it. Null before the first. */
  rate: number | null
  /** How long it has not counted. */
  off: number
  /** How long nothing has held a break. */
  free: number
  /** `away`: the 20 seconds of one that only tells, with nothing black. */
  phase: 'count' | 'lead' | 'black' | 'away'
  /** The lead: when the 20 seconds may begin. Black or away: when they end. */
  until: number
  /** You asked for this one (Try, or the key): it runs whatever is held. */
  asked?: boolean
}

/** What the shell sees at one moment. */
export interface EyeLook {
  now: number
  on: boolean
  /** Eyes on this screen now, by the setting: a focus block here, or you at the computer. */
  counts: boolean
  /** A rest here, or the screen locked: it fills the eye, all of it in 20 seconds. */
  rests: boolean
  /** Since the last key or mouse move. */
  idleMs: number
  /** Why no break may come now: a game, a call, a panel open. It ends one that is up, too. */
  hold: string | null
  /** The block ends within two minutes, so none starts. */
  soon: boolean
  /** By the clock alone, as in force mode: it waits for no pause, and nobody touching the computer is somebody reading. */
  force?: boolean
  /** Nothing goes black: it is said, waits for the hands to rest and is counted. */
  tell?: boolean
  /** In a call: it is told without its chimes. */
  quiet?: boolean
}

/** What there is to see in force mode: whether the screen is on. The desk, a call, a game and your hands are nothing to it. */
export const eyeForced = (now: number, on: boolean, gone: boolean): EyeLook => ({ now, on, counts: !gone, rests: gone, idleMs: 0, hold: null, soon: false, force: true })

export type EyeDo = 'lead' | 'black' | 'away' | 'end' | 'cancel' | null

export const eyeClock = (now: number, rate: number | null = null): EyeClock => ({ at: now, seen: 0, rate, off: 0, free: 0, phase: 'count', until: 0 })

/** The 20 minutes drain it, and any rest fills it sixty times as fast: all of it in one break. */
const rateOf = (l: EyeLook): number => (l.rests ? 1 / EYE.restMs : l.counts && (l.force || l.idleMs < EYE.awayMs) ? -1 / EYE.everyMs : 0)

/** What force mode's clock had as Mayorly closed. */
export interface EyeKept {
  at: number
  seen: number
}

/** Mayorly was started again, as each update does: the screen was lit all the same. After longer nobody can say. */
export const eyeAgain = (kept: EyeKept | null, now: number): EyeClock =>
  kept && kept.seen >= 0 && now >= kept.at && now - kept.at < EYE.awayMs ? { ...eyeClock(now), seen: kept.seen + now - kept.at } : eyeClock(now)

/** One look: the clock after it, and what the screen does. */
export function eyeStep(c: EyeClock, l: EyeLook): [EyeClock, EyeDo] {
  // A clock set back counts nothing, and never makes the black longer.
  const dt = Math.max(0, l.now - c.at)
  const rate = rateOf(l)
  const stop = (did: EyeDo): [EyeClock, EyeDo] => [eyeClock(l.now, rate), did]
  // What cuts a break short leaves the eye as full as it got.
  const asked = c.phase !== 'count' && !!c.asked
  if (!asked && (!l.on || dt > EYE.gapMs)) return stop(c.phase === 'count' ? null : 'cancel')
  if (c.phase === 'black' || c.phase === 'away') {
    if (!asked && (l.rests || l.hold)) return [{ ...eyeCut(c, l.now), rate }, 'cancel']
    const until = Math.min(c.until, l.now + EYE.restMs)
    return l.now >= until ? stop('end') : [{ ...c, at: l.now, until }, null]
  }
  const off = l.counts ? 0 : c.off + dt
  const rested = off >= EYE.awayMs || (!l.force && l.idleMs >= EYE.awayMs)
  const next: EyeClock = { ...c, at: l.now, off, seen: rested ? 0 : usedAfter(c.seen, c.rate ?? rate, dt), rate, free: l.hold ? 0 : c.free + dt }
  const may = l.counts && !l.hold && !l.soon && next.seen >= EYE.everyMs
  if (c.phase === 'lead') {
    if (!may && !asked) return [{ ...next, phase: 'count', until: 0 }, 'cancel']
    const still = l.idleMs >= EYE.pauseMs || (l.tell ? l.now >= c.until + EYE.handsMs : l.force)
    const phase = l.tell ? 'away' : 'black'
    if (l.now >= c.until && still) return [{ ...next, phase, until: l.now + EYE.restMs }, phase]
    return [{ ...next, until: Math.min(c.until, l.now + EYE.leadMs) }, null]
  }
  if (may && (l.force || (next.free >= EYE.freeMs && l.idleMs < EYE.stillMs))) return [{ ...next, phase: 'lead', until: l.now + EYE.leadMs }, 'lead']
  return [next, null]
}

/** What is used up of the 20 minutes after so long a rest. */
const filled = (seen: number, ms: number) => Math.max(0, Math.min(seen, EYE.everyMs) - ms * FILL)
const usedAfter = (seen: number, rate: number, ms: number) => (rate > 0 ? filled(seen, ms) : rate < 0 ? seen + ms : seen)

/** A break now, asked for: it runs whatever is held. One that only tells says so first, as it does by itself. */
export const eyeNow = (c: EyeClock, now: number, tell = false): EyeClock => ({ ...eyeClock(now, c.rate), seen: Math.min(c.seen, EYE.everyMs), phase: tell ? 'lead' : 'black', until: now + (tell ? EYE.leadMs : EYE.restMs), asked: true })

/** A break ended before its time: the eye is as full as it got by now. */
const eyeCut = (c: EyeClock, now: number): EyeClock => ({ ...eyeClock(now, c.rate), seen: Math.round((1 - ringAt(eyeRing(c), now)) * EYE.everyMs) })

/** One that ended early: it counts in full, so the next is 20 minutes away, or for the seconds it had, as one does that only a lost screen can end. */
export const eyeSkipped = (c: EyeClock, now: number, as: 'full' | 'part' | 'never'): EyeClock => (as === 'full' ? eyeClock(now, c.rate) : eyeCut(c, now))

/** How full the eye is as the screen goes black. One you asked for is shown from empty, since what you want to see is it filling. */
export const eyeFrom = (c: EyeClock): number => (c.asked ? 0 : eyeRing(c).full)

/** How full the eye is at one moment, and how it goes on from there by itself: what its stat over the tomato shows. */
export interface EyeRing {
  at: number
  /** 1: rested. 0: a break is due. */
  full: number
  /** In a millisecond: less while the time counts, more in a rest and while the screen is black, and nothing while neither. */
  rate: number
  /** It is empty: what the break waits for, in a sentence for the pet. */
  waits?: string
  /** A break that only tells is on: when its 20 seconds are over, null while it waits for the hands to rest. `quiet`: no chime, somebody is in a call. */
  tells?: { until: number | null; quiet?: boolean }
}

/** What the pet says in one: to stop what one is at, then how long yet. */
export const eyeTells = ({ until }: NonNullable<EyeRing['tells']>, now: number): string =>
  until === null ? 'Eye break: pause, then look away for 20 seconds' : `Look far away: ${Math.max(1, Math.ceil((until - now) / 1000))}`

/** How full it is by now. */
export const ringAt = (r: EyeRing, now: number): number => Math.min(1, Math.max(0, r.full + r.rate * Math.max(0, now - r.at)))

/** Why a break that is due does not come. A hold that is wrong would otherwise look like one that never does. */
function dueSays(l: Pick<EyeLook, 'counts' | 'hold' | 'soon' | 'force'>): string {
  if (l.force) return 'Eye break in a moment.'
  if (!l.counts) return 'Eye break due once you are back at the desk.'
  if (l.hold && l.hold !== 'checking') return `Eye break due, and waiting: ${l.hold.replace(/ \(.*\)$/, '')}.`
  return l.soon ? 'Eye break due, but this block is about to end.' : 'Eye break due at your next pause.'
}

/** The ring by the clock, and by the look that made it for what a due break waits for. While black it is full as the screen comes back, wherever it began. */
export function eyeRing(c: EyeClock, l?: Pick<EyeLook, 'counts' | 'rests' | 'hold' | 'soon' | 'force' | 'tell' | 'quiet'>): EyeRing {
  const full = 1 - Math.min(c.seen, EYE.everyMs) / EYE.everyMs
  const tells = c.phase === 'away' || (c.phase === 'lead' && l?.tell) ? { tells: { until: c.phase === 'away' ? c.until : null, ...(l?.quiet ? { quiet: true } : {}) } } : {}
  if (c.phase === 'black' || c.phase === 'away') return { at: c.until - EYE.restMs, full, rate: (1 - full) / EYE.restMs, ...tells }
  return { at: c.at, full, rate: c.rate ?? 0, ...(l && full <= 0 && !l.rests ? { waits: dueSays(l) } : {}), ...tells }
}

/** Whether a ring that was told of still says what this one does, so it need not be told again: the page works out the rest. */
export const sameRing = (a: EyeRing | null, b: EyeRing | null): boolean =>
  a === b || (!!a && !!b && a.rate === b.rate && a.waits === b.waits && !a.tells === !b.tells && a.tells?.until === b.tells?.until && b.at >= a.at && Math.abs(ringAt(a, b.at) - b.full) < 0.004)

/** A break is near enough to look for a call or a full screen, or one is up. */
export const eyeNear = (c: EyeClock): boolean => c.phase !== 'count' || c.seen >= EYE.everyMs - EYE.probeMs

/**
 * How it stands, for Settings: how far the 20 minutes are, and what a due break waits for. A hold that
 * is wrong (an app that listens all day) would otherwise look like a break that never comes.
 */
export function eyeSays(c: EyeClock, l: Pick<EyeLook, 'on' | 'counts' | 'soon' | 'hold' | 'force' | 'tell'>, when: 'focus' | 'always'): string {
  if (!l.on && !c.asked) return ''
  if (c.phase === 'black') return 'The screen is black now.'
  if (c.phase === 'away') return 'Look far away now.'
  if (c.phase === 'lead' && l.tell) return 'It is time: the 20 seconds begin once your hands rest.'
  const mins = Math.min(20, Math.floor(c.seen / 60_000))
  if (l.force) return c.seen < EYE.everyMs ? `${mins} of 20 minutes.` : 'Due now.'
  if (!l.counts) return `${mins} of 20 minutes. Not counting now: ${when === 'focus' ? 'no focus block is running here' : 'a rest or the couch'}.`
  if (c.seen < EYE.everyMs) return `${mins} of 20 minutes.`
  if (l.hold && l.hold !== 'checking') return `Due, and waiting: ${l.hold}.`
  return l.soon ? 'Due, but this block is about to end, so its rest comes first.' : 'Due at your next pause.'
}

/** What the pet says as its key turns it on or off. */
export const eyeTold = (e: Pick<EyeSettings, 'on' | 'force' | 'tell'>): string => (!e.on ? 'Eye break off.' : e.force && !e.tell ? 'Eye break on, in force mode: black every 20 minutes, whatever you do.' : 'Eye break on: look away for 20 seconds, every 20 minutes.')

/** What the desk says to the eye break on this device: whether the time counts, whether it is a rest, whether one is close. */
export function eyeDesk(s: MayorlyState, now: number, device: string): Pick<EyeLook, 'counts' | 'rests' | 'soon'> {
  const d = s.desk
  const here = d.status === 'running' && d.heldAt === null && (!d.device || d.device.id === device)
  const kind = here ? d.block?.kind ?? null : null
  const end = kind === 'focus' ? blockEndsAt(s) : null
  return {
    counts: s.settings.eyes.when === 'always' ? kind !== 'rest' && kind !== 'leisure' : kind === 'focus',
    rests: kind === 'rest',
    soon: end !== null && end - now < EYE.tailMs,
  }
}

/** A stretch of the desk: as the log has it, or as it will run. */
export interface Stretch {
  kind: 'focus' | 'rest' | 'leisure'
  start: number
  end: number | null
}

/**
 * The desk for the 20 minutes: the focus since the last rest or long pause, as the log has it, then the
 * blocks to come (`ahead`), the first of them the one on the desk.
 */
export function eyeRun(s: MayorlyState, ahead: Stretch[]): Stretch[] {
  const out: Stretch[] = []
  const open = s.segments.findLast((x) => x.end === null)
  let from = open?.start ?? Infinity
  let off = 0
  // A task switched is the same time at the screen.
  const add = (x: Stretch) => {
    if (out[0]?.kind === 'focus' && x.end === out[0].start) out[0] = { ...out[0], start: x.start }
    else out.unshift(x)
  }
  if (ahead.length > 0) add(ahead[0])
  for (const x of [...s.segments].reverse()) {
    if (x.end === null || x.start >= from) continue
    const end = Math.min(x.end, from)
    if (from < Infinity) off += from - end
    from = x.start
    if (x.kind === 'rest' && end - x.start >= EYE.restMs) break
    if (x.kind !== 'focus') off += end - x.start
    if (off >= EYE.awayMs) break
    // A rest of a few seconds filled a part of it.
    if (x.kind === 'rest' && end > x.start) out.unshift({ kind: 'rest', start: x.start, end })
    if (x.kind !== 'focus') continue
    off = 0
    add({ kind: 'focus', start: x.start, end })
  }
  return [...out, ...ahead.slice(1)]
}

/** The run up to now, with the block on the desk to its end: what a phone's ring is counted from. */
export function eyeRunNow(s: MayorlyState): Stretch[] {
  const { status, heldAt, block, runStartedAt } = s.desk
  if (status !== 'running' || heldAt !== null || !block) return eyeRun(s, [])
  const start = s.segments.findLast((x) => x.end === null)?.start ?? runStartedAt
  return eyeRun(s, start === null ? [] : [{ kind: block.kind, start, end: blockEndsAt(s) }])
}

/** The break the count goes on from: one before this run says nothing of it. */
const lastOf = (run: Stretch[], last: number | null) => (last !== null && run.length > 0 && last >= run[0].start ? last : -Infinity)

/** The 20 minutes over a run of the desk, up to `until`: the breaks in it (`max` at most), and what is used up at its end. */
function eyeCount(run: Stretch[], last: number | null, until: number, max = Infinity): { breaks: number[]; seen: number } {
  const breaks: number[] = []
  const from = lastOf(run, last)
  let seen = 0
  let off = 0
  let at = run[0]?.start ?? until
  for (const x of run) {
    if (x.start > until) break
    const end = x.end ?? Infinity
    const to = Math.min(end, until)
    off += Math.max(0, x.start - at)
    at = to
    if (x.kind !== 'focus') {
      off += to - x.start
      if (x.kind === 'rest') seen = filled(seen, to - x.start)
      continue
    }
    if (off >= EYE.awayMs) seen = 0
    off = 0
    if (end <= from) continue
    let t = Math.max(x.start, from)
    for (;;) {
      const due = t + Math.max(0, EYE.everyMs - seen)
      if (end - due < EYE.tailMs || due > until || breaks.length >= max) break
      breaks.push(due)
      t = due
      seen = 0
    }
    seen += Math.max(0, to - t)
  }
  return { breaks, seen: off + until - at >= EYE.awayMs ? 0 : seen }
}

/**
 * The phone, which sleeps through most of a block: when each break comes, worked out ahead from what ran
 * and what will (eyeRun). Every 20 minutes of focus, carried from one block to
 * the next and over a short pause, as the computers count: a superset without rests has breaks
 * too. One that falls in a block's last two minutes comes with the next block, when no rest does.
 *
 * `last`: the break before, which the count goes on from; null when nobody knows (Mayorly just started), and
 * then each is taken to have come at its time. Those from `after` to `until`, soonest first, `last` too.
 */
export function eyeBreaks(run: Stretch[], last: number | null, after: number, until: number, max = 20): number[] {
  const from = lastOf(run, last)
  return [...(from >= after ? [from] : []), ...eyeCount(run, last, until).breaks.filter((t) => t > after)].slice(0, max)
}

/** The ring at `now`, by the same count: what a phone shows, which has no clock that ticks. */
export function eyeRingOf(run: Stretch[], last: number | null, now: number): EyeRing {
  const { breaks, seen } = eyeCount(run, last, now)
  const kind = run.find((x) => x.start <= now && now < (x.end ?? Infinity))?.kind
  const since = now - (breaks.at(-1) ?? lastOf(run, last))
  // Its 20 seconds to look away: the eye fills, whether the screen is black or the phone lies locked.
  if (kind === 'focus' && since < EYE.restMs) return { at: now, full: since / EYE.restMs, rate: 1 / EYE.restMs }
  return { at: now, full: 1 - Math.min(seen, EYE.everyMs) / EYE.everyMs, rate: kind === 'rest' ? 1 / EYE.restMs : kind === 'focus' ? -1 / EYE.everyMs : 0 }
}

/**
 * The ring from now on as moments, for a lock screen, which draws it with no app running. It is as full as the
 * fullest of these, and they stay the same for as long as the desk goes on as it does.
 */
export interface EyeCourse {
  /** It stands at this much: paused, or on the couch. */
  still: number
  /** It fills in 20 seconds from here on: a rest, or the three minutes away that count as one. */
  fills: number | null
  /** It drains over 20 minutes from each of these, soonest first. From the second on it is a break's: it fills in its 20 seconds, from empty. */
  drains: number[]
}

/** Each break more is five more arcs for iOS to draw. An hour and forty minutes of one block with nobody looking at Mayorly is past them, and the ring stays empty. */
const COURSE_MAX = 5

/** The count of the ring (eyeRingOf), on to the end of the block. */
export function eyeCourse(run: Stretch[], last: number | null, now: number): EyeCourse {
  const x = run.findLast((r) => r.start <= now)
  if (!x) return { still: 1, fills: null, drains: [] }
  const end = x.end ?? Infinity
  if (x.kind === 'focus' && now < end) {
    const breaks = eyeBreaks(run, last, now - EYE.restMs, Math.min(end, now + EYE.openMs), COURSE_MAX)
    // In a break's 20 seconds, the 20 minutes before it have run out.
    const up = breaks.find((t) => t <= now)
    return { still: 0, fills: null, drains: [up === undefined ? now - eyeCount(run, last, now).seen : up - EYE.everyMs, ...breaks] }
  }
  const from = now < end ? x.start : end
  const { full } = eyeRingOf(run, last, from)
  if (x.kind === 'rest' && now < end) return { still: 0, fills: Math.round(from - full * EYE.restMs), drains: [] }
  const focus = run.findLast((r) => r.kind === 'focus' && r.start <= now)
  return { still: full, fills: full < 1 && focus?.end ? focus.end + EYE.awayMs : null, drains: [] }
}

// ---- force mode on an iPhone (MAYOR-99) ----

// There it goes by the clock alone: every 20 minutes from the minute it was turned on, whatever the desk does. `anchor`
// is any one of its breaks, since each is a whole number of 20 minutes from every other. The apps it covers are the
// native side's (mobile/ios/App/EyeForce), which goes by the same minute.

/** The break by the clock at this moment or before it. */
export const forceBefore = (anchor: number, now: number): number => anchor + Math.floor((now - anchor) / EYE.everyMs) * EYE.everyMs

/** Its breaks from `after` to `until`, soonest first. */
export function forceBreaks(anchor: number, after: number, until: number): number[] {
  const out: number[] = []
  for (let t = forceBefore(anchor, after); t <= until; t += EYE.everyMs) if (t >= after) out.push(t)
  return out
}

/** The ring by that clock: it fills in a break's 20 seconds and is empty as the next one comes. */
export function forceRing(anchor: number, now: number): EyeRing {
  const since = now - forceBefore(anchor, now)
  if (since < EYE.restMs) return { at: now, full: since / EYE.restMs, rate: 1 / EYE.restMs }
  const rate = -1 / (EYE.everyMs - EYE.restMs)
  return { at: now, full: 1 + rate * (since - EYE.restMs), rate }
}

/** The same for a lock screen, five breaks ahead. */
export function forceCourse(anchor: number, now: number): EyeCourse {
  const at = forceBefore(anchor, now)
  const from = now - at < EYE.restMs ? at - EYE.everyMs : at
  return { still: 0, fills: null, drains: Array.from({ length: COURSE_MAX + 1 }, (_, i) => from + i * EYE.everyMs) }
}
