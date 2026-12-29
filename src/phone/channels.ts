import { LocalNotifications, type LocalNotificationSchema } from '@capacitor/local-notifications'
import { android } from './android'

// MainActivity is exported for links. Only an action that came back with our own notification can change the desk.
const proof = () => {
  const key = 'mayorly.notification'
  const kept = localStorage.getItem(key)
  if (kept) return kept
  const id = crypto.randomUUID()
  localStorage.setItem(key, id)
  return id
}

// Scheduling the same Android id dismisses the delivered card and its buttons. Keep the
// original slot in the low digits so a plan can still replace its pending alarms after a restart.
const SLOTS = 2000
export const notificationId = (id: number, at: Date) => (Math.floor(at.getTime() / 1000) % 1_000_000) * SLOTS + id

export async function cancelHere(ids: number[]) {
  const all = android ? (await LocalNotifications.getPending()).notifications.map((n) => n.id).filter((id) => ids.includes(id % SLOTS)) : ids
  if (all.length) await LocalNotifications.cancel({ notifications: all.map((id) => ({ id })) })
}

export function forAndroid(n: LocalNotificationSchema, stamp: string): LocalNotificationSchema {
  const sound = n.sound?.replaceAll('-', '_')
  return {
    ...n, id: n.schedule?.at ? notificationId(n.id, n.schedule.at) : n.id,
    smallIcon: 'ic_status', isExactNotification: true,
    channelId: n.channelId ?? (sound?.replace(/\.wav$/, '') || 'reminders'),
    sound: sound === 'ring.wav' ? undefined : sound,
    ...(n.extra && { extra: { ...n.extra, stamp } }),
  }
}

export const ourAction = (extra: { stamp?: string }) => !android || extra.stamp === proof()

const grants = new Set<() => void>()
export const onGrant = (fn: () => void) => grants.add(fn)

let asking: Promise<boolean> | undefined
export async function allowedToRing(ask: boolean): Promise<boolean> {
  if (asking) return asking
  const { display } = await LocalNotifications.checkPermissions()
  if (display === 'granted') return true
  if (!ask || display === 'denied') return false
  return asking ??= LocalNotifications.requestPermissions().then((p) => {
    if (p.display === 'granted') grants.forEach((fn) => fn())
    return p.display === 'granted'
  }).finally(() => { asking = undefined })
}

export function scheduleHere(notifications: LocalNotificationSchema[]) {
  return LocalNotifications.schedule({ notifications: android ? notifications.map((n) => forAndroid(n, proof())) : notifications })
}
