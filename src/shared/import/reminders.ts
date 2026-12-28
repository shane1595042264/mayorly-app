import { cleanDay, cleanPlace } from '../../core/index'
import { datesReading, type DatesAccess } from '../dates'
import { realZone, ruleOf, shownIn } from './dates'
import type { ImportFile } from './index'
import { blankRow, titled, type Here, type Read, type Repeating, type Row, type Unread, type When } from './rows'

// Apple Reminders (pure): what the readers on a Mac (main/dates.swift) and an iPhone (DatesPlugin.swift) say of the open
// ones, read as any other app's tasks. What EventKit gives of a reminder is in both headers; a subtask is told of by itself,
// with nothing that says whose it is, and of flags, tags and pictures it says nothing at all.

/** What came of asking for them: a file as the import takes it, null when there is none; what the system said; what went wrong. */
export interface RemindersRead {
  access: DatesAccess
  file: ImportFile | null
  error: string | null
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const MIN = 60_000

function whenOf(v: unknown): When | null {
  const day = isObj(v) ? cleanDay(str(v.day)) : null
  if (!day) return null
  const { min, zone } = v as Obj
  return { day, min: num(min) && min >= 0 && min < 1440 ? min : null, zone: num(min) ? realZone(str(zone)) : null }
}

/** How often it comes back. EventKit has rules no task here has, and those are said in words. */
function repeatOf(rules: string[], due: When | null, today: string): Repeating | null {
  if (!rules.length) return null
  if (rules.length > 1 || /BYWEEKNO|BYYEARDAY|BYMONTH=\d+,/.test(rules[0])) return { words: 'on days of its own', as: null }
  return ruleOf(rules[0], due?.day ?? null, today)
}

/** So many minutes after a time on a clock, as that clock shows it. */
const later = (w: When, min: number): When => ({ ...shownIn(Date.parse(`${w.day}T00:00Z`) + ((w.min ?? 0) + min) * MIN, 'UTC'), zone: w.zone })

function rowOf(r: Obj, here: Here): Row | null {
  const { title, link } = titled(str(r.title))
  if (!title) return null
  const due = whenOf(r.due)
  const from = whenOf(r.start)
  const alarms = (Array.isArray(r.alarms) ? r.alarms : []).filter(isObj)
  // Those still to come before those that rang, the first of them first.
  const rings = alarms.flatMap((a): When[] => (num(a.at) ? [shownIn(a.at, here.tz)] : num(a.offset) && due && due.min !== null ? [later(due, Math.round(a.offset / 60))] : [])).sort((a, b) => Number(a.day < here.today) - Number(b.day < here.today) || (a.day < b.day ? -1 : a.day > b.day ? 1 : a.min! - b.min!))
  const at = alarms.map((a) => a.place).find(isObj)
  return {
    ...blankRow(title),
    notes: str(r.notes).trim(), due, notBefore: from && due && from.day < due.day ? { ...from, min: null, zone: null } : null,
    group: str(r.list).trim() || null,
    priority: num(r.priority) && r.priority > 0 ? (r.priority < 5 ? 'high' : r.priority === 5 ? 'medium' : 'low') : null,
    repeat: repeatOf((Array.isArray(r.rules) ? r.rules : []).map(str).filter(Boolean), due, here.today),
    link: str(r.url).trim() || link, key: str(r.id) || null, createdAt: num(r.created) ? shownIn(r.created, here.tz) : null,
    ...(rings.length ? { remindAt: rings[0] } : {}),
    ...(at ? { place: cleanPlace({ ...at, name: str(at.name).trim() || 'a place on the map' }) } : {}),
  }
}

/** The line of a reader, or null for what is none. */
export function readReminders(text: string, here: Here): Read | null {
  if (!/^\{[^{}[\]]*"reminders"\s*:\s*\[/.test(text)) return null
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObj(v) || typeof v.status !== 'string' || !Array.isArray(v.reminders)) return null
  const unread: Unread[] = []
  const rows = v.reminders.filter(isObj).flatMap((r) => {
    const row = rowOf(r, here)
    if (!row) unread.push({ line: 0, text: str(r.notes).slice(0, 120), why: 'It has no name' })
    return row ?? []
  })
  return { kind: 'reminders', rows, unread, left: ['flags', 'tags', 'pictures and which is a subtask of which'], ...(rows.length ? {} : { problem: 'There is nothing open in Reminders.' }) }
}

/** What a reader's word comes to, as the import takes it. `ask` puts the system's question where it was never answered. */
export async function remindersOf(ask: () => Promise<unknown>): Promise<RemindersRead> {
  try {
    const said = await ask()
    const r = datesReading(said, 'UTC')
    if (!r) return { access: 'unknown', file: null, error: 'it did not answer' }
    const list = (said as { reminders?: unknown }).reminders
    if (r.access !== 'authorized' || r.error || !Array.isArray(list)) return { access: r.access, file: null, error: r.error ?? null }
    return { access: r.access, file: list.length ? { name: 'Apple Reminders', text: JSON.stringify(said) } : null, error: null }
  } catch (err) {
    return { access: 'unknown', file: null, error: err instanceof Error ? err.message : String(err) }
  }
}

/** What is said when nothing came of asking: null where there is something to look at. */
export function remindersWord(r: RemindersRead, on: 'Mac' | 'iPhone'): string | null {
  if (r.file) return null
  if (r.error) return `Reminders could not be read: ${r.error}`
  if (r.access === 'denied' || r.access === 'writeOnly') return on === 'Mac' ? 'macOS does not let Mayorly read Reminders. Allow it in System Settings, Privacy & Security, Reminders.' : 'iOS does not let Mayorly read Reminders. Allow it in Settings, Privacy & Security, Reminders.'
  if (r.access === 'restricted') return `This ${on} does not let any app read Reminders.`
  if (r.access !== 'authorized') return `${on === 'Mac' ? 'macOS' : 'iOS'} had no answer from you, so nothing was read.`
  return 'There is nothing open in Reminders.'
}
