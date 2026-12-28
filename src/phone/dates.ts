import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { datesReader, NO_DATES, READ_EVERY_MS, type Dates, type DatesDeps, type DatesView } from '../shared/datesread'
import { remindersOf, type RemindersRead } from '../shared/import'
import { contactsAnswered } from './birthdays'
import type { PhoneEngine } from './engine'
import { deviceName, readJson, writeJson } from './platform'

// The calendars and the reminders this iPhone has itself, read by DatesPlugin.swift, which writes nothing there. The
// calendars are read as outside calendars, by the rules the Mac has as well (shared/datesread.ts): a while after the
// launch, back on screen, as iOS says that something changed in them, and as the Calendar tab opens, whose first opening
// asks iOS once Contacts have been asked for. The reminders are read once, when they are to be brought in (ui/MoveIn.tsx).
// What was ticked is in dates.json in the app's own folder, of this phone alone. The browser build has none of it.

/** A reading waits this long after the launch or coming back on screen, whose sync comes first. */
export const SETTLE_MS = 6_000
/** iOS says that something changed several times in a row. */
const CHANGED_MS = 2_000
const FEEDS_MS = 20_000

/** DatesPlugin.swift: only `ask` and `reminders` ever ask iOS, and only where it never was. */
interface DatesPlugin {
  status(): Promise<unknown>
  ask(): Promise<unknown>
  calendars(): Promise<unknown>
  read(o: { from: number; to: number; ids: string[] }): Promise<unknown>
  reminders(): Promise<unknown>
  openSettings(): Promise<unknown>
  addListener(name: 'changed', fn: () => void): Promise<PluginListenerHandle>
}

const Plugin = registerPlugin<DatesPlugin>('Dates')
const FILE = 'dates.json'

let shown: DatesView = NO_DATES
const subs = new Set<() => void>()
let reader: Dates | null = null
let pretend: { reminders(): Promise<RemindersRead> } | null = null
/** The Calendar tab is on the screen. */
let open = 0

export function useDates(): DatesView {
  return useSyncExternalStore((f) => {
    subs.add(f)
    return () => subs.delete(f)
  }, () => shown)
}

function begin(engine: PhoneEngine, from: Pick<DatesDeps, 'reader' | 'load' | 'save'>) {
  const it = datesReader({
    ...from, engine, name: deviceName, newId: () => crypto.randomUUID(),
    there: () => open > 0 && document.visibilityState === 'visible',
    show: (v) => {
      shown = v
      subs.forEach((f) => f())
    },
    log: (...a) => console.log(...a),
  })
  reader = it
  // One more or one less by another way in, here or on another device: it may be one this phone reads too.
  let feeds = engine.state.calendar.feeds
  engine.on((s) => {
    const was = feeds
    feeds = s.calendar.feeds
    if (was !== feeds && was.map((f) => f.id).join() !== feeds.map((f) => f.id).join()) it.soon('the outside calendars changed', FEEDS_MS)
  })
  return it
}

export async function startDates(engine: PhoneEngine): Promise<void> {
  if (reader) return
  if (engine.scratch) {
    // ?demo&dates, to look at the screens: made-up calendars, and nothing kept.
    const how = new URLSearchParams(location.search).get('dates')
    if (how === null) return
    const { pretendDates } = await import('../shared/datesdemo')
    const made = pretendDates(how === 'denied' || how === 'authorized' ? how : 'notDetermined', engine.state.settings.calendar.tz)
    pretend = made
    return void begin(engine, { reader: made, load: async () => null, save: async () => {} }).refresh('a demo')
  }
  if (!Capacitor.isPluginAvailable('Dates')) return
  const it = begin(engine, {
    reader: { status: () => Plugin.status(), ask: () => Plugin.ask(), calendars: () => Plugin.calendars(), read: (from, to, ids) => Plugin.read({ from, to, ids }) },
    load: () => readJson(FILE), save: (kept) => writeJson(FILE, kept),
  })
  it.soon('at launch', SETTLE_MS)
  setInterval(() => document.visibilityState === 'visible' && void it.refresh('by the clock'), READ_EVERY_MS)
  void Plugin.addListener('changed', () => it.soon('something changed in them', CHANGED_MS)).catch(() => {})
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) it.soon('back on screen', SETTLE_MS)
  }).catch(() => {})
}

/** The Calendar tab came up. Gives what to do as it goes. */
export function calendarShown(): () => void {
  open++
  if (reader && !pretend) void reader.shown(contactsAnswered())
  return () => void open--
}

export const allowCalendars = (): void => void reader?.ask('Allow in Settings')
export const tickCalendar = (key: string, on: boolean): void => void reader?.tick(key, on)
export const readCalendars = (on: boolean): void => void reader?.turn(on)
/** Settings came up: iOS may have been told something else since. */
export const lookAtCalendars = (): void => void reader?.status()
/** Mayorly's page in the iPhone's Settings, where both are turned back on. */
export const openDatesSettings = (): void => void Plugin.openSettings().catch(() => {})

/** Whether this device has Reminders to bring in. */
export const hasReminders = (): boolean => pretend !== null || Capacitor.isPluginAvailable('Dates')
export const appleReminders = (): Promise<RemindersRead> => pretend?.reminders() ?? remindersOf(() => Plugin.reminders())
