import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyState, hitOf, searchAll, searchEntries, type Entry, type Found, type Hit, type Ledger, type MayorlyState } from './index'
import { years } from './scale.fixture'

const NOW = new Date('2026-10-09T09:00:00').getTime()
const DAY = 86_400_000

const ledger = (id: string, name: string, code: string, criterion = ''): Ledger => ({ id, name, code, criterion, glyph: 'book', handWritten: true, createdAt: 0 })
const entry = (id: string, title: string, more: Partial<Entry> = {}): Entry => ({ id, title, ledgerId: 'home', estimateMin: null, order: 0, createdAt: 0, doneAt: null, tomatoes: 0, ...more })

/** A bit of everything, about ferns and a dentist. */
function house(): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers = [ledger('home', 'Home', 'HOM', 'Repairs, the garden, anything with a tap in it.'), ledger('legal', 'Legal', 'LGL', 'Leases and forms.')]
  s.entries = [
    entry('e1', 'Repot the fern', { order: 1 }),
    entry('e2', 'Book the dentist', { order: 2, notes: 'Ask whether the fern in the waiting room is real. They open at 8.' }),
    entry('e3', 'Review lease renewal', { order: 3, ledgerId: 'legal', subtasks: [{ id: 't1', text: 'Read clause 11/20 again', done: false }], cues: ['When the kettle boils'] }),
    entry('c1', 'Water the ferns', { doneAt: NOW - 2 * DAY }),
    entry('c2', 'Water the ferns', { doneAt: NOW - 9 * DAY }),
    entry('c3', 'Sweep the café terrace', { doneAt: NOW - DAY }),
  ]
  s.trash = [{ ...entry('x1', 'Buy a fern stand'), deletedAt: NOW - DAY }]
  s.leisure = [
    { id: 'l1', title: 'Fern documentary', createdAt: 0, archivedAt: null, cues: [] },
    { id: 'l2', title: 'Old gardening show', createdAt: 0, archivedAt: NOW - 3 * DAY, cues: [] },
  ]
  s.chores = [{ id: 'chore:mist the fern', title: 'Mist the fern', createdAt: 0, seq: 1, askedAt: null, doneAt: null, removedAt: null }] as unknown as MayorlyState['chores']
  s.calendar.events = [
    { id: 'v1', title: 'Fern society', start: NOW + DAY, end: NOW + DAY + 3_600_000, origin: 'user', entryId: null, createdAt: 0, seq: 0, note: 'Bring the kettle' },
    { id: 'v2', title: 'Repot the fern', start: NOW + DAY, end: NOW + DAY + 3_600_000, origin: 'user', entryId: 'e1', createdAt: 0, seq: 0 },
  ]
  s.calendar.feeds = [{ id: 'f1', label: 'Work calendar', titles: true, createdAt: 0, lastFetchedAt: null }, { id: 'f2', label: 'Other', titles: false, createdAt: 0, lastFetchedAt: null }] as unknown as MayorlyState['calendar']['feeds']
  s.calendar.external = [-7, 0, 7, 14].map((d) => ({ id: `f1:standup:${d}`, feedId: 'f1', title: 'Standup', start: NOW + d * DAY + 3_600_000, end: NOW + d * DAY + 5_400_000, allDay: false, free: false }))
  s.market = [{ id: 'm1', title: 'A new fern', price: 12, note: 'Only after the lease is signed', createdAt: 0, archivedAt: null }]
  s.supersets = [{ id: 's1', name: 'Garden rounds', slots: [], rounds: 0, restMin: 5, roundRestMin: 15, order: 'fixed', onClear: 'next-slot' }]
  s.recipes = [{ id: 'r1', name: 'Morning', when: { kind: 'daily', days: 'everyday', at: 480, holidays: true }, line: 'water the seedlings', estimateMin: null, start: false, enabled: true, createdAt: 0 }]
  s.houseRules = [{ id: 'h1', text: 'Anything about ferns goes to Home.', createdAt: 0 }]
  return s
}
const ask = (s: MayorlyState, q: string, more = {}) => searchAll(s, q, { now: NOW, ...more }).found
const ids = (f: Found[]) => f.map((x) => x.id)
const marked = (h: Hit | null) => h?.pieces.filter((p) => p.on).map((p) => p.text)
const text = (h: Hit | null) => h?.pieces.map((p) => p.text).join('')

afterEach(() => { vi.restoreAllMocks() })

describe('one search over everything', () => {
  it('finds a word wherever it was written, what is to be done first and what was thrown away last', () => {
    const found = ask(house(), 'fern')
    expect(found[0]).toMatchObject({ id: 'l1', kind: 'couch', place: 'Couch' })
    expect(ids(found).slice(0, 3)).toEqual(['l1', 'e1', 'e2'])
    expect(new Set(found.map((x) => x.kind))).toEqual(new Set(['entry', 'couch', 'chore', 'event', 'market', 'rule', 'cleared', 'trash']))
    expect(found.at(-1)).toMatchObject({ id: 'x1', kind: 'trash', place: 'Trash', at: NOW - DAY })
    // Of those that are over, the last one first.
    expect(ids(found.filter((x) => x.kind === 'cleared'))).toEqual(['c1', 'c2'])
    // A pin is the task it is of.
    expect(ids(found)).not.toContain('v2')
  })

  it('says where each thing is', () => {
    const s = house()
    const place = (q: string) => ask(s, q)[0]?.place
    expect(place('lease renewal')).toBe('Legal')
    expect(place('mist')).toBe('Chores')
    expect(place('society')).toBe('Calendar')
    expect(place('garden rounds')).toBe('Supersets')
    expect(place('seedlings')).toBe('Recipes')
    expect(place('goes to home')).toBe('House rules')
    expect(place('terrace')).toBe('History')
    expect(ask(s, 'gardening')[0]).toMatchObject({ id: 'l2', off: true, at: NOW - 3 * DAY })
  })

  it('takes the words in any order, small ones left out, capitals and accents alike', () => {
    const s = house()
    expect(ids(ask(s, 'ferns WATER the'))).toEqual(['c1', 'c2'])
    expect(ids(ask(s, 'cafe sweep'))).toEqual(['c3'])
    expect(ids(ask(s, 'CAFÉ'))).toEqual(['c3'])
  })

  it('finds a word in notes, a checklist or a switch rule and shows which', () => {
    const s = house()
    const note = ask(s, 'waiting fern')[0]
    expect(note).toMatchObject({ id: 'e2', hit: { in: 'notes' } })
    expect(marked(note.hit)).toEqual(['fern', 'waiting'])
    const step = ask(s, 'clause 11/20')[0]
    expect(step).toMatchObject({ id: 'e3', hit: { in: 'checklist' } })
    expect(marked(step.hit)).toEqual(['clause', '11/20'])
    expect(ask(s, 'kettle').map((x) => [x.id, x.hit?.in])).toEqual([['e3', 'switch'], ['v1', 'notes']])
    // What its title says needs no showing.
    expect(ask(s, 'dentist')[0].hit).toBeNull()
  })

  it('shows a line around the words of a long note, and marks them as they are written', () => {
    const s = house()
    s.entries[1].notes = `${'Nothing of note here. '.repeat(30)}The Crème-brûlée torch, and then more. ${'And on it goes. '.repeat(30)}`
    const { hit } = ask(s, 'cremebrulee')[0]
    expect(marked(hit)).toEqual(['Crème-brûlée'])
    expect(text(hit)!.length).toBeLessThan(120)
    expect(text(hit)).toMatch(/^\u2026.*\u2026$/)
  })

  it('reads Chinese, which has no spaces', () => {
    const s = house()
    s.entries.push(entry('z1', '给蕨类浇水', { notes: '周末再去看牙医然后买花盆' }), entry('z2', '洗碗', { doneAt: NOW - DAY }))
    expect(ids(ask(s, '浇水'))).toEqual(['z1'])
    expect(ids(ask(s, '洗碗'))).toEqual(['z2'])
    expect(marked(ask(s, '牙医')[0].hit)).toEqual(['牙医'])
  })

  it('keeps to a ledger that is written in front, and knows the kinds by their names', () => {
    const s = house()
    expect(ids(ask(s, 'legal: lease'))).toEqual(['e3'])
    expect(ids(ask(s, '#home lease'))).toEqual([])
    expect(ids(ask(s, 'trash'))).toEqual(['x1'])
    expect(ask(s, 'HOM').map((x) => x.kind)).toContain('ledger')
  })

  it('forgives a typo, or a word too many, only where nothing has the words', () => {
    const s = house()
    expect(ids(ask(s, 'dentits'))).toEqual(['e2'])
    expect(ids(ask(s, 'sweep terrace quickly'))).toEqual(['c3'])
    expect(ids(ask(s, 'nothing like it'))).toEqual([])
    s.entries.push(entry('e9', 'Dentits, a novel'))
    expect(ids(ask(s, 'dentits'))).toEqual(['e9'])
  })

  it('takes one of a series on an outside calendar, the next that comes, and none that hides its titles', () => {
    const s = house()
    s.calendar.external.push({ id: 'f2:x:1', feedId: 'f2', title: 'Busy', start: NOW, end: NOW + 1, allDay: false, free: false })
    expect(ask(s, 'standup').map((x) => [x.id, x.place])).toEqual([['f1:standup:0', 'Work calendar']])
    expect(ask(s, 'busy').filter((x) => x.kind === 'event')).toEqual([])
    expect(searchAll(s, 'standup', { now: NOW + 30 * DAY }).found.map((x) => x.id)).toEqual(['f1:standup:14'])
  })

  it('finds an event of yours that comes back once, at its next day, and one of it that was given words of its own', () => {
    const s = house()
    const start = NOW - 3 * DAY
    s.calendar.events.push({ id: 'choir', title: 'Choir practice', start, end: start + 3_600_000, origin: 'user', entryId: null, createdAt: 0, seq: 0, repeat: { every: 'week', n: 1, days: [2] }, tz: 'America/Chicago' } as MayorlyState['calendar']['events'][number])
    const found = ask(s, 'choir')
    expect(found).toHaveLength(1)
    expect(found[0].id).toMatch(/^choir@2026-10-13$/)
    s.calendar.events.push({ ...s.calendar.events.at(-1)!, id: 'choir@2026-10-20', start: NOW + 11 * DAY, end: NOW + 11 * DAY + 3_600_000, repeat: undefined, note: 'Bring the red folder' })
    expect(ask(s, 'folder').map((x) => x.id)).toEqual(['choir@2026-10-20'])
  })

  it('counts them all and gives so many of a kind, without what is shown already', () => {
    const s = house()
    const { found, total } = searchAll(s, 'water ferns', { now: NOW, each: 1 })
    expect(ids(found)).toEqual(['c1'])
    expect(total).toEqual({ cleared: 2 })
    expect(ids(ask(s, 'repot', { but: new Set(['e1']) }))).toEqual([])
  })

  it('looks for nothing where nothing was typed', () => {
    for (const q of ['', '  ', '...', '20m']) expect(ask(house(), q)).toEqual([])
  })
})

describe('the history, by the same rules', () => {
  it('keeps the order of the list and all of it where nothing is typed', () => {
    const s = house()
    const done = s.entries.filter((e) => e.doneAt !== null)
    expect(searchEntries(done, '', s.ledgers)).toBe(done)
    expect(searchEntries(done, 'FERNS water', s.ledgers).map((e) => e.id)).toEqual(['c1', 'c2'])
    expect(searchEntries(done, 'cafe', s.ledgers).map((e) => e.id)).toEqual(['c3'])
    expect(searchEntries(done, 'terace', s.ledgers).map((e) => e.id)).toEqual(['c3'])
    expect(searchEntries(done, '?!', s.ledgers)).toEqual([])
  })

  it('says which words are under the title', () => {
    const s = house()
    expect(hitOf(s.entries[0], 'fern', s.ledgers)).toBeNull()
    expect(marked(hitOf(s.entries[1], 'dentist open', s.ledgers))).toEqual(['open'])
  })
})

describe('years of it', () => {
  it('folds each text once, for every key and for a new copy of the same account', () => {
    const { s, now } = years()
    // Titles, a few notes, a checklist.
    s.entries.slice(0, 500).forEach((e, i) => { e.notes = `The big one by window ${i}` })
    const folds = vi.spyOn(String.prototype, 'normalize')
    const count = () => { const n = folds.mock.calls.length / 2; folds.mockClear(); return n }
    expect(searchAll(s, 'w', { now }).total.cleared).toBe(4700)
    const first = count()
    expect(first).toBeGreaterThan(5000)
    expect(first).toBeLessThan(6000)
    for (const q of ['wa', 'wat', 'water', 'water 4', 'water 49', 'window 49']) expect(searchAll(s, q, { now, limit: 12 }).found.length).toBeGreaterThan(0)
    // The words typed, and the notes it shows.
    expect(count()).toBeLessThan(400)
    const copy = structuredClone(s)
    searchAll(copy, 'water 499', { now })
    expect(count()).toBeLessThan(50)
  })

  it('never goes through the log for a key', () => {
    const { s, now } = years()
    let reads = 0
    const segments = new Proxy(s.segments, { get(of, key) { if (typeof key === 'string' && /^\d+$/.test(key)) reads++; return Reflect.get(of, key) } })
    const st = { ...s, segments }
    searchAll(st, 'water', { now })
    reads = 0
    for (const q of ['ferns', 'ferns 1', 'ferns 12']) searchAll(st, q, { now })
    expect(reads).toBeLessThan(s.segments.length / 10)
  })

  it('puts what was worked on last in front', () => {
    const { s, now } = years()
    const last = s.segments.findLast((x) => x.kind === 'focus' && s.entries.some((e) => e.id === x.entryId && e.doneAt === null))!
    expect(searchAll(s, 'water', { now }).found[0].id).toBe(last.entryId)
  })
})
