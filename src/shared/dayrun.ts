import {
  agendaOf, clockText, comingDays, dayAt, dayEdges, dayPlace, dueText, entrySpentMs, lastDays, span, todayOf, tomorrowIn,
  type Action, type Entry, type Epoch, type MayorlyState,
} from '../core/index'
import { dayName, lengthSaid, loadOf, nextWeek, roomToday } from './flowview'

// Planning a day and closing it, one task at a time (pure): what each answer does, what a card says of its task, and what
// the day has come to at the end. The deck answers by key (deck/DayRun.tsx), the phone by a swipe (phone/ui/DayRun.tsx).

export type Run = 'plan' | 'close'
export type Answer = 'today' | 'tomorrow' | 'week' | 'leave' | 'done' | 'delete'

/** What an answer comes to, or null where it changes nothing: left as it is, or for today already. */
export function answered(s: MayorlyState, id: string, a: Answer, now: Epoch): Action | null {
  const tz = s.settings.calendar.tz
  const e = s.entries.find((x) => x.id === id && x.doneAt === null)
  if (!e || a === 'leave') return null
  if (a === 'done') return { type: 'entry/complete', id }
  if (a === 'delete') return { type: 'entry/delete', id }
  if (a === 'today' && ['today', 'earlier'].includes(dayPlace(e, now, dayEdges(now, tz)))) return null
  return { type: 'entry/batch', ids: [id], to: { day: a === 'today' ? dayAt(now, tz) : a === 'tomorrow' ? tomorrowIn(now, tz) : nextWeek(now, tz) } }
}

/** Why it is asked about: "Was due yesterday", "For Friday, Dec 26, and still open", "In the tray". */
export function whyAsked(s: MayorlyState, e: Entry, now: Epoch): { text: string; late: boolean } {
  const tz = s.settings.calendar.tz
  const place = dayPlace(e, now, dayEdges(now, tz))
  const text = place === 'late' ? `Was due ${dueText(e.due!, now, tz).text.replace(/^late, since /, '')}` : place === 'earlier' ? `For ${dayName(dayAt(e.notBefore!, tz), dayAt(now, tz))}, and still open`
    : place === 'today' ? 'For today' : e.due ? `Due ${dueText(e.due, now, tz).text}` : e.ledgerId === null ? 'In the tray' : 'No day yet'
  return { text, late: place === 'late' }
}

/** What stands under it: its estimate, the time in it so far, and how far its checklist is. */
export function cardFacts(s: MayorlyState, e: Entry, now: Epoch): { estimate: string; spent: string | null; steps: string | null } {
  const spent = entrySpentMs(s, e.id, now)
  const steps = e.subtasks ?? []
  return {
    estimate: e.estimateMin ? `${lengthSaid(e.estimateMin)} planned` : 'no estimate',
    spent: spent >= 60_000 ? span(spent) : null,
    steps: steps.length ? `${steps.filter((t) => t.done).length} of ${steps.length} steps` : null,
  }
}

/** What the day has become, before it begins. */
export function planned(s: MayorlyState, now: Epoch): { title: string; why: string; tasks: Entry[]; events: string[] } {
  const tz = s.settings.calendar.tz
  const t = todayOf(s, now)
  const tasks = [...t.late, ...t.today]
  const room = roomToday(s, now)
  const { min } = loadOf(s, tasks, now)
  return {
    title: tasks.length ? 'That is today.' : 'Nothing is set for today.',
    why: tasks.length ? `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}, about ${lengthSaid(min)}${room !== null && room > 0 && min > room ? `. ${lengthSaid(min - room)} more than your hours have left: what does not fit waits its turn` : ''}.` : 'The flow is there when you want it.',
    tasks, events: agendaOf(s, now).slice(0, 4).map((x) => `${x.allDay ? 'All day' : clockText(x.start, tz)} ${x.title}`),
  }
}

/** What the day was, and what tomorrow begins with. */
export function closed(s: MayorlyState, now: Epoch): { title: string; worked: string | null; done: Entry[]; tomorrow: string } {
  const tz = s.settings.calendar.tz
  const { start, end } = dayEdges(now, tz)
  const done = s.entries.filter((e) => e.doneAt !== null && e.doneAt >= start && e.doneAt < end)
  const ms = lastDays(s, now, 1)[0]?.focusMs ?? 0
  const day = tomorrowIn(now, tz)
  const next = comingDays(s, now).find((d) => d.day === day)?.tasks ?? []
  const first = agendaOf(s, end).find((x) => !x.allDay)
  return {
    title: done.length ? `${done.length} cleared today` : 'The day is closed.', worked: ms >= 60_000 ? `${span(ms)} at the desk.` : null, done,
    tomorrow: `Tomorrow: ${next.length ? `${next.length} ${next.length === 1 ? 'task' : 'tasks'}, ${next.slice(0, 2).map((e) => e.title).join(' and ')}${next.length > 2 ? ' among them' : ''}` : 'nothing set yet'}${first ? `. First at ${clockText(first.start, tz)}, ${first.title}` : ''}.`,
  }
}
