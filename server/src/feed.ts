import ical, { ICalAlarmType, ICalCalendarMethod, ICalEventStatus, ICalEventTransparency, type ICalAlarmData } from 'ical-generator'
import { DAY_LAST, wallClock } from '../../src/core/zone'
import { eventsIn } from '../../src/core/calevents'
import type { MayorlyState } from '../../src/core/model'

// The plan as a calendar Google can subscribe to. No rule of the product is worked out here: it
// reads the account's document as data, the planner's blocks, the events made in Mayorly, by the
// user or the clerk, and when an open task is due or asks to be thought of. Outside events came from
// Google and are not sent back. Every UID is stable (a block keeps its id across a move) and SEQUENCE
// is the reducer's, so a subscriber updates the entry in place instead of growing a duplicate.

interface Block { id: string; entryId: string; chunk: number; of: number; late: boolean; seq: number; start: number; end: number }
interface Entry { id: string; title: string; ledgerId: string | null; doneAt?: number | null; due?: number | null; remindAt?: number | null; offCalendar?: boolean }
interface Ledger { id: string; name?: string; code?: string }
interface Reminders { on?: boolean; eventMin?: number | null; dueMin?: number | null; plan?: boolean }
interface Doc { entries?: Entry[]; ledgers?: Ledger[]; calendar?: { blocks?: Block[]; events?: unknown[] }; settings?: { calendar?: { tz?: unknown }; reminders?: Reminders } }

/** Events that ended longer ago than this are left out; a feed is the plan, not the record. */
const KEEP_PAST_MS = 30 * 86_400_000
/** An event that comes back is told each time it comes, so far ahead; the feed is read again long before that is over. */
const AHEAD_MS = 400 * 86_400_000
/** How often a subscriber is asked to read again (Google follows its own clock anyway). */
const TTL_SECONDS = 15 * 60
const MIN = 60_000

/** A number, and one that is a moment there can be: a page of the document gone wrong costs its own event, not the feed. */
const num = (v: unknown): v is number => typeof v === 'number' && Math.abs(v) <= 8.64e15
const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '')
/** The zone the account's days are in; UTC where it says none, or one there is not. */
function zoneOf(tz: unknown): string {
  try {
    return typeof tz === 'string' && tz ? new Intl.DateTimeFormat('en-US', { timeZone: tz }).resolvedOptions().timeZone : 'UTC'
  } catch {
    return 'UTC'
  }
}

export function buildFeed(doc: unknown, now: Date): string {
  const d = (doc && typeof doc === 'object' ? doc : {}) as Doc
  const entries = new Map<string, Entry>()
  for (const e of Array.isArray(d.entries) ? d.entries : []) if (e && typeof e.id === 'string') entries.set(e.id, e)
  const ledgers = new Map<string, Ledger>()
  for (const l of Array.isArray(d.ledgers) ? d.ledgers : []) if (l && typeof l.id === 'string') ledgers.set(l.id, l)
  const floor = now.getTime() - KEEP_PAST_MS
  const tz = zoneOf(d.settings?.calendar?.tz)
  const rings: Reminders = d.settings?.reminders?.on ? d.settings.reminders : {}

  const cal = ical({
    name: 'Mayorly',
    prodId: { company: 'Mayorly', product: 'Mayorly', language: 'EN' },
    method: ICalCalendarMethod.PUBLISH,
    ttl: TTL_SECONDS,
  })

  /** "Ledger: Errands", or nothing where it has no name to say. */
  const ledgerLine = (e: Entry | undefined): string[] => {
    const l = e?.ledgerId ? ledgers.get(e.ledgerId) : undefined
    const name = str(l?.name, 120).trim() || str(l?.code, 12).trim()
    return name ? [`Ledger: ${name}`] : []
  }
  // A due with no time is the whole day: 23:59, as every box of the app writes it.
  const timed = (due: number) => wallClock(due, tz).minutes !== DAY_LAST
  /** "Fri, Jan 1, 5:00 PM": the day itself, never "tomorrow", since whoever reads it does so later. */
  const said = (t: number, time = true) => new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }).format(t).replace(/\u202f/g, ' ')
  const dueLine = (e: Entry | undefined): string[] => (e && num(e.due) ? [`Due ${said(e.due, timed(e.due))}.`] : [])
  /** The word before it, for a calendar that rings what it subscribes to (Google does not; Apple's asks). */
  const alarm = (at: number | null, title: string): ICalAlarmData[] => (at === null ? [] : [{ type: ICalAlarmType.display, trigger: new Date(at), description: title }])

  for (const b of Array.isArray(d.calendar?.blocks) ? d.calendar.blocks : []) {
    if (!b || typeof b.id !== 'string' || !num(b.start) || !num(b.end) || b.end <= b.start || b.end < floor) continue
    const entry = entries.get(b.entryId)
    const title = str(entry?.title) || 'Planned work'
    const part = num(b.of) && b.of > 1 ? ` (${b.chunk} of ${b.of})` : ''
    cal.createEvent({
      id: `${b.id}@mayorly`,
      start: new Date(b.start),
      end: new Date(b.end),
      summary: `${title}${part}`,
      description: ['Planned by Mayorly.', ...ledgerLine(entry), ...dueLine(entry), ...(b.late ? ['Ends after the due.'] : [])].join('\n'),
      sequence: num(b.seq) ? b.seq : 0,
      status: ICalEventStatus.TENTATIVE,
      stamp: now,
    })
  }

  // One that comes back as the app itself works it out, each time under its own id, those changed by themselves included.
  type Kept = MayorlyState['calendar']['events'][number]
  const events = (Array.isArray(d.calendar?.events) ? d.calendar.events : []).filter((x): x is Kept => {
    const e = x as Partial<Kept> | null
    return !!e && typeof e.id === 'string' && num(e.start) && num(e.end) && e.end > e.start
  }).map((e) => ({ ...e, entryId: e.entryId ?? null }))
  const until = now.getTime() + AHEAD_MS
  const seen = (some: Kept[]) => eventsIn({ calendar: { events: some }, settings: { calendar: { tz } } } as unknown as Pick<MayorlyState, 'calendar' | 'settings'>, floor, until)
  let comes: Kept[]
  try {
    comes = seen(events)
  } catch {
    // One that says how often in no way there is costs those that come back, not the feed.
    comes = seen(events.filter((e) => !e.repeat))
  }
  for (const ev of [...comes, ...events.filter((e) => e.start >= until && !e.repeat)]) {
    const by = ev.origin === 'clerk' ? 'Made by the Mayorly clerk.' : 'Made in Mayorly.'
    const note = str(ev.note, 2000)
    const title = str(ev.title, 200) || 'Event'
    // As the app rings it (core/reminders.ts): the event's own word, else the settings', which has one of its own for a task put at a time.
    const lead = ev.remindMin !== undefined ? ev.remindMin : ev.entryId ? (rings.plan ? 0 : null) : rings.eventMin
    cal.createEvent({
      id: `${ev.id}@mayorly`,
      start: new Date(ev.start),
      end: new Date(ev.end),
      summary: title,
      description: note ? `${note}\n\n${by}` : by,
      sequence: num(ev.seq) ? ev.seq : 0,
      status: ICalEventStatus.CONFIRMED,
      stamp: now,
      alarms: rings.on && num(lead) ? alarm(ev.start - lead * MIN, title) : [],
    })
  }

  // When a task is due, and one with no due when it asks to be thought of. It takes no time: a moment, or the day's own line
  // over the hours, and nobody is busy for it. The document counts no changes to a due, so its time is in the UID: one
  // that moved is another event, and no subscriber has to be told that this is the newer of the two.
  for (const e of entries.values()) {
    if (num(e.doneAt) || e.offCalendar) continue
    const due = num(e.due) ? e.due : null
    const remind = num(e.remindAt) ? e.remindAt : null
    const at = due ?? remind
    if (at === null || at < floor) continue
    const whole = due !== null && !timed(due)
    const title = str(e.title) || 'A task'
    const day = wallClock(at, tz)
    const rung = !rings.on ? null : remind ?? (due !== null && !whole && num(rings.dueMin) ? due - rings.dueMin * MIN : null)
    cal.createEvent({
      id: `${due === null ? 'remind' : 'due'}-${e.id}-${at}@mayorly`,
      start: whole ? new Date(Date.UTC(day.y, day.m - 1, day.d)) : new Date(at),
      allDay: whole,
      summary: `${due === null ? 'Reminder' : 'Due'}: ${title}`,
      description: ['Open in Mayorly.', ...ledgerLine(e), ...(due !== null && remind !== null ? [`Reminder: ${said(remind)}.`] : [])].join('\n'),
      sequence: 0,
      status: ICalEventStatus.CONFIRMED,
      transparency: ICalEventTransparency.TRANSPARENT,
      stamp: now,
      alarms: alarm(rung, title),
    })
  }

  return cal.toString()
}
