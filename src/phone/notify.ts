import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import { awaySince, ownTimers, timersOf, unheld, type MayorlyState } from '@core/index'
import { EYE, eyeBreaks, eyeRun } from '../shared/eyes'
import { ahead } from './endings'
import type { PhoneEngine } from './engine'
import { native } from './platform'

// The phone rings at every block end while it sits locked. The app cannot run then, so the
// endings are worked out ahead: the same reducer is run forward from now, tick by tick at each
// block's end, the way the desk will really go (auto-start, rests, rounds, a sitting that ends),
// and each ending becomes a local notification with its chime. The eye breaks in between (eyes.ts)
// are two more each: look away, look back. Any change to the desk replaces the lot. A desk
// that runs on another computer rings there, not here, unless that computer is closed or locked with
// its timer left going: then nothing rings there, and this phone, once it has heard, does.

const IDS = Array.from({ length: 12 }, (_, i) => 1001 + i)
/** iOS keeps 64 notifications waiting for an app: 12 block ends and 20 breaks of two are 52. */
const EYES_MAX = 20
const EYE_IDS = Array.from({ length: EYES_MAX * 2 }, (_, i) => 1101 + i)
/** How far ahead a block with no end of its own has breaks: a phone nobody picks up again goes quiet. */
const OPEN_MS = 2 * 3_600_000
/** Such a block is planned again this long after, while Mayorly is in front or as it comes there. */
const RENEW_MS = 30 * 60_000

/** What this phone has worked out of its desk: it stands until the desk's course changes. */
export interface Plan {
  key: string
  at: number
  /** It runs into a block with no end of its own, so it is looked at again. */
  open: boolean
  /** The eye breaks, in the order of their ids: those to come, and one that came while it may still wait for a sheet. */
  breaks: number[]
  /** The eye break before these; null while nobody knows of one. */
  last: number | null
}
export const NO_PLAN: Plan = { key: '', at: 0, open: false, breaks: [], last: null }

/** Everything what will ring hangs on: the same, and the alarms already set still stand. A sync may bring focus done elsewhere, which the breaks count as well. */
export function courseOf(s: MayorlyState, device: string): string {
  const d = s.desk
  const here = !d.device || d.device.id === device
  return JSON.stringify([d.status, d.block, d.runStartedAt, d.bankMs, d.plan?.step, d.plan?.round, here, d.heldAt, d.away, ownTimers(s), timersOf(s), s.chores, s.settings.eyes.on && eyeRun(s, [])])
}

/** The plan that follows, with what will ring by it; null while the one there is stands. The desk is run forward for it, which takes a tenth of a second on a full save. */
export function planned(was: Plan, s: MayorlyState, now: number, device: string): (Plan & { notifications: LocalNotificationSchema[] }) | null {
  const key = courseOf(s, device)
  if (key === was.key && !(was.open && now - was.at >= RENEW_MS)) return null
  const last = was.breaks.findLast((t) => t <= now) ?? was.last
  return { key, at: now, last, ...alarmsOf(s, now, device, last) }
}

/** What will ring from now on, as this desk will go: pure, so it can be tested. `last`: the eye break before. */
export function alarmsOf(s: MayorlyState, now: number, device: string, last: number | null = null): Pick<Plan, 'open' | 'breaks'> & { notifications: LocalNotificationSchema[] } {
  const none = { notifications: [], breaks: [], open: false }
  const here = !s.desk.device || s.desk.device.id === device
  if (s.desk.heldAt !== null && awaySince(s.desk) !== null) s = unheld(s)
  else if (!here) return none
  if (s.desk.status !== 'running' || s.desk.heldAt !== null) return none
  const { ends, blocks } = ahead(s, now, device)
  const open = blocks.at(-1)?.end === null
  // The breaks stop with the last block end that rings, so a timer left running overnight does not ping through it.
  const until = Math.max(ends.at(-1)?.at ?? now, open ? now + OPEN_MS : 0)
  // A closed computer's block ends ring here; nobody is at its screen.
  const eyes = here && s.settings.eyes.on ? eyeBreaks(eyeRun(s, blocks), last, now - EYE.sheetMs, until, EYES_MAX) : []
  const at = (t: number) => ({ at: new Date(t), allowWhileIdle: true })
  return {
    open,
    breaks: eyes,
    notifications: [
      ...ends.map((e, i): LocalNotificationSchema => ({
        id: IDS[i],
        title: e.title,
        body: e.body,
        schedule: at(e.at),
        // A chime from the app (scripts/phone-chimes.mjs): up when focus or the couch ends, down
        // when a rest is over. Time sensitive, so a block end comes through a Focus mode.
        sound: e.ended === 'rest' ? 'rest-over.wav' : 'focus-done.wav',
        interruptionLevel: 'timeSensitive',
      })),
      // With Mayorly in front the screen goes black instead, so neither shows there. An install from
      // before these two chimes plays the iPhone's own sound.
      ...eyes.flatMap((t, i): LocalNotificationSchema[] => {
        if (t + EYE.restMs <= now) return []
        const both = { threadIdentifier: 'eyes', foreground: false, interruptionLevel: 'timeSensitive' as const }
        return [
          ...(t > now ? [{ ...both, id: EYE_IDS[i * 2], title: 'Eye break', body: 'Look at something 20 feet away for 20 seconds.', schedule: at(t), sound: 'eyes-away.wav' }] : []),
          { ...both, id: EYE_IDS[i * 2 + 1], title: 'Eye break over', body: 'Your eyes have had their 20 seconds.', schedule: at(t + EYE.restMs), sound: 'eyes-back.wav' },
        ]
      }),
    ],
  }
}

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
/** The one being set: the desk may move again while iOS answers, and then only the last counts. */
let turn = 0
let asked = false

/** The eye breaks around now, soonest first, for the black screen (eyes.ts). */
export const eyesAhead = (): number[] => plan.breaks
/** The last of them that has come, which the ring counts on from; null while nobody knows of one. */
export const lastEyes = (now: number): number | null => plan.breaks.findLast((t) => t <= now) ?? plan.last

/** The alarms follow the desk. A block with no end of its own is looked at again every minute, and as Mayorly comes to the front. */
export function startAlarms(engine: PhoneEngine): void {
  plan = { ...NO_PLAN, last: lastKept(localStorage.getItem(KEPT), Date.now()) }
  const look = () => void scheduleAlarms(engine.state, engine.deviceId)
  engine.on(look)
  setInterval(look, 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
  look()
}

/** Replace the scheduled alarms when the desk's course changed. Cheap to call on every state. */
async function scheduleAlarms(s: MayorlyState, device: string): Promise<void> {
  const next = planned(plan, s, Date.now(), device)
  if (!next) return
  plan = next
  localStorage.setItem(KEPT, JSON.stringify([...(plan.last === null ? [] : [plan.last]), ...plan.breaks]))
  if (!native) return
  const mine = ++turn
  try {
    await LocalNotifications.cancel({ notifications: [...IDS, ...EYE_IDS].map((id) => ({ id })) })
    if (mine !== turn || !next.notifications.length) return
    if (!asked) {
      asked = true
      const p = await LocalNotifications.checkPermissions()
      if (p.display !== 'granted') await LocalNotifications.requestPermissions()
      if (mine !== turn) return
    }
    await LocalNotifications.schedule({ notifications: next.notifications })
  } catch (err) {
    console.warn('[notify]', err instanceof Error ? err.message : String(err))
  }
}

/** An eye break skipped, or never seen: nothing says it is over. */
export async function quietEyes(at: number): Promise<void> {
  const i = plan.breaks.indexOf(at)
  if (!native || i < 0) return
  await LocalNotifications.cancel({ notifications: [{ id: EYE_IDS[i * 2 + 1] }] }).catch(() => {})
}
