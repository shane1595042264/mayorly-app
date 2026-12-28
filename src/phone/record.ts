import { barsOf, chartOf, recordOf as recorded, stretchOf as stretchAt, type LedgerTime } from '@core/record'
import type { MayorlyState } from '@core/index'

// What the desk recorded, over a day, a week or a month, for the phone's page: time, tomatoes, coins and what was
// cleared, by ledger and by day, all of it counted by core/record.ts, as on a computer. The days are the phone's own,
// as on the Desk, and a week begins where the phone's calendar has it. No goal, no run of days.

export type Span = 'day' | 'week' | 'month'
export const SPANS: [Span, string][] = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']]

export interface Stretch { start: number; end: number; days: number[] }

const here = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The day, the week or the month `back` of them ago, with the day after it as its end, and each of its days. `first`: the weekday a week begins on, 0 for Sunday. */
export function stretchOf(span: Span, now: number, back = 0, first = 0): Stretch {
  const d = new Date(now)
  // Counted in days of the calendar, never in hours: a day the clocks change in has 23 of them, or 25.
  const at = span === 'month' ? new Date(d.getFullYear(), d.getMonth() - back, 1, 12) : new Date(d.getFullYear(), d.getMonth(), d.getDate() - back * (span === 'week' ? 7 : 1), 12)
  const x = stretchAt(span, at.getTime(), here(), first)
  return { start: x.from, end: x.to, days: span === 'day' ? [x.from] : barsOf(x, here()).map((b) => b.from) }
}

export interface Rec {
  focusMs: number
  tomatoes: number
  /** Earned at the desk; what the couch and the market took is not in it. */
  coins: number
  cleared: number
  /** Most time first; one with nothing but cleared tasks after them. Null is the tray and time on no ledger. */
  byLedger: Pick<LedgerTime, 'ledgerId' | 'focusMs' | 'cleared'>[]
  /** One for each day of the stretch. */
  days: { day: number; focusMs: number; cleared: number }[]
}

export function recordOf(s: MayorlyState, { start, end, days }: Stretch, now: number): Rec {
  const r = recorded(s, { from: start, to: end }, now)
  const bars = chartOf(s, days.map((from, i) => ({ span: 'day', from, to: days[i + 1] ?? end })), now)
  return {
    focusMs: r.focusMs, tomatoes: r.tomatoes, coins: r.earned, cleared: r.cleared.length,
    // One that only had coins in it is the computer's to list: here a row is time, or something done.
    byLedger: r.ledgers.filter((l) => l.focusMs || l.cleared),
    days: bars.map((b) => ({ day: b.from, focusMs: b.focusMs, cleared: r.cleared.filter((e) => e.doneAt! >= b.from && e.doneAt! < b.to).length })),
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
