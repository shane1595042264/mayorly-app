import { coinsBetween, focusBetween } from '@core/logindex'
import { startOfDay, tomatoesOf, type Id, type MayorlyState } from '@core/index'

// What the desk recorded, over a day, a week or a month: time, tomatoes, coins and what was cleared, by ledger and by
// day. Read from the log alone, nothing kept and nothing compared: no goal, no run of days. The days are the phone's
// own, as on the Desk, and a week begins on Sunday, as the phone's calendar has it, unless told of another day.

export type Span = 'day' | 'week' | 'month'
export const SPANS: [Span, string][] = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']]

export interface Stretch { start: number; end: number; days: number[] }

/** The day, the week or the month `back` of them ago, with the day after it as its end, and each of its days. `first`: the weekday a week begins on, 0 for Sunday. */
export function stretchOf(span: Span, now: number, back = 0, first = 0): Stretch {
  const d = new Date(startOfDay(now))
  const at = (y: number, m: number, day: number) => new Date(y, m, day).getTime()
  const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()]
  // Counted in days of the calendar, never in hours: a day the clocks change in has 23 of them, or 25.
  const [start, count] = span === 'day' ? [new Date(y, m, day - back), 1]
    : span === 'week' ? [new Date(y, m, day - ((d.getDay() - first + 7) % 7) - back * 7), 7]
      : [new Date(y, m - back, 1), new Date(y, m - back + 1, 0).getDate()]
  const days = Array.from({ length: count + 1 }, (_, i) => at(start.getFullYear(), start.getMonth(), start.getDate() + i))
  return { start: days[0], end: days[count], days: days.slice(0, count) }
}

export interface Rec {
  focusMs: number
  tomatoes: number
  /** Earned at the desk; what the couch and the market took is not in it. */
  coins: number
  cleared: number
  /** Most time first; one with nothing but cleared tasks after them. Null is the tray and time on no ledger. */
  byLedger: { ledgerId: Id | null; focusMs: number; cleared: number }[]
  /** One for each day of the stretch. */
  days: { day: number; focusMs: number; cleared: number }[]
}

export function recordOf(s: MayorlyState, { start, end, days }: Stretch, now: number): Rec {
  const by = new Map<Id | null, { focusMs: number; cleared: number }>()
  const of = (id: Id | null) => by.get(id) ?? by.set(id, { focusMs: 0, cleared: 0 }).get(id)!
  const each = days.map((day) => ({ day, focusMs: 0, cleared: 0 }))
  const dayEnd = (i: number) => days[i + 1] ?? end
  let focusMs = 0
  for (const seg of focusBetween(s, start, end)) {
    const to = seg.end ?? now
    for (let i = 0; i < each.length; i++) {
      const ms = Math.min(to, dayEnd(i)) - Math.max(seg.start, days[i])
      if (ms <= 0) continue
      focusMs += ms
      each[i].focusMs += ms
      of(seg.ledgerId).focusMs += ms
    }
  }
  let cleared = 0
  for (const e of s.entries) {
    if (e.doneAt === null || e.doneAt < start || e.doneAt >= end) continue
    cleared++
    of(e.ledgerId).cleared++
    const i = each.findIndex((_, n) => e.doneAt! < dayEnd(n))
    if (i >= 0) each[i].cleared++
  }
  const coins = coinsBetween(s, start, end)
  return {
    focusMs, cleared,
    tomatoes: coins.reduce((n, t) => n + tomatoesOf(t), 0),
    coins: coins.reduce((n, t) => n + (t.reason === 'harvest' || t.reason === 'tomato' ? Math.max(0, t.amount) : 0), 0),
    byLedger: [...by].map(([ledgerId, x]) => ({ ledgerId, ...x })).sort((a, b) => b.focusMs - a.focusMs || b.cleared - a.cleared),
    days: each,
  }
}

const say = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o).format(t)

/** "Today", "This week", "Dec 13 to Dec 19", "November 2026": which one is looked at. */
export function stretchSaid(span: Span, { start, days }: Stretch, back: number): string {
  if (span === 'month') return say(start, { month: 'long', year: 'numeric' })
  if (span === 'day') return back === 0 ? 'Today' : back === 1 ? 'Yesterday' : say(start, { weekday: 'long', month: 'short', day: 'numeric' })
  const day = (t: number) => say(t, { month: 'short', day: 'numeric' })
  return back === 0 ? 'This week' : `${day(start)} to ${day(days[days.length - 1])}`
}

/** What stands under a day's bar: its letter in a week, and in a month every seventh day's number. */
export const dayInitial = (span: Span, day: number, i: number): string => (span === 'week' ? say(day, { weekday: 'narrow' }) : i % 7 === 0 ? String(i + 1) : '')
