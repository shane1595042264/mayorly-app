import { dayEdges, findTasks, onDeskId, prefixClerk, todayOf, type Entry, type MayorlyState } from '../core/index'
import { DAY_MIN, timeLabel, wallMinutes } from '../shared/daylayout'
import { COUCH_COLOR, taskColor } from '../shared/pulse'
import { alarmsOf, EYE_IDS, IDS, loudOf, placeRings, RING_IDS, ringAlarms, type Alarm, type Loud, type PlaceRing } from './alarms'
import { shownOf, titled, type Shown } from './course'

// What the iPhone rings and shows of Mayorly outside its app, for the server, which works it out while the app is closed
// (server/src/pocket.ts): the notifications as the page sets them, the widgets' file as widgets.ts has it, and the open
// tasks as the phone's own search has them.
// The server bundles this, so no import here has an alias; widgets.ts and what it goes by have some. What the two make is
// held to be the same by outside.test.ts. Pure.

/** A task in a widget, a day of them, a place for a shared line and all of it together: as in widgets.ts, which says what each is. */
export interface WidgetTask { id: string; title: string; color: string; at?: string; due?: number }
export interface WidgetDay { from: number; tasks: WidgetTask[]; more: number }
export interface Place { prefix: string; name: string; color?: string }
export interface WidgetFile { v: 1; desk: Shown | null; days: WidgetDay[]; places: Place[] }

/** The most a widget has room for, and the days that are worked out ahead: as in widgets.ts. */
const TASKS = 6
const DAYS = 3

/** The time a task is due today, late, or nothing for a day with no time said. */
const dueSaid = (due: number, now: number, tz: string): string => (due < now ? 'late' : wallMinutes(due, tz) === DAY_MIN - 1 ? '' : timeLabel(due, tz))

function dayOf(s: MayorlyState, now: number, from: number, off: string | null): WidgetDay {
  const tz = s.settings.calendar.tz
  const { late, today, planned } = todayOf(s, now)
  const end = dayEdges(now, tz).end
  const one = (e: Entry, start?: number): WidgetTask => {
    const at = e.due && e.due < end ? dueSaid(e.due, now, tz) : start === undefined ? '' : timeLabel(start, tz)
    return { id: e.id, title: titled(e.title), color: taskColor(s, e.id), ...(at ? { at } : {}), ...(e.due && e.due >= now && e.due < end ? { due: e.due } : {}) }
  }
  const all = [...[...late, ...today].map((e) => one(e)), ...planned.map(({ e, start }) => one(e, start))].filter((t) => t.id !== off)
  return { from, tasks: all.slice(0, TASKS), more: Math.max(0, all.length - TASKS) }
}

function placesOf(s: MayorlyState): Place[] {
  const files = (word: string) => prefixClerk.file(`${word}: x`, s.ledgers)
  const ledgers = s.ledgers.flatMap((l): Place[] => {
    const prefix = [l.code, l.name].find((w) => files(w).ledgerId === l.id)
    return prefix ? [{ prefix, name: l.name, color: taskColor(s, null, l.id) }] : []
  })
  return [{ prefix: '', name: 'Tray' }, ...ledgers, ...(files('couch').leisure ? [{ prefix: 'couch', name: 'Couch', color: COUCH_COLOR }] : [])]
}

/** What the widgets and the share sheet go by (Shown.swift). */
export function widgetFile(s: MayorlyState, now: number, device: string): WidgetFile {
  let desk = shownOf(s, now, device)?.show ?? null
  if (desk) {
    const { eye: _eye, ...rest } = desk
    desk = rest.paused ? { ...rest, start: 0, end: rest.end === undefined ? undefined : rest.end - rest.start } : { ...rest, left: 0 }
  }
  const days: WidgetDay[] = []
  let at = now
  for (let i = 0; i < DAYS; i++) {
    const { start, end } = dayEdges(at, s.settings.calendar.tz)
    days.push(dayOf(s, at, start, i ? null : onDeskId(s)))
    at = end
  }
  return { v: 1, desk, days, places: placesOf(s) }
}

/** An open task in the phone's own search (Found.swift). */
export interface FoundTask {
  id: string
  title: string
  /** Its ledger's name, or the tray. */
  place: string
}
/** The phone's search is asked for a word at a time: past this many nobody would miss one, and each is sent anew as they change. */
export const FOUND_MOST = 400

/** Every open task by its title, the ones used last first, so that what falls off the end is what nobody asks for. */
export const foundOf = (s: MayorlyState): FoundTask[] => {
  const name = new Map(s.ledgers.map((l) => [l.id, l.name]))
  return findTasks(s, '', FOUND_MOST * 2).flatMap((f) => (f.kind === 'entry' ? [{ id: f.entry.id, title: titled(f.entry.title), place: name.get(f.entry.ledgerId ?? '') ?? 'Tray' }] : [])).slice(0, FOUND_MOST)
}

/** One that rings, as the page sets it (Alarm in alarms.ts), in words that go over a wire. */
export interface Bell {
  id: number
  title: string
  body: string
  at: number
  sound: string
  thread?: string
  /** The buttons it has, and what they are about (rings.ts). */
  action?: string
  extra?: { kind: string; of?: string; when: number }
}
const bell = ({ id, title, body, schedule, sound, threadIdentifier: thread, actionTypeId: action, extra: about }: Alarm): Bell => ({
  id, title, body, at: schedule.at.getTime(), sound, ...(thread ? { thread } : {}), ...(action ? { action } : {}),
  ...(about ? { extra: { kind: about.kind, when: about.when, ...(about.of ? { of: about.of } : {}) } } : {}),
})

/** What this phone's app can do by itself besides notifications, as its page wrote it down (siriFile in shared/siri.ts); one from before says neither. */
export interface Can {
  /** iOS lets it set alarms (alarmkit.ts). */
  loud?: boolean
  /** It has iOS watch places (places.ts). */
  places?: boolean
}
/** `loud` and `places` are there for a phone that can: the alarms and the places to be set, and all others of either go. */
export interface Rings { clear: number[]; alarms: Bell[]; loud?: Loud[]; places?: PlaceRing[] }

/** All that rings on a phone for the desk, the eyes and the reminders: every one of `clear` goes, and these are set. `forced`: its force mode has the eye breaks. */
export function ringOf(s: MayorlyState, now: number, device: string, forced = false, can: Can = {}): Rings {
  const alarms = [...alarmsOf(s, now, device, null, forced).notifications, ...ringAlarms(s, now, can.loud)].map(bell)
  return { clear: [...IDS, ...EYE_IDS, ...RING_IDS], alarms, ...(can.loud ? { loud: loudOf(s, now) } : {}), ...(can.places ? { places: placeRings(s, now, alarms.length) } : {}) }
}
