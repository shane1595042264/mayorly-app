import { helpersLine, type HelperId, type HelperState, type HelperView } from '../shared/helpers'
import { log } from './log'

// Every helper program in one list (shared/helpers.ts says what each does). One makes itself known as it is set up and
// says how it stands; when to start again after a fall, and when to give up, stays its own business, with its own
// reasons. What nobody did until 2026-12-28 is look at one again once it had given up: a reader that fell six times in a
// bad minute was gone until the next launch, for days, with nothing said. So each of those is tried again every half
// hour, as the computer wakes, and when somebody asks in Settings.

const AGAIN_MS = 30 * 60_000
/** One that ran this long is sound again: the next time it gives up is news. */
const STEADY_MS = 10 * 60_000

export interface Helper {
  runs(): void
  /** Nothing needs it now. */
  rests(): void
  /** It went, and will be started again by itself. */
  falls(why: string): void
  /** Once too often. */
  over(why: string): void
}

export interface Helpers {
  /** One makes itself known. `again` starts it, its falls forgotten, where it is needed. The same name again is the newer one's. */
  known(id: HelperId, again: () => void): Helper
  list(): HelperView[]
  onChange(fn: (all: HelperView[]) => void): void
  /** Those that were given up, or only that one, started again; `why` is for the log. */
  again(why: string, id?: HelperId): void
  /** Looks every minute whether one has rested long enough. Gives how to stop. */
  watch(): () => void
}

interface Known extends HelperView {
  again: () => void
  /** Since when it does not hold: kept through the tries that came to nothing. */
  bad: number | null
  /** When it was given up last, or tried again. */
  at: number
}

export function makeHelpers(): Helpers {
  const all = new Map<HelperId, Known>()
  const subs = new Set<(v: HelperView[]) => void>()
  const list = () => [...all.values()].map(({ id, state, since, why }) => ({ id, state, since, why }))
  const start = (h: Known, why: string) => {
    log.info('[helpers]', `${h.id} is started again: ${why}`)
    h.at = Date.now()
    h.again()
  }
  return {
    known(id, again) {
      const h: Known = { id, state: 'rests', since: Date.now(), why: null, again, bad: null, at: 0 }
      all.set(id, h)
      const is = (state: HelperState, why: string | null) => {
        // Another took its place, and this one is only on its way out.
        if (all.get(id) !== h) return
        const now = Date.now()
        const was = h.state
        if (was === 'runs' && (state === 'rests' || now - h.since >= STEADY_MS)) h.bad = null
        if (state === 'over') h.at = now
        else if (was === state) return void (h.why = why)
        h.state = state
        h.why = why
        h.since = state === 'over' ? (h.bad ??= now) : now
        if (state === 'over' && was !== 'over') log.warn('[helpers]', `${id} is given up for now: ${why}. All of them: ${helpersLine(list())}`)
        if ((state === 'over') !== (was === 'over')) for (const fn of subs) fn(list())
      }
      return { runs: () => is('runs', null), rests: () => is('rests', null), falls: (why) => is('falls', why), over: (why) => is('over', why) }
    },
    list,
    onChange: (fn) => void subs.add(fn),
    again(why, id) {
      for (const h of [...all.values()]) if (h.state === 'over' && (!id || h.id === id)) start(h, why)
    },
    watch() {
      const timer = setInterval(() => {
        for (const h of [...all.values()]) if (h.state === 'over' && Date.now() - h.at >= AGAIN_MS) start(h, 'half an hour has gone by')
      }, 60_000)
      timer.unref?.()
      return () => clearInterval(timer)
    },
  }
}

/** This computer's. */
export const helpers = makeHelpers()
