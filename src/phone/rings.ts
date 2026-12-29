import { android } from './android'
import { allowedToRing, cancelHere, ourAction, scheduleHere } from './channels'
import { LocalNotifications } from '@capacitor/local-notifications'
import { ringsAgain, type MayorlyState, type Ring } from '@core/index'
import { againAt, LATER_MS } from '../shared/siri'
import { loudOn, onAlarmLeave, setLoud, startAlarmKit, type AlarmAnswer } from './alarmkit'
import { loudOf, placeRings, RING_IDS, ringAlarms, type Alarm } from './alarms'
import { answerEnd, endTypes, isEnd } from './ended'
import type { PhoneEngine } from './engine'
import { deskBells } from './notify'
import { setPlaces, startPlaces } from './places'
import { native } from './platform'
import { onAgain } from './pocket'
import { setAhead } from './ahead'
import { showCalendar, openTask, startTask } from './taskacts'

// Reminders on the iPhone: what rings is worked out from the account (core/reminders.ts), as on every device, and set as
// local notifications, since nothing of Mayorly runs while it is locked. A task's has three buttons; Done and later work
// from the lock screen, with Mayorly still closed. A task's alarm is iOS's own where it lets Mayorly set one (alarmkit.ts),
// and then none of these; what rings at a place is watched for by iOS (places.ts).

let set = ''
let turn = 0

/** The reminders follow the account: whatever was set before is replaced once they are others. */
async function schedule(s: MayorlyState): Promise<void> {
  const now = Date.now()
  const loud = loudOn()
  const next = ringAlarms(s, now, loud, android)
  const places = android ? [] : placeRings(s, now, deskBells() + next.length)
  void setLoud(loud ? loudOf(s, now) : [], !set)
  void setPlaces(places, !set)
  const key = JSON.stringify([next, places.length > 0, s.pushes?.siri])
  if (key === set) return
  set = key
  if (!native) return setAhead('rings', next)
  const mine = ++turn
  try {
    await cancelHere(RING_IDS)
    if (mine !== turn || (!next.length && !places.length)) return
    if (!(await mayRing(places.length > 0 || next.some((a) => a.extra?.kind === 'remind'))) || mine !== turn || !next.length) return
    await scheduleHere(next)
  } catch (err) {
    set = ''
    console.warn('[rings]', err instanceof Error ? err.message : String(err))
  }
}

/** iOS is asked for leave the first time somebody `asked` to be reminded, at a time or a place, never for what the calendar alone would ring. */
async function mayRing(asked: boolean): Promise<boolean> {
  if (android) return allowedToRing(asked)
  const p = await LocalNotifications.checkPermissions()
  if (p.display === 'granted') return true
  if (p.display === 'denied' || !asked) return false
  return (await LocalNotifications.requestPermissions()).display === 'granted'
}

export function startRings(engine: PhoneEngine): void {
  // Not before it is known what iOS lets ring, and what was pressed meanwhile: an alarm put off with no server in reach would be taken away again.
  let ready = !native
  const look = () => void (ready && schedule(engine.state))
  engine.on(look)
  onAlarmLeave(look)
  setInterval(look, 60_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look())
  onAgain(() => {
    set = ''
    look()
  })
  void Promise.all([startAlarmKit((all) => all.forEach((a) => pressed(engine, a))), startPlaces()]).catch(() => {}).then(() => {
    ready = true
    look()
  })
  if (!native) return
  void LocalNotifications.registerActionTypes({
    types: [{ id: 'task', actions: [{ id: 'start', title: 'Start', foreground: true }, { id: 'done', title: 'Done' }, { id: 'later', title: 'In 10 minutes' }] }, ...endTypes()],
  }).catch(() => {})
  void LocalNotifications.addListener('localNotificationActionPerformed', ({ actionId, notification }) => {
    const about = notification.extra as Alarm['extra'] | undefined
    if (!about || !ourAction(notification.extra)) return
    answered(engine, actionId, about)
    // From the lock screen iOS gives a few seconds: what was done is sent there and then.
    if (document.visibilityState !== 'visible') engine.onForeground?.(false)
  })
}

/** An alarm was answered with nobody in reach, some time ago: as it was then, unless it has been given another time since. */
export function pressed(engine: Pick<PhoneEngine, 'state' | 'dispatch'>, { of, at, text }: AlarmAnswer): void {
  const e = engine.state.entries.find((x) => x.id === of && x.doneAt === null)
  if (!e || (e.remindAt ?? 0) > at) return
  const again = againAt(text, Date.now())
  engine.dispatch({ type: 'entry/update', id: of, patch: again ? { remindAt: again } : { heard: at } })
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
