import type { ClerkNotice } from '../shared/bridge'
import { EYE, eyeClock, eyeDesk, eyeFrom, eyeNear, eyeNow, eyeRing, eyeSays, eyeSkipped, eyeStep, sameRing, type EyeLook, type EyeRing } from '../shared/eyes'
import type { BusyWatch } from './busywatch'
import type { Engine } from './engine'
import { log } from './log'

// The eye break on a computer (MAYOR-76): the clock is shared/eyes.ts, asked once a second with what the
// shell sees; the black is eyescreens.ts; whether you are in a call or behind something full screen is
// busywatch.ts, started only when a break is near. This computer's own setting (`settings.eyes`), and
// only the desk it runs counts.

export interface EyeRule {
  start(): void
  stop(): void
  /** One now: Try in Settings. Nothing holds it. */
  now(): void
  /** Ends the one that is up. When the next comes is `settings.eyes.skipped`'s to say. */
  skip(): void
  /** The screen is black. */
  up(): boolean
  /** The computer was locked or unlocked. */
  locked(on: boolean): void
  /** How it stands, in a line for Settings. */
  says(): string
  /** How full the eye is, for the ring round the tomato; null while the break is off. */
  ring(): EyeRing | null
}

/** The windows, as eyescreens.ts makes them. */
export interface EyeCovers {
  warm(everyScreen: boolean): void
  show(e: { until: number; from: number; sound: boolean }, everyScreen: boolean): void
  hide(done: boolean): void
  escape(on: boolean): void
  close(): void
}

const TICK_MS = 1000

export function eyeRule(o: {
  engine: Engine
  device: string
  say: (n: ClerkNotice) => void
  /** Why no break may come now, as Mayorly itself knows: gaming mode or a game. */
  hold: () => string | null
  /** Something of Mayorly's own is open or in the hand. */
  open: () => boolean
  /** Since the last key or mouse move, in ms. */
  idle: () => number
  busy: BusyWatch
  covers: EyeCovers
  /** The ring round the tomato took another course: told once, and the page works out the rest of the way. */
  ring: (r: EyeRing | null) => void
}): EyeRule {
  let clock = eyeClock(Date.now())
  let timer: NodeJS.Timeout | null = null
  let last: NodeJS.Timeout | null = null
  let lock = false
  let seen: EyeLook | null = null
  let told: EyeRing | null = null
  /** The pet said to look far away, with nothing going black: those 20 seconds are the break. */
  let lookAway = 0

  const eyes = () => o.engine.state.settings.eyes
  const mins = (ms: number) => Math.round(ms / 60_000)

  const ring = () => (eyes().on ? eyeRing(clock, seen ?? undefined) : null)
  const tell = () => {
    const r = ring()
    if (!sameRing(told, r)) o.ring((told = r))
  }

  const black = () => {
    o.covers.show({ until: clock.until, from: eyeFrom(clock), sound: o.engine.state.settings.sound }, eyes().everyScreen)
    // The break ends on its second, not on the next look.
    if (last) clearTimeout(last)
    last = setTimeout(look, clock.until - Date.now())
  }

  const look = () => {
    step()
    tell()
  }

  const step = () => {
    const now = Date.now()
    const s = o.engine.state
    const near = s.settings.eyes.on && eyeNear(clock)
    o.busy.want(near && !clock.asked)
    // Nobody can say it is safe to black the screen out, so the pet says it is time and that is all.
    if (near && clock.phase === 'count' && clock.seen >= EYE.everyMs && now >= lookAway && o.busy.blind() && o.hold() === null && !o.open()) {
      o.say({ phase: 'done', text: 'Eye break: look far away for 20 seconds' })
      lookAway = now + EYE.restMs
    }
    const desk = eyeDesk(s, now, o.device)
    const see: EyeLook = {
      now,
      on: s.settings.eyes.on,
      counts: desk.counts && !lock,
      rests: desk.rests || lock || now < lookAway,
      soon: desk.soon,
      idleMs: o.idle(),
      hold: o.hold() ?? (near ? o.busy.why() : null) ?? (o.open() ? 'Mayorly is open' : null),
    }
    seen = see
    const was = clock
    const [next, did] = eyeStep(clock, see)
    clock = next
    if (clock.phase === 'black') o.covers.escape(true)
    if (did === 'lead') {
      log.info('[eyes]', `a break is due after ${mins(was.seen)} min; waiting for a pause`)
      o.say({ phase: 'done', text: 'Eye break at your next pause' })
      o.covers.warm(eyes().everyScreen)
    } else if (did === 'black') {
      log.info('[eyes]', 'black for 20 s')
      black()
    } else if (did === 'end') {
      log.info('[eyes]', 'over')
      o.covers.hide(true)
    } else if (did === 'cancel') {
      log.info('[eyes]', `${was.phase === 'black' ? 'ended early' : 'put off'}: ${!see.on ? 'turned off' : (see.hold ?? (see.rests ? 'a rest' : see.soon ? 'the block is about to end' : 'the desk stopped'))}`)
      if (was.phase === 'black') o.covers.hide(false)
      else o.covers.close()
    }
  }

  const skip = () => {
    if (clock.phase !== 'black') return
    log.info('[eyes]', 'skipped')
    clock = eyeSkipped(clock, Date.now(), eyes().skipped)
    o.covers.hide(false)
    tell()
  }

  return {
    start() {
      timer ??= setInterval(look, TICK_MS)
    },
    stop() {
      if (timer) clearInterval(timer)
      if (last) clearTimeout(last)
      timer = null
      last = null
      o.busy.stop()
      o.covers.close()
    },
    now() {
      if (clock.phase === 'black') return
      log.info('[eyes]', 'asked for: black for 20 s')
      clock = eyeNow(clock, Date.now())
      black()
      tell()
    },
    skip,
    up: () => clock.phase === 'black',
    locked: (on) => void (lock = on),
    says: () => eyeSays(clock, { ...(seen ?? { counts: true, soon: false, hold: null }), on: eyes().on }, eyes().when),
    ring,
  }
}
