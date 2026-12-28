import { describe, expect, it } from 'vitest'
import {
  barsOf, chartOf, dayStats, emptyState, lookBack, recordOf, startOfDay, stretchBeside, stretchOf, stretchSaid, tookOf, tookSaid, usualLength, waitsSaid,
  type Entry, type Ledger, type MayorlyState, type Segment,
} from './index'
import { years } from './scale.fixture'

const TZ = 'America/Chicago'
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** A moment by the clock of the zone: summer time there is five hours behind, winter time six. */
const at = (day: string, time = '12:00', off = '-05:00') => Date.parse(`${day}T${time}:00${off}`)
const NOW = at('2026-10-09', '09:30')

const ledger = (id: string, name: string, code: string): Ledger => ({ id, name, code, criterion: '', glyph: 'book', handWritten: true, createdAt: 0 })
const entry = (id: string, more: Partial<Entry> = {}): Entry => ({ id, title: id, ledgerId: 'legal', estimateMin: null, order: 0, createdAt: NOW - DAY, doneAt: null, tomatoes: 0, ...more })
const blank = (): MayorlyState => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  s.ledgers = [ledger('legal', 'Legal', 'LGL'), ledger('home', 'Home', 'HOM')]
  s.sittings = [{ id: 's', startedAt: 0, endedAt: NOW, tomatoMs: 25 * MIN, focusMs: 0, tomatoes: 0, tokens: 0, ledgerTomatoes: {} }]
  return s
}
let n = 0
const focus = (entryId: string | null, start: number, min: number, ledgerId: string | null = 'legal'): Segment => ({ id: `g${++n}`, sittingId: 's', kind: 'focus', ledgerId, entryId, start, end: start + min * MIN })
const couch = (leisureId: string, start: number, min: number): Segment => ({ id: `g${++n}`, sittingId: 's', kind: 'leisure', ledgerId: null, entryId: null, leisureId, start, end: start + min * MIN })

describe('a stretch of time', () => {
  const said = (span: Parameters<typeof stretchOf>[0], t: number, now = NOW) => stretchSaid(stretchOf(span, t, TZ), now, TZ)

  it('is a day, a week from Sunday, a month or a year by the clock of the zone', () => {
    expect(stretchOf('day', NOW, TZ)).toEqual({ span: 'day', from: at('2026-10-09', '00:00'), to: at('2026-10-10', '00:00') })
    expect(stretchOf('week', NOW, TZ)).toEqual({ span: 'week', from: at('2026-10-04', '00:00'), to: at('2026-10-11', '00:00') })
    expect(stretchOf('month', NOW, TZ)).toEqual({ span: 'month', from: at('2026-10-01', '00:00'), to: at('2026-11-01', '00:00') })
    expect(stretchOf('year', NOW, TZ)).toEqual({ span: 'year', from: at('2026-01-01', '00:00', '-06:00'), to: at('2027-01-01', '00:00', '-06:00') })
  })

  it('goes back and on, over the days the clocks change', () => {
    // The first of November 2026 has 25 hours.
    const day = stretchOf('day', at('2026-11-01'), TZ)
    expect(day.to - day.from).toBe(25 * HOUR)
    for (const span of ['day', 'week', 'month', 'year'] as const) {
      let x = stretchOf(span, at('2026-10-20'), TZ)
      for (let i = 0; i < 14; i++) {
        const next = stretchBeside(x, 1, TZ)
        expect(next.from).toBe(x.to)
        expect(stretchBeside(next, -1, TZ)).toEqual(x)
        x = next
      }
    }
  })

  it('has a bar for each day, or each month of a year, and for a day the week that ends with it', () => {
    const bars = (span: Parameters<typeof stretchOf>[0]) => barsOf(stretchOf(span, NOW, TZ), TZ)
    expect([bars('day').length, bars('week').length, bars('month').length, bars('year').length]).toEqual([7, 7, 31, 12])
    expect(bars('day').at(-1)).toEqual(stretchOf('day', NOW, TZ))
    for (const span of ['day', 'week', 'month', 'year'] as const) bars(span).slice(1).forEach((b, i) => expect(b.from).toBe(bars(span)[i].to))
  })

  it('has a name', () => {
    expect([said('day', NOW), said('day', NOW - DAY), said('day', NOW - 5 * DAY), said('day', at('2025-12-26', '12:00', '-06:00'))]).toEqual(['Today', 'Yesterday', 'Sun, Oct 4', 'Fri, Dec 26, 2025'])
    expect([said('week', NOW), said('week', NOW - 7 * DAY), said('week', NOW - 14 * DAY), said('week', at('2025-12-30', '12:00', '-06:00'))]).toEqual(['This week', 'Sep 27 to Oct 3', 'Sep 20 to 26', 'Dec 28 to Jan 3, 2026'])
    expect([said('month', NOW), said('year', NOW)]).toEqual(['October 2026', '2026'])
  })
})

describe('what there is of it', () => {
  const s = blank()
  s.entries = [entry('a', { doneAt: at('2026-10-08', '18:00') }), entry('b', { ledgerId: 'home', doneAt: at('2026-10-09', '08:00') }), entry('c')]
  s.leisure = [{ id: 'show', title: 'A show', createdAt: 0, archivedAt: null, cues: [] }]
  s.segments = [
    focus('a', at('2026-10-05', '10:00'), 60), focus('b', at('2026-10-08', '10:00'), 90, 'home'),
    // Over midnight: half an hour in each day.
    focus('a', at('2026-10-08', '23:30'), 60), couch('show', at('2026-10-08', '20:00'), 45),
    { ...focus('c', NOW - 20 * MIN, 0, 'home'), end: null },
  ]
  s.tokens = [
    { id: 't1', at: at('2026-10-08', '18:00'), amount: 2, reason: 'harvest', sittingId: 's', entryId: 'a' },
    { id: 's:ledger:home:1', at: at('2026-10-08', '10:25'), amount: 1, reason: 'tomato', sittingId: 's' },
    { id: 't2', at: at('2026-10-08', '20:25'), amount: -1, reason: 'leisure', sittingId: 's', leisureId: 'show' },
    { id: 't3', at: at('2026-10-08', '21:00'), amount: -5, reason: 'purchase', sittingId: 's', marketId: 'm' },
    { id: 't4', at: at('2026-10-08', '21:01'), amount: 5, reason: 'refund', sittingId: 's', refundOf: 't3' },
  ]
  const day = (d: string) => recordOf(s, stretchOf('day', at(d), TZ), NOW)

  it('counts time by ledger, the couch, what was cleared, and coins that came and went', () => {
    expect(day('2026-10-08')).toMatchObject({ focusMs: 120 * MIN, couchMs: 45 * MIN, tomatoes: 3, earned: 3, spent: 1 })
    expect(day('2026-10-08').ledgers).toEqual([
      { ledgerId: 'home', focusMs: 90 * MIN, cleared: 0, tomatoes: 1, earned: 1 }, { ledgerId: 'legal', focusMs: 30 * MIN, cleared: 1, tomatoes: 2, earned: 2 },
    ])
    // What still runs counts up to now.
    expect(day('2026-10-09')).toMatchObject({ focusMs: 50 * MIN, couchMs: 0, earned: 0 })
    expect(recordOf(s, stretchOf('week', NOW, TZ), NOW).cleared.map((e) => e.id)).toEqual(['b', 'a'])
  })

  it('draws the same time in bars, each ledger in the same place in all of them', () => {
    const bars = chartOf(s, barsOf(stretchOf('week', NOW, TZ), TZ), NOW)
    expect(bars.map((b) => b.focusMs / MIN)).toEqual([0, 60, 0, 0, 120, 50, 0])
    expect(bars[4].couchMs).toBe(45 * MIN)
    // Legal has 120 minutes in the week and Home 110, so Legal is first in every bar.
    expect(bars[4].ledgers).toEqual([{ ledgerId: 'legal', ms: 30 * MIN }, { ledgerId: 'home', ms: 90 * MIN }])
    expect(bars[5].ledgers.map((l) => l.ledgerId)).toEqual(['legal', 'home'])
    const year = chartOf(s, barsOf(stretchOf('year', NOW, TZ), TZ), NOW)
    expect(year.map((b) => b.focusMs / MIN)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 230, 0, 0])
  })

  it('has nothing to say of a day with nothing in it', () => {
    expect(day('2026-09-01')).toEqual({ focusMs: 0, couchMs: 0, tomatoes: 0, earned: 0, spent: 0, cleared: [], ledgers: [] })
  })
})

describe('how long things take', () => {
  /** So many cleared, said to take 60 minutes, that took these. */
  const cleared = (s: MayorlyState, took: number[], more: Partial<Entry> = {}) => took.forEach((min, i) => {
    const e = entry(`${more.ledgerId ?? 'legal'}${s.entries.length}`, { estimateMin: 60, doneAt: NOW - (took.length - i) * DAY, ...more })
    s.entries.push(e)
    if (min) s.segments.push(focus(e.id, e.doneAt! - min * MIN, min, e.ledgerId))
  })

  it('says how a ledger goes against what is said of it, by the one in the middle', () => {
    const s = blank()
    cleared(s, [60, 84, 84, 90, 400])
    expect(tookOf(s)).toEqual([{ ledgerId: 'legal', n: 5, times: 1.4 }])
  })

  it('says nothing under five, and counts none that had no time on the desk or no estimate', () => {
    const s = blank()
    cleared(s, [60, 84, 84, 90, 0])
    cleared(s, [50, 50, 50, 50, 50, 50], { ledgerId: 'home', estimateMin: null })
    expect(tookOf(s)).toEqual([])
  })

  it('goes by the last twenty', () => {
    const s = blank()
    cleared(s, [...Array(30).fill(180), ...Array(20).fill(60)])
    expect(tookOf(s)).toEqual([{ ledgerId: 'legal', n: 20, times: 1 }])
  })

  it('says it in a sentence', () => {
    const said = (times: number) => tookSaid('Legal', { times })
    expect(said(1.42)).toBe('Legal takes about 1.4 times what you say.')
    expect(said(1.04)).toBe('Legal takes about as long as you say.')
    expect(said(2.02)).toBe('Legal takes about twice what you say.')
    expect(said(0.5)).toBe('Legal takes about half of what you say.')
    expect(said(0.71)).toBe('Legal takes about 70% of what you say.')
    expect(said(12.3)).toBe('Legal takes about 12 times what you say.')
  })

  it('knows what a new one will likely take from five that are like it', () => {
    const s = blank()
    ;[22, 24, 31, 33, 47].forEach((min, i) => cleared(s, [min], { title: `Water the ferns ${i + 1}`, ledgerId: 'home', doneAt: NOW - i * DAY }))
    cleared(s, [200, 200, 200, 200, 200], { title: 'Paint the fern shelf', ledgerId: 'home' })
    expect(usualLength(s, 'water ferns 9/12')).toEqual({ min: 30, n: 5 })
    expect(usualLength(s, 'Water the ferns', 'home')).toEqual({ min: 30, n: 5 })
    expect(usualLength(s, 'Water the ferns', 'legal')).toBeNull()
    expect(usualLength(s, 'Water the roses')).toBeNull()
    for (const nothing of ['', '12/7', '...']) expect(usualLength(s, nothing)).toBeNull()
    s.entries.shift()
    expect(usualLength(s, 'water ferns')).toBeNull()
  })

  it('reads Chinese by its letters', () => {
    const s = blank()
    cleared(s, [10, 10, 10, 10, 10], { title: '给蕨类浇水' })
    expect(usualLength(s, '给蕨类浇水 3')).toEqual({ min: 10, n: 5 })
    expect(usualLength(s, '洗碗')).toBeNull()
  })
})

describe('a look back over the week', () => {
  const s = blank()
  s.entries = [
    entry('done', { doneAt: NOW - 2 * DAY }),
    entry('long ago', { doneAt: NOW - 9 * DAY }),
    entry('late', { due: NOW - DAY, createdAt: NOW - 60 * DAY }),
    entry('later', { due: NOW - 3 * DAY }),
    entry('soon', { due: NOW + 3 * DAY }),
    entry('put off', { notBefore: NOW + 2 * DAY, due: NOW + 20 * DAY }),
    entry('far', { due: NOW + 30 * DAY, createdAt: NOW - 90 * DAY }),
    entry('waits', { createdAt: at('2026-07-01') }),
    entry('left', { createdAt: at('2026-06-01') }),
    entry('worked on', { createdAt: at('2026-06-01') }),
    entry('new'),
    entry('comes back', { createdAt: NOW - 90 * DAY, repeat: { every: 'day', n: 1 } }),
    { ...entry('again', { createdAt: NOW - 5 * DAY, notBefore: NOW + 40 * DAY }), putOffs: 4 } as Entry,
  ]
  s.segments = [focus('left', at('2026-08-03'), 30), focus('worked on', NOW - 5 * DAY, 30), focus('done', NOW - 2 * DAY, 10)]
  const back = lookBack(s, NOW)
  const ids = (list: Entry[]) => list.map((e) => e.id)

  it('has what was cleared, what is late and what comes up, each once', () => {
    expect(ids(back.cleared)).toEqual(['done'])
    expect(back.focusMs).toBe(40 * MIN)
    expect(ids(back.late)).toEqual(['later', 'late'])
    expect(ids(back.ahead)).toEqual(['put off', 'soon'])
  })

  it('has what waits for a month with no time on it, or was put off again and again, and says why', () => {
    expect(ids(back.waiting.map((w) => w.entry))).toEqual(['again', 'waits', 'left'])
    expect(back.waiting.map((w) => waitsSaid(w, NOW, TZ))).toEqual(['put off 4 times, written Sunday, no time on it yet', 'written Jul 1, no time on it yet', 'last worked on Aug 3'])
  })
})

describe('some years of it', () => {
  it('counts a day as it is counted everywhere else', () => {
    const { s, now } = years()
    for (let i = 0; i < 40; i++) {
      const from = startOfDay(now - i * DAY)
      const was = dayStats(s, from, now)
      const is = recordOf(s, { from, to: from + DAY }, now)
      expect([is.focusMs, is.tomatoes, is.earned - is.spent, is.cleared.length]).toEqual([was.focusMs, was.tomatoes, was.tokens, was.cleared])
    }
  })

  it('makes a year without going through the log', () => {
    const { s, now } = years()
    let reads = 0
    const watched = <T,>(list: T[]) => new Proxy(list, { get(of, key) { if (typeof key === 'string' && /^\d+$/.test(key)) reads++; return Reflect.get(of, key) } })
    const st = { ...s, segments: watched(s.segments), tokens: watched(s.tokens) }
    const year = stretchOf('year', now, TZ)
    const bars = barsOf(year, TZ)
    chartOf(st, bars, now)
    expect(reads).toBeLessThan(7 * s.segments.length)
    reads = 0
    const chart = chartOf(st, bars, now + 5000)
    const inYear = s.segments.filter((x) => x.end! > year.from && x.kind === 'focus').length
    const couchEver = s.segments.filter((x) => x.kind === 'leisure').length
    expect(reads).toBeLessThan(4 * inYear + 4 * couchEver)
    expect(chart.reduce((sum, b) => sum + b.focusMs, 0)).toBe(recordOf(s, year, now).focusMs)
    reads = 0
    recordOf(st, stretchOf('day', now, TZ), now)
    expect(reads).toBeLessThan(4 * couchEver)
    reads = 0
    tookOf(st)
    usualLength(st, 'Water the ferns')
    expect(reads).toBeLessThan(s.segments.length / 5)
    reads = 0
    // The couch again, and what each open task was last worked on.
    lookBack(st, now)
    expect(reads).toBeLessThan(4 * couchEver)
  })
})
