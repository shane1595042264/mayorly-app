import { powerMonitor, systemPreferences } from 'electron'
import { lockedNow } from './locked'

// How closely this computer is looked at. Mayorly runs all day, and with it a handful of small readers that go by a
// clock: League's port, the app watchers, who has the microphone. Each look is a few milliseconds, and each wakes the
// processor, all night too, behind a locked screen, for nobody. So whoever looks by a clock asks here how soon to look
// again: not at all while nobody can be there, at once when they are back, and seldom where nothing was touched for so
// long that what is looked for cannot have begun. What somebody at the computer would notice keeps its pace.

/** What the system tells: the screen locked or let go, sleep, the screens off (a Mac alone says that), the plug. */
export type Told = 'lock-screen' | 'unlock-screen' | 'suspend' | 'resume' | 'dark' | 'light' | 'on-ac' | 'on-battery'

export interface PaceSystem {
  on(what: Told, fn: () => void): void
  /** How long nothing was touched, in ms. */
  idle(): number
  /** Somebody is at the keys and the screen is not locked, as far as the system knows. */
  active(): boolean
  battery(): boolean
  /** Whether the screen is locked now, which the system tells only when it changes; null when nothing says. */
  locked(): Promise<boolean | null>
}

export interface Pace {
  /** Nobody can be there: the screen is locked or off, or the computer sleeps. */
  away(): boolean
  /** Nothing was touched for ten minutes, or five on a battery. Somebody watching a film is this as well. */
  still(): boolean
  battery(): boolean
  /**
   * Runs this now and then again and again, each time as long after the last as `every` says by then. Null: not until
   * something changes here, and then at once. Gives how to stop it.
   */
  poll(fn: () => void, every: () => number | null): () => void
  /** Has something run only while somebody can be there: begun now, ended once they were gone this long, begun again as they are back. Gives how to end it for good. */
  whileHere(begin: () => void, end: () => void, grace?: number): () => void
}

const MIN = 60_000
export const STILL_MS = { plugged: 10 * MIN, battery: 5 * MIN }
/** An unlock nobody told of: how often somebody at the keys is looked for, and how long after it was locked, whose own keys count at first. */
const LOST_MS = { every: 15_000, after: 2 * MIN }

export function makePace(system: () => PaceSystem, now: () => number = Date.now): Pace {
  let sys: PaceSystem | null = null
  const gone = new Set<'locked' | 'asleep' | 'dark'>()
  const heard = new Set<() => void>()
  let goneAt = 0
  let lost: ReturnType<typeof setInterval> | undefined

  const changed = (fn: () => void) => () => {
    const was = gone.size > 0
    fn()
    const is = gone.size > 0
    if (is && !was) {
      goneAt = now()
      lost = setInterval(() => {
        if (now() - goneAt > LOST_MS.after && sys!.active()) back()
      }, LOST_MS.every)
    }
    if (!is) clearInterval(lost)
    for (const f of [...heard]) f()
  }
  const back = changed(() => gone.clear())

  /** Listened to from the first question on. */
  const listen = (): PaceSystem => {
    if (sys) return sys
    const s = (sys = system())
    let told = false
    const on = (what: Told, fn: () => void) => s.on(what, changed(() => ((told = true), fn())))
    on('lock-screen', () => gone.add('locked'))
    on('unlock-screen', () => gone.delete('locked'))
    on('suspend', () => gone.add('asleep'))
    on('resume', () => gone.delete('asleep'))
    on('dark', () => gone.add('dark'))
    on('light', () => gone.delete('dark'))
    on('on-ac', () => {})
    on('on-battery', () => {})
    // An update installs itself at night: that start is behind a locked screen, and nothing tells of it.
    void s.locked().then((is) => {
      if (is && !told) changed(() => gone.add('locked'))()
    })
    return s
  }

  return {
    away: () => (listen(), gone.size > 0),
    still: () => {
      const s = listen()
      return s.idle() >= (s.battery() ? STILL_MS.battery : STILL_MS.plugged)
    },
    battery: () => listen().battery(),
    poll(fn, every) {
      listen()
      let timer: ReturnType<typeof setTimeout> | undefined
      const next = () => {
        clearTimeout(timer)
        const ms = every()
        timer = ms === null ? undefined : setTimeout(run, ms)
      }
      const run = () => {
        fn()
        if (heard.has(look)) next()
      }
      const look = () => (timer === undefined && every() !== null ? run() : next())
      heard.add(look)
      run()
      return () => {
        heard.delete(look)
        clearTimeout(timer)
      }
    },
    whileHere(begin, end, grace = 0) {
      listen()
      let runs = false
      let ends: ReturnType<typeof setTimeout> | undefined
      const stop = () => {
        ends = undefined
        runs = false
        end()
      }
      const look = () => {
        if (!gone.size) {
          clearTimeout(ends)
          ends = undefined
          if (!runs) {
            runs = true
            begin()
          }
        } else if (runs && !ends) {
          if (grace) ends = setTimeout(stop, grace)
          else stop()
        }
      }
      heard.add(look)
      look()
      return () => {
        heard.delete(look)
        clearTimeout(ends)
        if (runs) stop()
      }
    },
  }
}

/** This computer's. */
export const pace = makePace(() => ({
  on(what, fn) {
    if (what !== 'dark' && what !== 'light') powerMonitor.on(what as 'resume', fn)
    else if (process.platform === 'darwin') systemPreferences.subscribeWorkspaceNotification(what === 'dark' ? 'NSWorkspaceScreensDidSleepNotification' : 'NSWorkspaceScreensDidWakeNotification', fn)
  },
  idle: () => powerMonitor.getSystemIdleTime() * 1000,
  active: () => powerMonitor.getSystemIdleState(60) === 'active',
  battery: () => powerMonitor.isOnBatteryPower(),
  locked: lockedNow,
}))
