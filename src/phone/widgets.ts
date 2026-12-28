import { dayEdges, onDeskId, prefixClerk, todayOf, type Entry, type Id, type MayorlyState } from '@core/index'
import { COUCH_COLOR, taskColor } from '../shared/pulse'
import { timeLabel } from './calendar'
import { shownOf, titled, type Shown } from './course'
import { dueChip } from './tasks'

// What Mayorly shows on the iPhone outside its app: the home and lock screen widgets, and where a line shared from
// another app may go. Nothing of Mayorly runs there, so all of it is worked out ahead as moments, and kept where those
// parts can read it (shared.ts, Kept.swift). Pure.

/** A task in a widget. */
export interface WidgetTask {
  id: Id
  title: string
  color: string
  /** When: the time it is due today, or the time the calendar has it at. */
  at?: string
  /** From here on it is late. */
  due?: number
}
/** A day of tasks, from its first moment on. */
export interface WidgetDay {
  from: number
  tasks: WidgetTask[]
  /** How many there are beyond those. */
  more: number
}
/** Where a shared line may go: written in front of it, as somebody typing it would. */
export interface Place {
  prefix: string
  name: string
  color?: string
}
/** The file the widgets and the share sheet read (Shown.swift). */
export interface WidgetFile {
  v: 1
  desk: Shown | null
  days: WidgetDay[]
  places: Place[]
}

/** The most a widget has room for. */
const TASKS = 6
/** Today, and the days a phone may lie there without anybody opening Mayorly, as far as is known today. */
const DAYS = 3

/** What a day has on it, in the order Today shows it: late, for that day, then what the calendar has there. */
function dayOf(s: MayorlyState, now: number, from: number, off: Id | null): WidgetDay {
  const tz = s.settings.calendar.tz
  const { late, today, planned } = todayOf(s, now)
  const end = dayEdges(now, tz).end
  const one = (e: Entry, start?: number): WidgetTask => {
    const at = e.due && e.due < end ? dueChip(e.due, now, tz).text.replace(/^today ?/, '') : start === undefined ? '' : timeLabel(start, tz)
    return { id: e.id, title: titled(e.title), color: taskColor(s, e.id), ...(at ? { at } : {}), ...(e.due && e.due >= now && e.due < end ? { due: e.due } : {}) }
  }
  const all = [...[...late, ...today].map((e) => one(e)), ...planned.map(({ e, start }) => one(e, start))].filter((t) => t.id !== off)
  return { from, tasks: all.slice(0, TASKS), more: Math.max(0, all.length - TASKS) }
}

/** The places a shared line may go to. Only a ledger whose word in front of a line really files it there is offered. */
export function placesOf(s: MayorlyState): Place[] {
  const files = (word: string) => prefixClerk.file(`${word}: x`, s.ledgers)
  const ledgers = s.ledgers.flatMap((l): Place[] => {
    const prefix = [l.code, l.name].find((w) => files(w).ledgerId === l.id)
    return prefix ? [{ prefix, name: l.name, color: taskColor(s, null, l.id) }] : []
  })
  return [{ prefix: '', name: 'Tray' }, ...ledgers, ...(files('couch').leisure ? [{ prefix: 'couch', name: 'Couch', color: COUCH_COLOR }] : [])]
}

/**
 * Everything the widgets and the share sheet go by. The same account at two moments of one block gives the same file, so
 * it is written only when there is something new in it.
 */
export function widgetsOf(s: MayorlyState, now: number, device: string): WidgetFile {
  const shown = shownOf(s, now, device)?.show ?? null
  let desk = shown
  if (shown) {
    const { eye: _eye, ...rest } = shown
    // Paused, only what is left counts, and `start` would be another at every look.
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
