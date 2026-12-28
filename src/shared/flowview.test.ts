import { describe, expect, it } from 'vitest'
import { emptyState, epochOf, reduce, zonedEpoch, type Action, type MayorlyState } from '../core/index'
import { dayName, flowCounts, flowGroups, holding, keptAs, movedBy, nameFor, nextWeek, roomToday, todaySaid, withoutView, withView, worthKeeping } from './flowview'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW + n * 1000, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, { type: 'ledger/create', name: 'Home', criterion: 'the house' } as Action, ...['home: Dishes 30m', 'Letter 90m today', 'Rent by tomorrow', 'Ferns on friday', 'home: Attic @weekend 15m'].map((text): Action => ({ type: 'entry/capture', text })))
}
const id = (s: MayorlyState, title: string) => s.entries.find((e) => e.title.startsWith(title))!.id
const shown = (s: MayorlyState, ...a: [Parameters<typeof flowGroups>[1], Parameters<typeof flowGroups>[2], string]) => flowGroups(s, ...a, NOW).map((g) => [g.title, g.tasks.map((e) => e.title.split(' ')[0])])

describe('the flow in its views', () => {
  it('has each open task in one of them', () => {
    const s = world()
    expect(flowCounts(s, NOW)).toEqual({ all: 5, today: 1, coming: 2, none: 2, waiting: 0 })
    expect(shown(s, 'all', 'yours', '')).toEqual([[null, ['Dishes', 'Letter', 'Rent', 'Ferns', 'Attic']]])
    expect(shown(s, 'today', 'yours', '')).toEqual([['Today', ['Letter']]])
    expect(shown(s, 'coming', 'yours', '')).toEqual([['Tomorrow, Dec 29', ['Rent']], ['Friday, Jan 1', ['Ferns']]])
    expect(shown(s, 'none', 'yours', '')).toEqual([[null, ['Dishes', 'Attic']]])
  })
  it('in another order, and back in yours', () => {
    const s = world()
    expect(shown(s, 'all', 'due', '')).toEqual([[null, ['Letter', 'Rent', 'Ferns', 'Dishes', 'Attic']]])
    expect(shown(s, 'all', 'short', '')).toEqual([[null, ['Attic', 'Dishes', 'Letter', 'Rent', 'Ferns']]])
    expect(shown(s, 'all', 'new', '')[0][1]).toEqual(['Attic', 'Ferns', 'Rent', 'Letter', 'Dishes'])
    expect(shown(s, 'all', 'ledger', '')).toEqual([['The tray', ['Letter', 'Rent', 'Ferns']], ['Home', ['Dishes', 'Attic']]])
  })
  it('with only what holds the words: a title, a note, a checklist, a ledger, a word of your own', () => {
    let s = world()
    s = run(s, { type: 'entry/note', id: id(s, 'Letter'), text: 'the café on Elm' }, { type: 'entry/subtask-add', id: id(s, 'Rent'), text: 'copy the receipt' })
    const has = (w: string) => holding(s, s.entries, w).map((e) => e.title.split(' ')[0])
    expect([has('cafe'), has('receipt'), has('home'), has('@week'), has('elm letter'), has('elm rent'), has('#tray fern')]).toEqual([['Letter'], ['Rent'], ['Dishes', 'Attic'], ['Attic'], ['Letter'], [], ['Ferns']])
  })
  it('without a word that has a minus, and with no more minutes than were said', () => {
    const s = world()
    const has = (w: string) => holding(s, s.entries, w).map((e) => e.title.split(' ')[0])
    expect([has('home -attic'), has('-home'), has('~30'), has('home ~15m'), has('~1h'), has('~2h letter')]).toEqual([['Dishes'], ['Letter', 'Rent', 'Ferns'], ['Dishes', 'Attic'], ['Attic'], ['Dishes', 'Attic'], ['Letter']])
    // Half typed they say nothing yet.
    expect([has('-').length, has('~').length, has('~ -').length]).toEqual([5, 5, 5])
  })
  it('by priority, and with only what stands at one or in a section', () => {
    let s = world()
    s = run(s, { type: 'section/add', ledgerId: s.ledgers[0].id, name: 'Garden' }, ...['home/garden: Hedge p2', 'Gate p1 today', 'p1 race on tv'].map((text): Action => ({ type: 'entry/capture', text })), { type: 'entry/update', id: id(s, 'Attic'), patch: { level: 2 } })
    expect(shown(s, 'all', 'level', '')).toEqual([[null, ['Gate', 'Attic', 'Hedge', 'Dishes', 'Letter', 'Rent', 'Ferns', 'p1']]])
    expect(shown(s, 'today', 'level', '')).toEqual([['Today', ['Gate', 'Letter']]])
    const has = (w: string) => holding(s, s.entries, w).map((e) => e.title.split(' ')[0])
    expect([has('p1'), has('P2'), has('p1 p2'), has('-p1 -p2'), has('p2 home -garden'), has('garden'), has('p3')]).toEqual([['Gate', 'p1'], ['Attic', 'Hedge'], ['Attic', 'Hedge', 'Gate', 'p1'], ['Dishes', 'Letter', 'Rent', 'Ferns'], ['Attic'], ['Hedge'], []])
    // In that order nothing is moved by hand.
    expect(movedBy(s, flowGroups(s, 'all', 'level', '', NOW), 'level', id(s, 'Gate'), 1)).toBeNull()
    s = run(s, { type: 'settings/update', patch: { views: withView(s, { name: 'What matters', words: 'p1 p2', view: 'all', order: 'level' }) } })
    expect(s.settings.views).toEqual([{ name: 'What matters', words: 'p1 p2', view: 'all', order: 'level' }])
    expect(nameFor({ words: '', view: 'all', order: 'level' })).toBe('All, by priority')
  })
  it('keeps one under a name, once, and knows it again however its words stand', () => {
    let s = world()
    const now = { words: 'home  ~30', view: 'all', order: 'short' } as const
    expect([worthKeeping(now), worthKeeping({ words: ' ', view: 'today', order: 'yours' }), nameFor(now), nameFor({ words: '', view: 'none', order: 'new' })]).toEqual([true, false, 'home ~30', 'No day, newest first'])
    s = run(s, { type: 'settings/update', patch: { views: withView(s, { name: ' Quick  ones ', ...now }) } })
    expect(s.settings.views).toEqual([{ name: 'Quick ones', words: 'home ~30', view: 'all', order: 'short' }])
    expect(keptAs(s, { words: 'Home ~30 ', view: 'all', order: 'short' })?.name).toBe('Quick ones')
    expect(keptAs(s, { words: 'home ~30', view: 'all', order: 'yours' })).toBeUndefined()
    // The same name again is that one, changed.
    s = run(s, { type: 'settings/update', patch: { views: withView(s, { name: 'quick ones', words: '~10', view: 'all', order: 'yours' }) } })
    expect(s.settings.views).toEqual([{ name: 'quick ones', words: '~10', view: 'all', order: 'yours' }])
    expect(withView(s, { name: '  ', words: 'x', view: 'all', order: 'yours' })).toBe(s.settings.views)
    expect(run(s, { type: 'settings/update', patch: { views: withoutView(s, 'quick ones') } }).settings.views).toEqual([])
    // What makes no sense in a document is none.
    expect(run(s, { type: 'settings/update', patch: { views: [{ name: 'A', words: 3, view: 'zz', order: 'yours' }, { name: 'a' }, null, { name: '' }] as never } }).settings.views).toEqual([{ name: 'A', words: '', view: 'all', order: 'yours' }])
  })
  it('moves a task past the next one the eye sees, in your own order alone', () => {
    const s = world()
    const none = flowGroups(s, 'none', 'yours', '', NOW)
    expect(movedBy(s, none, 'yours', id(s, 'Dishes'), 1)).toBe(4)
    const moved = run(s, { type: 'entry/move', id: id(s, 'Dishes'), toIndex: 4 })
    expect(shown(moved, 'none', 'yours', '')[0][1]).toEqual(['Attic', 'Dishes'])
    expect(movedBy(s, none, 'yours', id(s, 'Dishes'), -1)).toBeNull()
    expect(movedBy(s, none, 'due', id(s, 'Dishes'), 1)).toBeNull()
  })
})

describe('what a day comes to', () => {
  it('counts what the tasks take against the hours there are, around the events', () => {
    let s = world()
    // Nine to five: six and a half hours are left at half past ten.
    expect(roomToday(s, NOW)).toBe(390)
    expect(todaySaid(s, NOW)).toBe('1 task, about 1h 30m. 6h 30m left in your hours today.')
    s = run(s, { type: 'calendar/event-add', title: 'Fair', start: epochOf({ day: '2026-12-28', min: 11 * 60 }, TZ), end: epochOf({ day: '2026-12-28', min: 16 * 60 }, TZ) } as Action)
    expect(roomToday(s, NOW)).toBe(90)
    s = run(s, { type: 'entry/batch', ids: [id(s, 'Dishes')], to: { day: '2026-12-28' } })
    expect(todaySaid(s, NOW)).toBe('2 tasks, about 2h. 1h 30m left in your hours today. That is 30m more than fits.')
    expect(todaySaid(s, NOW + 8 * 60 * MIN)).toBe('2 tasks, about 2h. Your hours are over for today.')
    expect(todaySaid(run(emptyState(), { type: 'settings/update', patch: { calendar: { tz: TZ, hours: [[], [], [], [], [], [], []] } } } as unknown as Action), NOW)).toBe('Nothing is set for today.')
  })
  it('names days', () => {
    expect(['2026-12-28', '2026-12-29', '2027-01-02', '2027-01-04', '2027-12-01'].map((d) => dayName(d, '2026-12-28'))).toEqual(['Today, Dec 28', 'Tomorrow, Dec 29', 'Saturday, Jan 2', 'Mon, Jan 4', 'Wed, Dec 1, 2027'])
    expect([nextWeek(NOW, TZ), nextWeek(NOW + 6 * 86_400_000, TZ)]).toEqual(['2027-01-04', '2027-01-04'])
  })
})
