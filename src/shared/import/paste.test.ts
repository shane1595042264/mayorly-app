import { describe, expect, it } from 'vitest'
import { choresOf, emptyState, reduce, type Action, type Ledger, type MayorlyState } from '../../core/index'
import { pasted, takenBack, tasksIn } from './index'

const NOW = Date.UTC(2026, 11, 28, 16)
let n = 0
const newId = () => `n${++n}`
function state(): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  s.ledgers = [['h', 'Home', 'HOM'], ['g', 'Garden', 'GRD']].map(([id, name, code]): Ledger => ({ id, name, code, criterion: '', glyph: 'folder', handWritten: true, createdAt: 0 }))
  return s
}
const paste = (text: string, typed = '') => pasted(state(), text, typed, NOW, newId)!

describe('a list pasted where a task is typed', () => {
  it('is a task a line, in the ledger the line or its heading names, else in the tray', () => {
    const p = paste('Home:\n- Dishes ~20\n- garden: water the ferns\n\nTrip:\n- [x] Towels\n- Passport\n  - photo')
    expect(p.count).toBe(4)
    expect(tasksIn(p.many).map((x) => [x.title, x.ledgerId, x.estimateMin, x.checklist, x.doneAt])).toEqual([['Dishes', 'h', 20, [], undefined], ['water the ferns', 'g', null, [], undefined], ['Trip: Towels', null, null, [], NOW], ['Trip: Passport', null, null, ['photo'], undefined]])
    expect(p.many.some((a) => a.type === 'ledger/create')).toBe(false)
  })
  it('has a chore and something for the couch go where they say, and all of it comes back out', () => {
    const p = paste('chore: mop every Sunday\ncouch: The long film\nDentist')
    expect(p.many.map((a) => a.type)).toEqual(['chore/add', 'leisure/add', 'entry/import'])
    const run = (s: MayorlyState, as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId, random: () => 0.5, device: 'here' }).state, s)
    const after = run(state(), p.many.filter((a) => a.type !== 'entry/import') as Action[])
    expect([choresOf(after)[0].title, after.leisure[0].title]).toEqual(['mop', 'The long film'])
    const is = run(after, takenBack({ actions: p.many }, after))
    expect([choresOf(is).length, is.leisure.filter((x) => x.archivedAt === null).length]).toEqual([0, 0])
  })
  it('keeps the day a line says, how long and how often, as a line typed by itself does', () => {
    const lines = ['Call the vet Friday', 'Water the ferns every Sunday', 'Book the dentist by Jan 5 at 3pm ~15', 'remind me to turn the oven off at 6pm', 'Fold the towels 20 min', 'Read chapter 3']
    const day = (t: number | null | undefined) => (t ? new Date(t).toLocaleString('sv', { timeZone: 'America/Chicago' }).slice(0, 16) : null)
    const made = (as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId, random: () => 0.5, device: 'here' }).state, state()).entries
      .map((e) => [e.title, day(e.notBefore), day(e.due), e.estimateMin, e.repeat?.every ?? null, day(e.remindAt)])
    expect(made(paste(lines.map((l) => `- ${l}`).join('\n')).many)).toEqual(made(lines.map((text) => ({ type: 'entry/capture', text }))))
    expect(tasksIn(paste('- towels\n- passport', 'pack for the trip by Friday').one).map((x) => [x.title, day(x.due), x.checklist.length])).toEqual([['pack for the trip', '2027-01-01 23:59', 2]])
  })
  it('goes under the headings a ledger has, by its own words or by those over it, and starts none', () => {
    const s = reduce(state(), { type: 'section/add', ledgerId: 'h', name: 'Kitchen' }, { now: NOW, newId, random: () => 0.5, device: 'here' }).state
    const p = pasted(s, '# Lists\n\n## Home\n\n- Dishes p1\n\n### Kitchen\n\n- Mop ~20 p2\n- p1 cable for the hall\n\n### Attic\n\n- Boxes\n- home/kit: oven friday p3\n\n## Garden\n\n- Ferns', '', NOW, newId)!
    const at = s.ledgers[0].sections![0].id
    expect(tasksIn(p.many).map((x) => [x.title, x.ledgerId, x.sectionId ?? null, x.level ?? null, x.notes])).toEqual([
      ['Dishes', 'h', null, 1, ''], ['Mop', 'h', at, 2, ''], ['p1 cable for the hall', 'h', at, null, ''], ['Boxes', 'h', null, null, 'Was in: Attic'], ['oven', 'h', at, 3, ''], ['Ferns', 'g', null, null, ''],
    ])
    expect(p.many.map((a) => a.type)).toEqual(['entry/import'])
    expect(tasksIn(pasted(s, 'Passport\nTowels', 'home/kitchen: pack p2', NOW, newId)!.one).map((x) => [x.title, x.ledgerId, x.sectionId, x.level])).toEqual([['pack', 'h', at, 2]])
  })
  it('is new each time, also what is there already', () => {
    const [a, b] = [paste('Dishes\nBins'), paste('Dishes\nBins')].map((p) => tasksIn(p.many).map((x) => x.id))
    expect(new Set([...a, ...b]).size).toBe(4)
  })
  it('can be one task with the lines under it, called what is in the box, over the list, or first on it', () => {
    const one = (text: string, typed?: string) => tasksIn(paste(text, typed).one).map((x) => [x.title, x.ledgerId, x.checklist])
    expect(one('- Passport\n  - photo\n- [x] Towels', 'home: pack for the trip')).toEqual([['pack for the trip', 'h', ['Passport', '- photo', '[x] Towels']]])
    expect(one('Trip:\n- Passport\n- Towels')).toEqual([['Trip', null, ['Passport', 'Towels']]])
    expect(one('Trip\nPassport\nTowels')).toEqual([['Trip', null, ['Passport', 'Towels']]])
    expect(one('- Passport\n- Towels\n- Hat')).toEqual([['Passport and 2 more', null, ['Passport', 'Towels', 'Hat']]])
  })
  it('is no list with one thing on it', () => {
    expect(pasted(state(), 'Dishes\n', '', NOW, newId)).toBeNull()
  })
})
