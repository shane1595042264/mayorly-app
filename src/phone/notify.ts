import { android } from './android'
import { allowedToRing, cancelHere, scheduleHere } from './channels'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { MayorlyState } from '@core/index'
import { EYE_IDS, IDS, NO_PLAN, planned } from './alarms'
import type { PhoneEngine } from './engine'
import { forced, onForce } from './force'
import { native } from './platform'
import { onAgain } from './pocket'
import { setAhead } from './ahead'

// The phone rings at every block end while it sits locked. The app cannot run then, so what will ring is worked out
// ahead (alarms.ts) and set here as local notifications. Any change to the desk replaces the lot.

/** Where the breaks planned last are kept: a Mayorly opened again counts on from the last of them that has come. */
const KEPT = 'mayorly.eyes'
export const lastKept = (kept: string | null, now: number): number | null => {
  try {
    const all: unknown = JSON.parse(kept ?? '[]')
    return Array.isArray(all) ? all.findLast((t): t is number => typeof t === 'number' && t <= now) ?? null : null
  } catch {
    return null
  }
}

let plan = NO_PLAN
/** How many notifications of the desk and the eyes wait: the places have what is left of iOS's room (alarms.ts). */
let bells = 0
export const deskBells = (): number => bells
/** The one being set: the desk may move again while iOS answers, and then only the last counts. */
let turn = 0
let asked = false

/** The eye breaks around now, soonest first, for the black screen (eyes.ts). */
export const eyesAhead = (): number[] => plan.breaks
/** The last of them that has come, which the ring counts on from; null while nobody knows of one. */
export const lastEyes = (now: number): number | null => plan.breaks.findLast((t) => t <= now) ?? plan.last

/** The alarms follow the desk. A block with no end of its own is looked at again every minute, and as Mayorly comes to the front. */
export function startAlarms(engine: PhoneEngine): void {
  if (!engine.scratch) {
    try {
      plan = { ...NO_PLAN, last: lastKept(localStorage.getItem(KEPT), Date.now()) }
    } catch {
      // Storage refused: counted from the log alone.
    }
  }
  const look = () => void scheduleAlarms(engine.state, engine.deviceId, !engine.scratch)
  engine.on(look)
  onForce(look)
  // Set by the native part while this page was closed: all of them once more.
  onAgain(() => {
    plan = { ...plan, key: '' }
    look()
  })
  setInterval(look, 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
  look()
}

/** Replace the scheduled alarms when the desk's course changed. Cheap to call on every state. `keep`: a real save, not a demo. */
async function scheduleAlarms(s: MayorlyState, device: string, keep: boolean): Promise<void> {
  const next = planned(plan, s, Date.now(), device, forced(Date.now()) !== null)
  if (!next) return
  plan = next
  bells = next.notifications.length
  try {
    if (keep) localStorage.setItem(KEPT, JSON.stringify([...(plan.last === null ? [] : [plan.last]), ...plan.breaks]))
  } catch {
    // Storage refused: the alarms are set all the same.
  }
  if (!native) return setAhead('desk', next.notifications)
  const mine = ++turn
  try {
    await cancelHere([...IDS, ...EYE_IDS])
    if (mine !== turn || !next.notifications.length) return
    if (android) {
      const granted = await allowedToRing(!asked)
      asked = true
      if (!granted || mine !== turn) return
    } else if (!asked) {
      asked = true
      const p = await LocalNotifications.checkPermissions()
      if (p.display !== 'granted') await LocalNotifications.requestPermissions()
      if (mine !== turn) return
    }
    await scheduleHere(next.notifications)
  } catch (err) {
    console.warn('[notify]', err instanceof Error ? err.message : String(err))
  }
}

/** An eye break skipped, or never seen: nothing says it is over. */
export async function quietEyes(at: number): Promise<void> {
  const i = plan.breaks.indexOf(at)
  if (!native || i < 0) return
  await cancelHere([EYE_IDS[i * 2 + 1]]).catch(() => {})
}
