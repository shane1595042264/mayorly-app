import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { ClerkNotice, EyeShow } from '../shared/bridge'
import { EYE, eyeAgain, eyeClock, eyeDesk, eyeForced, eyeFrom, eyeNear, eyeNow, eyeRing, eyeSays, eyeSkipped, eyeStep, sameRing, type EyeKept, type EyeLook, type EyeRing } from '../shared/eyes'
import type { BusyWatch } from './busywatch'
import type { Engine } from './engine'
import { log } from './log'
import type { Media } from './media'
import type { Mute } from './mute'

// The eye break on a computer (MAYOR-76): the clock is shared/eyes.ts, asked once a second with what the
// shell sees; the black is eyescreens.ts; whether you are in a call or behind something full screen is
// busywatch.ts, started only when a break is near. This computer's own setting (`settings.eyes`), and
// only the desk it runs counts. In force mode (MAYOR-90) none of that is asked: the screen being on is all
// there is to see, and the computer's sound is off for as long as it is black (mute.ts).

export interface EyeRule {
  start(): void
  stop(): void
  /** One now: Try in Settings. Nothing holds it. */
  now(): void
  /** Skip, or Esc: ends the one that is up, unless `settings.eyes.skipped` says that nothing does. When the next comes is that setting's to say as well. */
  skip(): void
  /** The one that is up cannot go on: a screen came or went under it, or its page fell over. */
  lost(): void
  /** The screen is black. */
  up(): boolean
  /** The screen is black whatever is going on: nothing opens now, and nothing can be heard. */
  forced(): boolean
  /** The computer was locked or unlocked. */
  locked(on: boolean): void
  /** The screens went to sleep, or woke. */
  dark(on: boolean): void
  /** How it stands, in a line for Settings. */
  says(): string
  /** How rested the eyes are, for their stat over the tomato; null while the break is off. */
  ring(): EyeRing | null
}

/** The windows, as eyescreens.ts makes them. */
export interface EyeCovers {
  warm(everyScreen: boolean): void
  show(e: EyeShow, everyScreen: boolean, typing: boolean): void
  hide(done: boolean): void
  escape(on: boolean): void
  close(): void
}

const TICK_MS = 1000

const keptIn = (file: string): EyeKept | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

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
  busy: BusyWatch | null
  covers: EyeCovers
  mute: Mute
  /** That stat took another course: told once, and the page works out the rest of the way. */
  ring: (r: EyeRing | null) => void
  /** A break in force mode is over, and its sound is back. */
  heard: () => void
  /** The screen went black, or the break is over and the sound is back: a YouTube page that hears of it waits meanwhile (`settings.eyes.video`). */
  rest: (on: boolean) => void
  /** And so does any video in any app, told by the system itself. */
  media: Media
  /** Where force mode's 20 minutes wait while Mayorly is started again, as each update does. */
  file: string
}): EyeRule {
  let clock = o.engine.state.settings.eyes.force ? eyeAgain(keptIn(o.file), Date.now()) : eyeClock(Date.now())
  let timer: NodeJS.Timeout | null = null
  let last: NodeJS.Timeout | null = null
  let lock = false
  let darkAt: number | null = null
  let seen: EyeLook | null = null
  let told: EyeRing | null = null
  /** The pet said to look far away, with nothing going black: those 20 seconds are the break. */
  let lookAway = 0

  const eyes = () => o.engine.state.settings.eyes
  const mins = (ms: number) => Math.round(ms / 60_000)
  /** Force mode: nobody can be looking at it. Locked, nobody there for hours, or the screens are asleep and nobody has touched anything since, which would have woken them. */
  const gone = () => lock || o.idle() > EYE.goneMs || (darkAt !== null && o.idle() > Date.now() - darkAt - 1000)

  const ring = () => (eyes().on ? eyeRing(clock, seen ?? undefined) : null)
  const tell = () => {
    const r = ring()
    if (!sameRing(told, r)) o.ring((told = r))
  }

  const black = () => {
    o.covers.show({ until: clock.until, from: eyeFrom(clock), sound: o.engine.state.settings.sound, skip: eyes().skipped !== 'never' }, eyes().everyScreen, eyes().force)
    if (eyes().force) o.mute.on()
    o.rest(eyes().video)
    if (eyes().video) o.media.on()
    // The break ends on its second, not on the next look.
    if (last) clearTimeout(last)
    last = setTimeout(look, clock.until - Date.now())
  }

  /** Over, and the sound is back: unless another was asked for in that moment. */
  const back = () => {
    if (clock.phase !== 'black') {
      o.rest(false)
      o.media.off()
    }
    o.heard()
  }

  const look = () => {
    step()
    tell()
  }

  const step = () => {
    const now = Date.now()
    const s = o.engine.state
    const { on, force, everyScreen } = s.settings.eyes
    const near = on && eyeNear(clock)
    o.busy?.want(near && !clock.asked && !force)
    if (near && force) o.mute.warm()
    else if (clock.phase === 'count') o.mute.off()
    if (near && s.settings.eyes.video) o.media.warm()
    else if (clock.phase === 'count') o.media.cool()
    // Nobody can say it is safe to black the screen out, so the pet says it is time and that is all.
    if (near && !force && clock.phase === 'count' && clock.seen >= EYE.everyMs && now >= lookAway && o.busy?.blind() && o.hold() === null && !o.open()) {
      o.say({ phase: 'done', text: 'Eye break: look far away for 20 seconds' })
      // From the next look on.
      lookAway = now + EYE.restMs + TICK_MS
    }
    const desk = eyeDesk(s, now, o.device)
    const see: EyeLook = force
      ? eyeForced(now, on, gone())
      : {
          now,
          on,
          counts: desk.counts && !lock,
          rests: desk.rests || lock || now < lookAway,
          soon: desk.soon,
          idleMs: o.idle(),
          // Nobody can say whether you are in a call: nothing goes black, and the pet only says it is time.
          hold: o.hold() ?? (near ? (o.busy?.why() ?? (o.busy?.blind() ? 'checking' : null)) : null) ?? (o.open() ? 'Mayorly is open' : null),
        }
    seen = see
    const was = clock
    const [next, did] = eyeStep(clock, see)
    clock = next
    // Asked for again each second: a changed setting registers the shortcuts afresh.
    if (was.phase === 'black' && clock.phase === 'black') o.covers.escape(eyes().skipped !== 'never')
    if (did === 'lead') {
      log.info('[eyes]', force ? 'a break is due: black in 5 s, whatever is going on' : `a break is due after ${mins(was.seen)} min; waiting for a pause`)
      o.say({ phase: 'done', ...(force ? { text: 'Eye break in 5 seconds', immersive: true, must: true } : { text: 'Eye break at your next pause' }) })
      o.covers.warm(everyScreen)
    } else if (did === 'black') {
      log.info('[eyes]', 'black for 20 s')
      black()
    } else if (did === 'end') {
      log.info('[eyes]', 'over')
      // The sound first, or the chime that says so would not be heard. Unless another was asked for in that moment.
      o.mute.off(() => {
        if (clock.phase !== 'black') o.covers.hide(true)
        back()
      })
    } else if (did === 'cancel') {
      log.info('[eyes]', `${was.phase === 'black' ? 'ended early' : 'put off'}: ${!see.on ? 'turned off' : (see.hold ?? (see.rests ? 'a rest' : see.soon ? 'the block is about to end' : 'the desk stopped'))}`)
      if (was.phase === 'black') {
        o.mute.off(back)
        o.covers.hide(false)
      } else o.covers.close()
    }
  }

  const leave = (why: string) => {
    if (clock.phase !== 'black') return
    log.info('[eyes]', why)
    clock = eyeSkipped(clock, Date.now(), eyes().skipped)
    o.mute.off(back)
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
      const { on, force } = eyes()
      try {
        if (on && force && clock.phase !== 'black') writeFileSync(o.file, JSON.stringify({ at: clock.at, seen: clock.seen } satisfies EyeKept))
        else rmSync(o.file, { force: true })
      } catch (err) {
        // A full disk costs these 20 minutes, never a clean way out.
        log.warn('[eyes]', `how far the 20 minutes were could not be kept: ${err instanceof Error ? err.message : String(err)}`)
      }
      o.busy?.stop()
      o.mute.off()
      o.rest(false)
      o.media.off()
      o.media.cool()
      o.covers.close()
    },
    now() {
      if (clock.phase === 'black') return
      log.info('[eyes]', 'asked for: black for 20 s')
      clock = eyeNow(clock, Date.now())
      black()
      tell()
    },
    skip() {
      if (eyes().skipped !== 'never') leave('skipped')
    },
    lost: () => leave('ended early: the screens changed'),
    up: () => clock.phase === 'black',
    forced: () => clock.phase === 'black' && eyes().force,
    locked: (on) => void (lock = on),
    dark: (on) => void (darkAt = on ? Date.now() : null),
    says: () => {
      const { on, force, when } = eyes()
      const how = eyeSays(clock, { ...(seen ?? { counts: true, soon: false, hold: null }), on, force }, when)
      return on && force && o.mute.cannot() ? `${how} The sound could not be turned off in the last break, so it played on.` : how
    },
    ring,
  }
}
