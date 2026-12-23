import { blockEndsAt, type MayorlyState } from '../core/index'

/**
 * The 20-20-20 eye break (MAYOR-76 on the computers, MAYOR-78 on the iPhone): after 20 minutes at the
 * screen it goes black for 20 seconds, so the eyes rest on something 20 feet away. Pure: the shell
 * passes the time and what it sees, once a second, and does what comes back. The break has a clock of
 * its own, never the desk's: nothing is paused, earned or counted, and any rest starts it over.
 *
 * Never on top of a game, a call or a film, and never while you type: a break waits for a pause of two
 * seconds, and for as long as something holds it. It is always 20 seconds, with a way out.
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
} as const

export interface EyeClock {
  /** The last look. */
  at: number
  /** Time at the screen since the last break or rest. */
  seen: number
  /** How long it has not counted. */
  off: number
  /** How long nothing has held a break. */
  free: number
  phase: 'count' | 'lead' | 'black'
  /** The lead: when black may come. Black: when it ends. */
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
  /** A rest here, or the screen locked: 20 seconds of it is a break. */
  rests: boolean
  /** Since the last key or mouse move. */
  idleMs: number
  /** Why no break may come now: a game, a call, a panel open. It ends one that is up, too. */
  hold: string | null
  /** The block ends within two minutes, so none starts. */
  soon: boolean
}

export type EyeDo = 'lead' | 'black' | 'end' | 'cancel' | null

export const eyeClock = (now: number): EyeClock => ({ at: now, seen: 0, off: 0, free: 0, phase: 'count', until: 0 })

/** One look: the clock after it, and what the screen does. */
export function eyeStep(c: EyeClock, l: EyeLook): [EyeClock, EyeDo] {
  // A clock set back counts nothing, and never makes the black longer.
  const dt = Math.max(0, l.now - c.at)
  const stop = (did: EyeDo): [EyeClock, EyeDo] => [eyeClock(l.now), did]
  const asked = c.phase === 'black' && !!c.asked
  if (!asked && (!l.on || dt > EYE.gapMs)) return stop(c.phase === 'count' ? null : 'cancel')
  if (c.phase === 'black') {
    if (!asked && (l.rests || l.hold)) return stop('cancel')
    const until = Math.min(c.until, l.now + EYE.restMs)
    return l.now >= until ? stop('end') : [{ ...c, at: l.now, until }, null]
  }
  const off = l.counts ? 0 : c.off + dt
  const rested = off >= (l.rests ? EYE.restMs : EYE.awayMs) || l.idleMs >= EYE.awayMs
  const next: EyeClock = { ...c, at: l.now, off, seen: rested ? 0 : c.seen + (l.counts ? dt : 0), free: l.hold ? 0 : c.free + dt }
  const may = l.counts && !l.hold && !l.soon && next.seen >= EYE.everyMs
  if (c.phase === 'lead') {
    if (!may) return [{ ...next, phase: 'count', until: 0 }, 'cancel']
    if (l.now >= c.until && l.idleMs >= EYE.pauseMs) return [{ ...next, phase: 'black', until: l.now + EYE.restMs }, 'black']
    return [{ ...next, until: Math.min(c.until, l.now + EYE.leadMs) }, null]
  }
  if (may && next.free >= EYE.freeMs && l.idleMs < EYE.stillMs) return [{ ...next, phase: 'lead', until: l.now + EYE.leadMs }, 'lead']
  return [next, null]
}

/** A break now, asked for: it runs whatever is held. */
export const eyeNow = (now: number): EyeClock => ({ ...eyeClock(now), phase: 'black', until: now + EYE.restMs, asked: true })

/** A break is near enough to look for a call or a full screen, or one is up. */
export const eyeNear = (c: EyeClock): boolean => c.phase !== 'count' || c.seen >= EYE.everyMs - EYE.probeMs

/**
 * How it stands, for Settings: how far the 20 minutes are, and what a due break waits for. A hold that
 * is wrong (an app that listens all day) would otherwise look like a break that never comes.
 */
export function eyeSays(c: EyeClock, l: Pick<EyeLook, 'on' | 'counts' | 'soon' | 'hold'>, when: 'focus' | 'always'): string {
  if (!l.on) return ''
  if (c.phase === 'black') return 'The screen is black now.'
  const mins = Math.min(20, Math.floor(c.seen / 60_000))
  if (!l.counts) return `${mins} of 20 minutes. Not counting now: ${when === 'focus' ? 'no focus block is running here' : 'a rest or the couch'}.`
  if (c.seen < EYE.everyMs) return `${mins} of 20 minutes.`
  if (l.hold && l.hold !== 'checking') return `Due, and waiting: ${l.hold}.`
  return l.soon ? 'Due, but this block is about to end, so its rest comes first.' : 'Due at your next pause.'
}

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
    if (x.kind !== 'focus') continue
    off = 0
    add({ kind: 'focus', start: x.start, end })
  }
  return [...out, ...ahead.slice(1)]
}

/**
 * The phone, which sleeps through most of a block: when each break comes, worked out ahead from what ran
 * and what will (eyeRun). Every 20 minutes of focus, carried from one block to
 * the next and over a short pause, as the computers count: a Blitz and a superset without rests have breaks
 * too. One that falls in a block's last two minutes comes with the next block, when no rest does.
 *
 * `last`: the break before, which the count goes on from; null when nobody knows (Mayorly just started), and
 * then each is taken to have come at its time. Those from `after` to `until`, soonest first, `last` too.
 */
export function eyeBreaks(run: Stretch[], last: number | null, after: number, until: number, max = 20): number[] {
  const out: number[] = []
  const from = last !== null && run.length > 0 && last >= run[0].start ? last : -Infinity
  if (from >= after) out.push(from)
  let seen = 0
  let off = 0
  let at = run[0]?.start ?? 0
  for (const x of run) {
    const end = x.end ?? Infinity
    off += Math.max(0, x.start - at)
    at = end
    if (x.kind !== 'focus') {
      off += end - x.start
      if (x.kind === 'rest' && end - x.start >= EYE.restMs) seen = 0
      continue
    }
    if (off >= EYE.awayMs) seen = 0
    off = 0
    if (end <= from) continue
    let t = Math.max(x.start, from)
    for (;;) {
      const due = t + Math.max(0, EYE.everyMs - seen)
      if (end - due < EYE.tailMs) break
      if (due > until || out.length >= max) return out
      if (due > after) out.push(due)
      t = due
      seen = 0
    }
    seen += end - t
  }
  return out
}
