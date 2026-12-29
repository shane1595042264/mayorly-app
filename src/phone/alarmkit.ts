import { android } from './android'
import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import type { Loud } from './alarms'
import { native, web } from './platform'

// A task's alarm on the iPhone (`alarm` in core/model.ts): from iOS 26 on any app may set one that rings through silent
// mode and a Focus, once the person allows it. AlarmPlugin.swift makes iOS's own list the one that is worked out here
// (alarms.ts, loudOf), whether Mayorly is open or closed, and answers its two buttons with no page running. iOS is asked
// only as somebody turns an alarm on. Where it may not, or cannot, the task rings as any reminder does, and its sheet says so.

/** `none`: an iPhone from before iOS 26, or a browser. */
export type AlarmLeave = 'none' | 'unasked' | 'refused' | 'allowed'
/** An alarm answered with no server in reach: which task's, when, and what the server was to be told (`ring` in shared/siri.ts). */
export interface AlarmAnswer { of: string; at: number; text: string }

export interface AlarmPlugin {
  state(): Promise<{ state?: unknown }>
  ask(): Promise<{ state?: unknown }>
  /** These are set and no others; one that iOS would not take is left to ring as a notification. */
  set(o: { alarms: Loud[] }): Promise<{ state?: unknown }>
  /** What was pressed that the account has not heard of; each is given once. */
  answers(): Promise<{ answers?: unknown }>
}

const LEAVES: readonly AlarmLeave[] = ['none', 'unasked', 'refused', 'allowed']
export const leaveOf = (x: unknown): AlarmLeave => (LEAVES.includes(x as AlarmLeave) ? (x as AlarmLeave) : 'none')
export const answersOf = (x: unknown): AlarmAnswer[] =>
  (Array.isArray(x) ? x : []).flatMap((a: Partial<AlarmAnswer> | null) => (a && typeof a.of === 'string' && typeof a.text === 'string' && Number.isFinite(a.at) ? [{ of: a.of, at: a.at!, text: a.text }] : []))

const Alarms = registerPlugin<AlarmPlugin>('Alarms')
/** This build has it: the iPhone app from the version that brought it. */
const available = (): boolean => native && Capacitor.isPluginAvailable('Alarms')

/** ?alarm=allowed in the preview shows what a phone says that was asked, and so on. */
const played = !native && !web && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('alarm') : null
let leave: AlarmLeave = leaveOf(played)
const subs = new Set<() => void>()
/** Told as iOS's answer is another one. */
export const onAlarmLeave = (fn: () => void): (() => void) => (subs.add(fn), () => void subs.delete(fn))
function put(next: AlarmLeave) {
  if (next === leave) return
  leave = next
  subs.forEach((f) => f())
}
/** iOS rings the alarms itself. */
export const loudOn = (): boolean => leave === 'allowed'
export const useAlarmLeave = (): AlarmLeave => useSyncExternalStore(onAlarmLeave, () => leave)

const quiet = (err: unknown) => console.warn('[alarm]', err instanceof Error ? err.message : String(err))

/** iOS is asked, unless it has answered before. */
export async function askAlarm(): Promise<void> {
  if (available()) put(leaveOf((await Alarms.ask().catch((err) => (quiet(err), { state: leave }))).state))
}

let set = ''
/** iOS's own list is this one. `anew`: the native part may have changed it since. */
export async function setLoud(alarms: Loud[], anew = false): Promise<void> {
  const key = JSON.stringify(alarms)
  if (!available() || (key === set && !anew)) return
  set = key
  try {
    put(leaveOf((await Alarms.set({ alarms })).state))
  } catch (err) {
    set = ''
    quiet(err)
  }
}

const look = async () => put(leaveOf((await Alarms.state().catch(() => ({ state: leave }))).state))

/** Before anything is set: what iOS says by now, and what was pressed meanwhile. */
export async function startAlarmKit(hear: (answers: AlarmAnswer[]) => void): Promise<void> {
  if (!available()) return
  const all = async () => {
    hear(answersOf((await Alarms.answers().catch(() => ({ answers: [] }))).answers))
    await look()
  }
  void CapApp.addListener('appStateChange', ({ isActive }) => void (isActive && all()))
  await all()
}

/** What a task's sheet says under the switch; nothing where the alarm is one. */
export const alarmWords = (is: AlarmLeave): string | null =>
  is === 'allowed' ? null
  : is === 'refused' ? 'Alarms are off for Mayorly in Settings, so it rings as a notification.'
  : is === 'unasked' ? 'It rings as a notification until iOS lets Mayorly set alarms.'
  : android ? 'It rings as a notification on the Alarms channel.'
  : native ? 'This iPhone is from before iOS 26: it rings as a notification.' : 'An iPhone with iOS 26 rings it through silent mode. Here it is a notification.'
