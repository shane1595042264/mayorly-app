import { describe, expect, it } from 'vitest'
import { agendaOf, comingDays, dayAt, dayEdges, dayPlace, emptyState, epochOf, isTodays, reduce, todayOf, toClose, toPlan, usualTimesSaid, zonedEpoch, type Action, type Entry, type MayorlyState } from './index'
import { replanAction } from '../shared/windows'
import { plan as planOf, type PlanInput, type Placement, type PlanTask } from './schedule'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const MIN = 60_000
const DAY = 86_400_000
const at = (day: string, min: number | null = null) => epochOf({ day, min }, TZ)
const start = (day: string) => epochOf({ day, min: null }, TZ, 'start')
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const id = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!.id
const names = (es: Entry[]) => es.map((e) => e.title)
const plan = (s: MayorlyState, now = NOW) => run(s, now, replanAction(s, now) as Action)
const planned = (s: MayorlyState, title: string) => s.calendar.blocks.filter((b) => b.entryId === id(s, title)).map((b) => dayAt(b.start, TZ))

describe('where a task stands', () => {
  const today = dayEdges(NOW, TZ)
  const place = (e: Partial<Entry>) => dayPlace({ due: null, notBefore: null, ...e }, NOW, today)
  it.each<[string, Partial<Entry>, string]>([
    ['due an hour ago', { due: NOW - 60 * MIN }, 'late'],
    ['due last week', { due: NOW - 7 * DAY }, 'late'],
    ['due tonight', { due: at('2026-12-28') }, 'today'],
    ['due tomorrow', { due: at('2026-12-29') }, 'coming'],
    ['for today', { notBefore: start('2026-12-28') }, 'today'],
    ['at three today', { notBefore: at('2026-12-28', 15 * 60) }, 'today'],
    ['left from Saturday', { notBefore: start('2026-12-26') }, 'earlier'],
    ['begun, and due on Friday', { notBefore: start('2026-12-26'), due: at('2027-01-01') }, 'earlier'],
    ['put off to tomorrow, though it was due', { notBefore: start('2026-12-29'), due: NOW - DAY }, 'coming'],
    ['up next', { rush: true }, 'today'],
    ['no day at all', {}, 'none'],
  ])('%s', (_, e, is) => {
    expect(place(e)).toBe(is)
    expect(isTodays({ due: null, notBefore: null, ...e }, NOW, today)).toBe(['late', 'today', 'earlier'].includes(is))
  })
  it('knows a day of 23 and of 25 hours', () => {
    for (const [y, m, d, hours] of [[2026, 3, 8, 23], [2026, 11, 1, 25]] as const) {
      const e = dayEdges(zonedEpoch(TZ, y, m, d, 12 * 60), TZ)
      expect((e.end - e.start) / 3_600_000).toBe(hours)
    }
  })
})

describe('today', () => {
  const s0 = () => {
    let s = world('Dishes', 'Letter by yesterday', 'Rent by tomorrow', 'Ferns today', 'Essay', 'Dentist on friday')
    s = run(s, NOW, { type: 'entry/update', id: id(s, 'Letter by yesterday'), patch: { title: 'Letter', due: at('2026-12-27') } })
    return run(s, NOW, { type: 'entry/batch', ids: [id(s, 'Essay')], to: { day: '2026-12-28' } })
  }
  it('has what is late, what is for today, and apart from them what the calendar put there', () => {
    const s = plan(s0())
    const t = todayOf(s, NOW)
    expect([names(t.late), names(t.today)]).toEqual([['Letter'], ['Ferns', 'Essay']])
    expect(t.planned.map((x) => x.e.title)).toEqual(['Rent', 'Dishes'])
    expect(comingDays(s, NOW).map((d) => [d.day, names(d.tasks)])).toEqual([['2026-12-29', ['Rent']], ['2027-01-01', ['Dentist']]])
  })
  it('has a line written there for today, unless it says a day of its own', () => {
    const s = run(world(), NOW, { type: 'entry/capture', text: 'Dishes', day: '2026-12-28' }, { type: 'entry/capture', text: 'Rent by friday', day: '2026-12-28' })
    expect([names(todayOf(s, NOW).today), s.entries[0].due, s.entries[1].notBefore]).toEqual([['Dishes'], undefined, null])
  })
  it('keeps what was picked for a day until it is done or put off', () => {
    const s = s0()
    expect(names(todayOf(s, NOW + DAY).today)).toContain('Essay')
    const off = run(s, NOW, { type: 'entry/batch', ids: [id(s, 'Essay')], to: { day: '2026-12-29' } })
    expect(names(todayOf(off, NOW).today)).not.toContain('Essay')
  })
  it('is planned in this order: late, for today, due within three days, the tray, the rest of the flow', () => {
    let s = s0()
    s = run(s, NOW, { type: 'ledger/create', name: 'Home', criterion: 'the house' } as Action, { type: 'entry/capture', text: 'home: Attic' }, { type: 'entry/capture', text: 'Shelf' })
    expect(names(toPlan(s, NOW))).toEqual(['Letter', 'Ferns', 'Essay', 'Rent', 'Dishes', 'Shelf', 'Attic'])
    expect(names(toClose(s, NOW))).toEqual(['Letter', 'Ferns', 'Essay'])
  })
  it('asks first about what matters more, where nothing else tells two apart', () => {
    let s = s0()
    const level = (title: string, l: 1 | 2 | 3) => run(s, NOW, { type: 'entry/update', id: id(s, title), patch: { level: l } })
    s = run(s, NOW, ...['Shelf', 'Attic p2', 'Bills by tomorrow p1', 'Stamps today p1'].map((text): Action => ({ type: 'entry/capture', text })))
    s = level('Dishes', 3)
    expect(names(toPlan(s, NOW))).toEqual(['Letter', 'Stamps', 'Ferns', 'Essay', 'Bills', 'Rent', 'Attic', 'Dishes', 'Shelf'])
    // The day's own list stays as it is.
    expect(names(todayOf(s, NOW).today)).toEqual(['Ferns', 'Essay', 'Stamps'])
  })
  it('has the events still to come, the whole day ones first, one that two calendars hold once', () => {
    let s = world()
    s = run(s, NOW, { type: 'calendar/event-add', title: 'Standup', start: NOW - 60 * MIN, end: NOW - 30 * MIN } as Action, { type: 'calendar/event-add', title: 'Lunch', start: NOW + 90 * MIN, end: NOW + 150 * MIN } as Action)
    const x = { feedId: 'f', title: 'Lunch', start: NOW + 90 * MIN, end: NOW + 150 * MIN }
    s = { ...s, calendar: { ...s.calendar, external: [{ id: 'x1', ...x }, { id: 'x2', feedId: 'f', title: 'Fair', start: start('2026-12-28'), end: start('2026-12-29'), allDay: true }] as MayorlyState['calendar']['external'] } }
    expect(agendaOf(s, NOW).map((e) => e.title)).toEqual(['Fair', 'Lunch'])
    // And one that began days ago and comes back.
    s = run(s, NOW, { type: 'calendar/event-add', title: 'Walk', start: NOW - 5 * 1440 * MIN + 180 * MIN, end: NOW - 5 * 1440 * MIN + 210 * MIN, repeat: { every: 'day', n: 1 } } as Action)
    expect(agendaOf(s, NOW).map((e) => e.title)).toEqual(['Fair', 'Lunch', 'Walk'])
  })
})

describe('a day somebody wants it on, in the plan', () => {
  it('puts it on that day, ahead of what has no day, and moves what was in its room', () => {
    // Six hours of a day are taken by what came first.
    let s = world('A 180m', 'B 180m', 'C 60m', 'D 60m')
    s = plan(s)
    expect(planned(s, 'D')).toEqual(['2026-12-29'])
    s = plan(run(s, NOW, { type: 'entry/batch', ids: [id(s, 'D')], to: { day: '2026-12-28' } }))
    expect(planned(s, 'D')).toEqual(['2026-12-28'])
    const once = s.calendar
    expect(plan(s).calendar).toBe(once)
  })
  it('plans what was put off on the day it was put off to, and calls nothing late for it', () => {
    let s = world('A 240m', 'B 240m', 'C 240m', 'D 60m')
    s = plan(run(s, NOW, { type: 'entry/batch', ids: [id(s, 'D')], to: { day: '2026-12-29' } }))
    expect(planned(s, 'D')).toEqual(['2026-12-29'])
    expect(s.calendar.overflow).toEqual([])
  })
  it('says nothing of a day that is too full, and takes the room as it comes free', () => {
    let s = world('A 390m today', 'B 60m')
    s = plan(run(s, NOW, { type: 'entry/batch', ids: [id(s, 'B')], to: { day: '2026-12-28' } }))
    expect(planned(s, 'B')).toEqual(['2026-12-29'])
    expect(s.calendar.blocks.find((b) => b.entryId === id(s, 'B'))).toMatchObject({ late: false, past: true })
    expect(s.calendar.overflow).toEqual([])
    const later = NOW + 5 * MIN
    s = plan(s, later)
    expect(planned(s, 'B')).toEqual(['2026-12-29'])
    s = plan(run(s, later, { type: 'entry/complete', id: id(s, 'A') }), later)
    s = plan(s, later + MIN)
    expect(planned(s, 'B')).toEqual(['2026-12-28'])
  })
  it('never costs a deadline', () => {
    let s = world('Taxes 480m by tomorrow', 'Nice 240m')
    s = plan(run(s, NOW, { type: 'entry/batch', ids: [id(s, 'Nice')], to: { day: '2026-12-28' } }))
    expect(s.calendar.overflow.filter((o) => o.kind === 'past-due')).toEqual([])
    expect(s.calendar.blocks.filter((b) => b.late)).toEqual([])
  })
})

it('makes the same plan twice at one moment, whatever is wished for and however full the days are, and costs no deadline', () => {
  const [H, d0] = [3_600_000, Date.UTC(2026, 11, 28)]
  for (let seed = 1; seed <= 250; seed++) {
    let a = seed * 7919
    const r = () => { a = (Math.imul(a, 1103515245) + 12345) >>> 0; return ((a >>> 8) & 0xffff) / 0x10000 }
    const pick = (k: number) => Math.floor(r() * k)
    const windows = [0, 1, 2, 3, 4].map((i) => ({ start: d0 + i * DAY + 9 * H, end: d0 + i * DAY + (13 + pick(5)) * H }))
    const busy = Array.from({ length: pick(4) }, () => { const start = d0 + pick(5) * DAY + (9 + pick(6)) * H; return { start, end: start + (1 + pick(4)) * 30 * MIN } })
    const tasks = Array.from({ length: 3 + pick(9) }, (_, i): PlanTask => {
      const notBefore = r() < 0.5 ? d0 + pick(4) * DAY : null
      return { id: `t${i}`, needMin: 30 + pick(8) * 30, due: r() < 0.35 ? d0 + (1 + pick(5)) * DAY - MIN : null, notBefore, wish: notBefore === null ? null : notBefore + DAY - MIN, rush: r() < 0.05, order: i, splittable: r() < 0.85, minChunkMin: 30, maxChunkMin: 120, group: `g${pick(3)}` }
    })
    let [now, previous] = [d0 + 9 * H + pick(60) * MIN, [] as Placement[]]
    const input = (p: Placement[], ts = tasks): PlanInput => ({ now, horizonEnd: d0 + 5 * DAY, windows, busy, tasks: ts, previous: p, minChunkMin: 30, gridMin: 5, breakMin: 0, spill: true, mode: seed % 5 ? 'done' : 'rotate' })
    const late = (p: ReturnType<typeof planOf>) => p.overflow.reduce((m, o) => (o.kind === 'past-due' ? m + o.minutes : m), 0)
    for (let k = 0; k < 4; k++) {
      const p = planOf(input(previous))
      expect(planOf(input(p.placements)).placements, `seed ${seed}`).toEqual(p.placements)
      p.placements.forEach((x, i) => i && expect(x.start).toBeGreaterThanOrEqual(p.placements[i - 1].end))
      if (!k) expect(late(p)).toBeLessThanOrEqual(late(planOf(input([], tasks.map((t) => ({ ...t, wish: null }))))))
      previous = p.placements
      now += 7 * MIN
    }
  }
})

describe('a plan by how long things really take', () => {
  /** Two ledgers, one with five cleared tasks that were said to take half an hour and took `took`, and one open in each. */
  const s0 = (took: number[], asTaken = true) => {
    let s = run(world(), NOW, { type: 'ledger/create', name: 'Garden', criterion: '', id: 'garden' } as Action, { type: 'ledger/create', name: 'Home', criterion: '', id: 'home' } as Action)
    took.forEach((_, i) => { s = run(s, NOW - 9 * DAY, { type: 'entry/capture', text: `Garden: bed ${i} ~30` }) })
    took.forEach((min, i) => {
      const from = NOW - (8 - i) * DAY
      s = run(s, from, { type: 'desk/deploy', mode: 'pomodoro', entryId: id(s, `bed ${i}`) }, { type: 'settings/update', patch: { focusMin: 180 } })
      s = run(s, from + min * MIN, { type: 'entry/complete', id: id(s, `bed ${i}`) }, { type: 'desk/standDown' })
    })
    s = run(s, NOW, { type: 'entry/capture', text: 'Garden: Hedge ~40' }, { type: 'entry/capture', text: 'Home: Attic ~40' }, { type: 'entry/capture', text: 'Garden: Shed' })
    return run(s, NOW, { type: 'settings/update', patch: { calendar: { ...s.settings.calendar, asTaken } } })
  }
  const minutes = (s: MayorlyState, title: string) => s.calendar.blocks.filter((b) => b.entryId === id(s, title)).reduce((sum, b) => sum + (b.end - b.start) / MIN, 0)

  it('gives an estimate what the last ones of its ledger took of theirs, and leaves the number, the other ledgers and what has none', () => {
    const took = [45, 60, 60, 60, 150]
    const was = plan(s0(took, false))
    expect([minutes(was, 'Hedge'), minutes(was, 'Attic'), minutes(was, 'Shed')]).toEqual([40, 40, 30])
    const s = plan(s0(took))
    expect([minutes(s, 'Hedge'), minutes(s, 'Attic'), minutes(s, 'Shed')]).toEqual([80, 40, 30])
    expect(s.entries.find((e) => e.title === 'Hedge')!.estimateMin).toBe(40)
    expect(usualTimesSaid(s)).toBe('Garden is planned at twice its estimates.')
  })
  it('never plans less than half of what was said, nor more than three times that, and says nothing of four', () => {
    expect(minutes(plan(s0([150, 150, 150, 150, 150])), 'Hedge')).toBe(120)
    expect(minutes(plan(s0([4, 4, 4, 4, 4])), 'Hedge')).toBe(20)
    expect(minutes(plan(s0([60, 60, 60, 60])), 'Hedge')).toBe(40)
    expect(usualTimesSaid(s0([60, 60, 60, 60]))).toMatch(/^For a ledger with five/)
  })
  it('makes the same plan twice, and the one there was when it is turned off again', () => {
    const off = plan(s0([60, 60, 60, 60, 60], false))
    const turned = (s: MayorlyState, asTaken: boolean) => plan(run(s, NOW, { type: 'settings/update', patch: { calendar: { ...s.settings.calendar, asTaken } } }))
    const on = turned(off, true)
    expect(on.calendar).not.toBe(off.calendar)
    expect(plan(on).calendar).toBe(on.calendar)
    const times = (s: MayorlyState) => s.calendar.blocks.map((b) => [b.id, b.start, b.end])
    expect(times(turned(on, false))).toEqual(times(off))
    // As the desk works on it, minute by minute, what was planned after it stays where it is.
    let s = run(on, NOW, { type: 'desk/select', entryId: id(on, 'Hedge') })
    s = plan(s)
    const attic = s.calendar.blocks.filter((b) => b.entryId === id(s, 'Attic')).map((b) => b.start)
    for (let k = 1; k <= 30; k++) {
      s = plan(run(s, NOW + k * MIN, { type: 'desk/tick' }), NOW + k * MIN)
      expect(plan(s, NOW + k * MIN).calendar).toBe(s.calendar)
      expect(s.calendar.blocks.filter((b) => b.entryId === id(s, 'Attic')).map((b) => b.start)).toEqual(attic)
    }
  })
})

describe('the flow down today alone', () => {
  const s0 = () => {
    let s = world('Dishes', 'Ferns today', 'Essay', 'Letter today')
    s = run(s, NOW, { type: 'entry/add', title: 'Bill', ledgerId: null, estimateMin: null })
    return run(s, NOW, { type: 'entry/update', id: id(s, 'Bill'), patch: { due: NOW - DAY } }, { type: 'desk/claim', name: 'Mac' })
  }
  const on = (s: MayorlyState) => s.entries.find((e) => e.id === s.desk.block?.entryId)?.title ?? null
  it('begins with the late one, goes down today as each is cleared, and is over with the last', () => {
    let s = run(s0(), NOW, { type: 'desk/deploy', mode: 'blitz', today: true })
    const seen = [on(s)]
    let events: string[] = []
    for (let i = 1; i < 4; i++) {
      const r = reduce(s, { type: 'entry/complete', id: s.desk.block!.entryId! }, { now: NOW + i * MIN, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' })
      s = r.state
      events = r.events.flatMap((e) => (e.type === 'sitting-end' ? [`${e.reason}${e.today ? ' today' : ''}`] : []))
      seen.push(on(s))
    }
    expect(seen).toEqual(['Bill', 'Ferns', 'Letter', null])
    expect(events).toEqual(['flow-clear today'])
    expect(s.entries.filter((e) => e.doneAt === null).map((e) => e.title)).toEqual(['Dishes', 'Essay'])
  })
  it('goes on with all of it when the flow is started again, on the clock it has', () => {
    let s = run(s0(), NOW, { type: 'desk/deploy', mode: 'blitz', today: true })
    const was = s.desk.block!.entryId
    s = run(s, NOW + MIN, { type: 'desk/deploy', mode: 'blitz', entryId: was })
    expect([s.desk.block!.entryId, s.desk.plan!.today, s.desk.holster]).toEqual([was, undefined, null])
  })
  it('says so when there is nothing for today', () => {
    const r = reduce(world('Dishes'), { type: 'desk/deploy', mode: 'blitz', today: true }, { now: NOW, newId: () => 'x', random: () => 0.5, device: 'mac' })
    expect(r.state.desk.status).toBe('idle')
    expect(r.events).toMatchObject([{ type: 'notice', text: 'Nothing for today' }])
  })
})
