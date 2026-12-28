import { describe, expect, it } from 'vitest'
import { emptyState, type Entry, type Ledger, type MayorlyState } from '../core/index'
import { exported, tasksCsv, tasksMarkdown, timeCsv } from './export'
import { planOf, read, type ImportItem } from './import'
import { parseCsv } from './import/csv'

const TZ = 'America/Chicago'
/** Monday, 10 in the morning there. */
const NOW = Date.UTC(2026, 11, 28, 16)
const MIN = 60_000
const at = (d: number, h: number, min = 0) => Date.UTC(2026, 11, d, h + 6, min)
const entry = (id: string, title: string, more: Partial<Entry> = {}): Entry => ({ id, title, ledgerId: null, estimateMin: null, order: 0, createdAt: at(1, 9), doneAt: null, tomatoes: 0, ...more })
const step = (text: string, done = false) => ({ id: text, text, done })

function state(): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  s.ledgers = [['h', 'Home', 'HOM'], ['g', 'Garden, back', 'GRD']].map(([id, name, code]): Ledger => ({ id, name, code, criterion: '', glyph: 'folder', handWritten: true, createdAt: 0 }))
  s.ledgers[0].sections = [{ id: 'k', name: 'Kitchen, upstairs' }, { id: 'n', name: 'Nothing yet' }]
  s.ledgers[1].sections = [{ id: 'b', name: 'Beds' }]
  s.entries = [
    entry('a', 'Fix the "good" tap, again', { ledgerId: 'h', order: 2, due: at(30, 23, 59), notBefore: at(29, 0), estimateMin: 90, notes: 'The one upstairs.\n\n- not a step\nTools: "a wrench", tape', subtasks: [step('Buy a washer', true), step('- the small one'), step('Turn the water off')], rush: true, sectionId: 'k' }),
    entry('b', '=SUM of all ferns', { ledgerId: 'g', order: 1, due: at(31, 14, 30), level: 1, sectionId: 'b' }),
    entry('c', '\u6d17\u7897 @home', { order: 3, level: 3 }),
    entry('r', 'Send the hours', { ledgerId: 'h', order: 5, due: at(30, 17), notBefore: at(30, 0), repeat: { every: 'week', n: 1, days: [3] } }),
    entry('d', 'Dentist #4 @due(soon) with #teeth', { ledgerId: 'h', order: 4, notes: '# not a heading' }),
    entry('e', 'Water the ferns', { ledgerId: 'g', doneAt: at(20, 18, 5), order: 0, level: 2, sectionId: 'b', subtasks: [step('all of them', true)] }),
  ]
  s.trash = [{ ...entry('t', 'Old thing'), deletedAt: at(27, 9) }]
  s.leisure = [{ id: 'f', title: 'The long film', createdAt: 0, archivedAt: null }] as unknown as MayorlyState['leisure']
  s.segments = [
    { id: '4', sittingId: 'x', kind: 'focus', ledgerId: 'h', entryId: 'a', start: at(28, 9, 50), end: null },
    { id: '1', sittingId: 'x', kind: 'focus', ledgerId: 'h', entryId: 'a', start: at(27, 9), end: at(27, 9, 25) },
    { id: '2', sittingId: 'x', kind: 'rest', ledgerId: null, entryId: null, start: at(27, 9, 25), end: at(27, 9, 30) },
    { id: '3', sittingId: 'x', kind: 'leisure', ledgerId: null, entryId: null, leisureId: 'f', start: at(27, 9, 30), end: at(27, 9, 30) + 90_000 },
    { id: '0', sittingId: 'x', kind: 'focus', ledgerId: null, entryId: 'gone', start: at(26, 9), end: at(26, 9) + MIN },
    { id: '5', sittingId: 'x', kind: 'focus', ledgerId: null, entryId: 't', start: at(26, 10), end: at(26, 11) },
  ]
  return s
}

/** What a file of ours comes to in an account that has the same ledgers and nothing else. */
function back(text: string, name: string): ImportItem[] {
  const s = state()
  const fresh = { ...s, entries: [], trash: [], leisure: [], segments: [] }
  const got = read(text, name, { today: '2026-12-28', tz: TZ })
  expect(got.unread).toEqual([])
  return planOf(fresh, got, { done: true }, NOW).actions.flatMap((a) => (a.type === 'entry/import' ? a.items : []))
}
const same = (e: Entry) => ({
  title: e.title, ledgerId: e.ledgerId, due: e.due ?? null, notBefore: e.notBefore ?? null, notes: e.notes ?? '', estimateMin: e.estimateMin, rush: e.rush === true, ...(e.level ? { level: e.level } : {}), ...(e.sectionId ? { sectionId: e.sectionId } : {}), ...(e.repeat ? { repeat: e.repeat } : {}),
  checklist: (e.subtasks ?? []).map((x) => `${x.done ? '[x] ' : ''}${x.text}`), ...(e.doneAt === null ? {} : { doneAt: e.doneAt }),
})
const bare = ({ id: _, createdAt: __, ...x }: ImportItem) => x

describe('the tasks as a table', () => {
  it('come back as they were', () => {
    const s = state()
    const items = back(tasksCsv(s, NOW), 'mayorly-tasks-2026-12-28.csv')
    expect(items.map(bare)).toEqual(['b', 'a', 'c', 'd', 'r', 'e'].map((id) => same(s.entries.find((e) => e.id === id)!)))
    expect(items.every((x) => x.createdAt === at(1, 9))).toBe(true)
  })
  it('say what was worked on each', () => {
    const [header, b, a] = parseCsv(tasksCsv(state(), NOW).slice(1)).map((r) => r.cells)
    expect(header).toEqual(['Title', 'Ledger', 'Due', 'Not before', 'Estimate (min)', 'Notes', 'Checklist', 'Cleared on', 'Minutes', 'Tomatoes', 'Priority', 'Repeats', 'Added', 'Tags', 'Section', 'Up next'])
    expect([a[0], a[2], a[3], a[8], a[9], a[10], a[14], a[15]]).toEqual(['Fix the "good" tap, again', '2026-12-30', '2026-12-29', '35', '1.4', '', 'Kitchen, upstairs', 'yes'])
    expect([b[1], b[10], b[14], b[15]]).toEqual(['Garden, back', 'p1', 'Beds', ''])
    expect(a[6]).toBe('[x] Buy a washer\n  [ ] the small one\n[ ] Turn the water off')
  })
  it('never give a spreadsheet a formula to run', () => {
    expect(tasksCsv(state(), NOW)).toContain("\r\n'=SUM of all ferns,")
  })
})

describe('the tasks as Markdown', () => {
  it('are a list anybody can read', () => {
    expect(tasksMarkdown(state(), { done: true })).toBe(`## Home

- [ ] Dentist #4 \\@due(soon) with \\#teeth
  > # not a heading
- [ ] Send the hours @due(2026-12-30 17:00) @start(2026-12-30) @repeat(every Wednesday)

### Kitchen, upstairs

- [ ] Fix the "good" tap, again @due(2026-12-30) @start(2026-12-29) @estimate(90m) @upnext
  - [x] Buy a washer
    - [ ] the small one
  - [ ] Turn the water off
  > The one upstairs.
  >
  > - not a step
  > Tools: "a wrench", tape

## Garden, back

### Beds

- [ ] =SUM of all ferns @due(2026-12-31 14:30) @priority(1)
- [x] Water the ferns @priority(2) @done(2026-12-20 18:05)
  - [x] all of them

## Tray

- [ ] \u6d17\u7897 \\@home @priority(3)
`)
  })
  it('come back as they were', () => {
    const s = state()
    expect(back(tasksMarkdown(s, { done: true }), 'tasks.md').map(bare)).toEqual(['d', 'r', 'a', 'b', 'e', 'c'].map((id) => same(s.entries.find((e) => e.id === id)!)))
  })
  it('come back as they were where one ledger is all there is, and all of it in sections', () => {
    const s = state()
    s.entries = s.entries.filter((e) => e.sectionId)
    s.ledgers[0].sections = [{ id: 'k', name: 'Kitchen' }, { id: 'n', name: 'Attic' }]
    s.entries = [s.entries[0], { ...s.entries[1], ledgerId: 'h', sectionId: 'n' }]
    const got = read(tasksMarkdown(s), 'tasks.md', { today: '2026-12-28', tz: TZ })
    expect(got.rows.map((r) => [r.group, r.section])).toEqual([['Home', 'Kitchen'], ['Home', 'Attic']])
  })
  it('are one ledger\u2019s list to send to somebody, without what only Mayorly needs', () => {
    expect(tasksMarkdown(state(), { only: ['c', 'nobody'], days: false })).toBe('- [ ] \u6d17\u7897 @home\n')
    expect(tasksMarkdown(state(), { only: ['b', 'c', 'e'], days: false })).toBe('## Garden, back\n\n### Beds\n\n- [ ] =SUM of all ferns\n\n## Tray\n\n- [ ] \u6d17\u7897 @home\n')
  })
})

describe('the time log', () => {
  it('has a line for each run, in order, with whatever it was on', () => {
    expect(parseCsv(timeCsv(state(), NOW).slice(1)).map((r) => r.cells)).toEqual([
      ['Start', 'End', 'Minutes', 'Task', 'Ledger', 'Kind'],
      ['2026-12-26 09:00', '2026-12-26 09:01', '1', '(deleted)', '', 'focus'],
      ['2026-12-26 10:00', '2026-12-26 11:00', '60', 'Old thing', '', 'focus'],
      ['2026-12-27 09:00', '2026-12-27 09:25', '25', 'Fix the "good" tap, again', 'Home', 'focus'],
      ['2026-12-27 09:25', '2026-12-27 09:30', '5', '', '', 'rest'],
      ['2026-12-27 09:30', '2026-12-27 09:31', '1.5', 'The long film', '', 'couch'],
      ['2026-12-28 09:50', '', '10', 'Fix the "good" tap, again', 'Home', 'focus'],
    ])
  })
  it('is no list of things to do', () => {
    const got = read(timeCsv(state(), NOW), 'mayorly-time-2026-12-28.csv', { today: '2026-12-28', tz: TZ })
    expect(got.rows).toEqual([])
    expect(got.problem).toContain('time log')
  })
})

it('each has a file of its own, named by the day', () => {
  expect((['tasks', 'markdown', 'time'] as const).map((k) => exported(state(), k, NOW).name)).toEqual(['mayorly-tasks-2026-12-28.csv', 'mayorly-tasks-2026-12-28.md', 'mayorly-time-2026-12-28.csv'])
})
