import { LocalNotifications } from '@capacitor/local-notifications'
import { ringsAgain, type MayorlyState, type Ring } from '@core/index'
import { RING_IDS, ringAlarms, type Alarm } from './alarms'
import { answerEnd, endTypes, isEnd } from './ended'
import type { PhoneEngine } from './engine'
import { native } from './platform'
import { onAgain } from './pocket'
import { setAhead } from './ahead'
import { showCalendar, openTask, startTask } from './taskacts'

// Reminders on the iPhone: what rings is worked out from the account (core/reminders.ts), as on every device, and set as
// local notifications, since nothing of Mayorly runs while it is locked. A task's has three buttons; Done and later work
// from the lock screen, with Mayorly still closed.

const LATER_MS = 10 * 60_000
let set = ''
let turn = 0

/** The reminders follow the account: whatever was set before is replaced once they are others. */
async function schedule(s: MayorlyState): Promise<void> {
  const next = ringAlarms(s, Date.now())
  const key = JSON.stringify([next, s.pushes?.siri])
  if (key === set) return
  set = key
  if (!native) return setAhead('rings', next)
  const mine = ++turn
  try {
    await LocalNotifications.cancel({ notifications: RING_IDS.map((id) => ({ id })) })
    if (mine !== turn || !next.length) return
    if (!(await mayRing(next)) || mine !== turn) return
    await LocalNotifications.schedule({ notifications: next })
  } catch (err) {
    set = ''
    console.warn('[rings]', err instanceof Error ? err.message : String(err))
  }
}

/** iOS is asked for leave the first time somebody asked to be reminded, never for what the calendar alone would ring. */
async function mayRing(next: Alarm[]): Promise<boolean> {
  const p = await LocalNotifications.checkPermissions()
  if (p.display === 'granted') return true
  if (p.display === 'denied' || !next.some((a) => a.extra?.kind === 'remind')) return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

export function startRings(engine: PhoneEngine): void {
  const look = () => void schedule(engine.state)
  engine.on(look)
  setInterval(look, 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
  onAgain(() => {
    set = ''
    look()
  })
  look()
  if (!native) return
  void LocalNotifications.registerActionTypes({
    types: [{ id: 'task', actions: [{ id: 'start', title: 'Start', foreground: true }, { id: 'done', title: 'Done' }, { id: 'later', title: 'In 10 minutes' }] }, ...endTypes()],
  }).catch(() => {})
  void LocalNotifications.addListener('localNotificationActionPerformed', ({ actionId, notification }) => {
    const about = notification.extra as Alarm['extra'] | undefined
    if (!about) return
    answered(engine, actionId, about)
    // From the lock screen iOS gives a few seconds: what was done is sent there and then.
    if (document.visibilityState !== 'visible') engine.onForeground?.(false)
  })
}

/** What a tap on a reminder, or one of its buttons, does. */
export function answered(engine: Pick<PhoneEngine, 'state' | 'act' | 'dispatch'>, action: string, { kind, of, when }: NonNullable<Alarm['extra']>): void {
  if (isEnd({ kind })) return answerEnd(engine, action, { of, when })
  const e = of ? engine.state.entries.find((x) => x.id === of && x.doneAt === null) : undefined
  // Answered here, it rings again nowhere; that alone takes the desk from nobody.
  if (e && action !== 'later' && ringsAgain(engine.state, { kind: kind as Ring['kind'], of })) engine.dispatch({ type: 'entry/update', id: e.id, patch: { heard: Date.now() } })
  if (e && action === 'done') engine.act({ type: 'entry/complete', id: e.id })
  else if (e && action === 'later') engine.act({ type: 'entry/update', id: e.id, patch: { remindAt: Date.now() + LATER_MS } })
  else if (e && action === 'start') startTask(e.id)
  else if (e) openTask(e.id)
  else if (kind === 'event' || kind === 'day') showCalendar(when)
}
