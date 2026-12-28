import { afterEach, describe, expect, it } from 'vitest'
import { bySection, emptyState, reduce, sayLike, type Action, type MayorlyState } from '../core/index'
import { printPage } from './printpage'

const TZ = 'America/New_York'
const T0 = Date.UTC(2026, 11, 28, 15, 30)
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: T0, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const base = (): MayorlyState => ((s) => ({ ...s, settings: { ...s.settings, calendar: { ...s.settings.calendar, tz: TZ } } }))(emptyState())
const at = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!
const add = (title: string, ledgerId: string | null = null): Action => ({ type: 'entry/add', title, ledgerId, estimateMin: null })

describe('a list on paper', () => {
  afterEach(() => sayLike({ h24: false }))

  it('has a box for each task and each step, with its title and the day it is due', () => {
    let s = run(base(), add('Water the ferns'), add('Book the dentist'))
    s = run(s, { type: 'entry/update', id: at(s, 'Book the dentist').id, patch: { due: Date.UTC(2027, 0, 5, 22) } }, { type: 'entry/update', id: at(s, 'Water the ferns').id, patch: { due: Date.UTC(2026, 11, 31, 4, 59) } }, { type: 'entry/subtask-add', id: at(s, 'Water the ferns').id, text: 'the one upstairs' }, { type: 'entry/subtask-add', id: at(s, 'Water the ferns').id, text: '- its saucer' })
    s = run(s, { type: 'entry/subtask-toggle', id: at(s, 'Water the ferns').id, subId: at(s, 'Water the ferns').subtasks![0].id })
    const html = printPage(s, 'Home', [{ title: null, tasks: s.entries }], T0)
    expect(html).toContain('<h1>Home</h1>')
    expect(html).toContain('Monday, December 28, 2026, 2 tasks')
    // The last minute of a day is the day; a time is said, in the person's own way, and another year too.
    expect(html).toContain('Due Wed, Dec 30<')
    expect(html).toContain('Due Tue, Jan 5, 2027, 5 PM')
    expect(html.match(/<span class="box">/g)).toHaveLength(4)
    expect(html).toContain('<span class="box">\u2713</span><span class="what">the one upstairs</span>')
    expect(html).toMatch(/margin-left:14pt"><span class="box"><\/span><span class="what">its saucer/)
    sayLike({ h24: true })
    expect(printPage(s, 'Home', [{ title: null, tasks: s.entries }], T0)).toContain('17:00')
  })

  it('names its groups and, in a list of several ledgers, whose each is', () => {
    let s = run(base(), { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action, add('Water the ferns', 'home'), add('Book the dentist'))
    const [ferns, dentist] = [at(s, 'Water the ferns'), at(s, 'Book the dentist')]
    const html = printPage(s, 'Today', [{ title: 'Late', tasks: [ferns] }, { title: 'Also planned for today', tasks: [dentist], at: new Map([[dentist.id, T0 + 3_600_000]]) }, { title: 'Nothing here', tasks: [] }], T0)
    expect(html.indexOf('<h2>Late</h2>')).toBeLessThan(html.indexOf('<h2>Also planned for today</h2>'))
    expect(html).not.toContain('Nothing here')
    expect(html).toContain('<div class="facts">HOM</div>')
    expect(html).toContain('<div class="facts">11:30 AM</div>')
    // Of one ledger alone it goes without saying.
    expect(printPage(s, 'Home', [{ title: null, tasks: [ferns] }], T0)).not.toContain('HOM')
  })

  it('has the sections of a ledger as headings, and says how much a task matters', () => {
    let s = run(base(), { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action, { type: 'section/add', ledgerId: 'home', name: 'Garden' }, add('Call about the boiler', 'home'), add('Mend the fence', 'home'))
    const [garden] = s.ledgers[0].sections!
    s = run(s, { type: 'entry/update', id: at(s, 'Mend the fence').id, patch: { sectionId: garden.id, level: 1 } })
    const html = printPage(s, 'Home', bySection(s, 'home', s.entries).map((g) => ({ title: g.section?.name ?? null, tasks: g.tasks })), T0)
    expect([html.indexOf('Call about the boiler'), html.indexOf('<h2>Garden</h2>'), html.indexOf('Mend the fence')].every((x, i, all) => x > (all[i - 1] ?? 0))).toBe(true)
    expect(html.match(/<div class="facts">[^<]*/g)).toEqual(['<div class="facts">p1'])
  })

  it('reads nothing in a title as its own, and loads and runs nothing', () => {
    const s = run(base(), add('<img src=x onerror=alert(1)> & "quotes"'))
    const html = printPage(s, '<b>Home</b>', [{ title: '<i>', tasks: s.entries }], T0)
    expect(html).not.toMatch(/<img|<b>|<i>|<script/)
    expect(html).toContain('&#60;img src=x onerror=alert(1)&#62; &#38; &#34;quotes&#34;')
    expect(html).toContain("default-src 'none'")
    expect(html).not.toMatch(/https?:|url\(/)
  })
})
