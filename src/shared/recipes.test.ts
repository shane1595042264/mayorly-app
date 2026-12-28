import { describe, expect, it } from 'vitest'
import { emptyState, reduce, repeatText, type Action, type MayorlyState, type Recipe, type RecipeWhen } from '../core/index'
import { dayAt, epochOf } from '../core/when'
import { wallClock, zonedEpoch } from '../core/zone'
import { onRule, recipeAgain, recipeMakes, recipeNext, recipeOften, recipesDue, recipeSaid, recipeTyped, recipeWhen } from './recipes'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const at = (day: string, min: number) => epochOf({ day, min }, TZ)
const clock = (t: number) => `${dayAt(t, TZ)} ${wallClock(t, TZ).minutes}`
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = (when: RecipeWhen, more: Partial<Recipe> = {}) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, { type: 'recipe/add', recipe: { id: 'r', name: '', line: 'Water the ferns {date}', when, estimateMin: null, start: false, enabled: true, createdAt: NOW, ...more } })
}
const make = (s: MayorlyState, now: number) => recipesDue(s, now).reduce((x, d) => run(x, now, { type: 'recipe/run', ...d }), s)
const read = (t: string, m = 540) => recipeWhen(t, NOW, TZ, m)

describe('how often a recipe runs, in words', () => {
  it.each([
    ['every friday at 9', 'Every Friday at 9 AM', 'repeat'],
    ['weekdays', 'Weekdays, not on holidays, at 9 AM', 'daily'],
    ['every workday at 6:30am', 'Work days, not on holidays, at 6:30 AM', 'daily'],
    ['daily', 'Every day at 9 AM', 'daily'],
    ['every 2 weeks on mon at 5pm', 'Every other Monday at 5 PM', 'repeat'],
    ['monthly on the 1st', 'Every month on the 1st at 9 AM', 'repeat'],
    ['every 3 days', 'Every 3 days at 9 AM', 'repeat'],
  ])('%s', (t, said, kind) => {
    const w = read(t)!
    expect([recipeSaid(w), w.kind]).toEqual([said, kind])
    // What the box shows is read back as the same.
    if (w.kind === 'repeat') expect(repeatText((read(recipeOften(w)) as typeof w).repeat)).toBe(repeatText(w.repeat))
  })
  it.each(['sometimes', 'once', '', 'every friday until march 5'])('%j is not read', (t) => expect(read(t)).toBeUndefined())
  it('one on a rule that makes no sense is none', () => expect(onRule({ every: 'week', n: 1, days: [] }, '2026-12-28', 540)).toBeNull())
})

describe('when it runs', () => {
  it('each week and each month, once, whoever asks', () => {
    let s = world(read('every friday at 9')!)
    expect(recipesDue(s, NOW)).toEqual([])
    expect(clock(recipeNext(s, s.recipes[0], NOW)!.at)).toBe('2027-01-01 540')
    expect(recipesDue(s, at('2027-01-01', 539))).toEqual([])
    s = make(s, at('2027-01-01', 541))
    expect(s.entries.map((e) => [e.id, e.title])).toEqual([['recipe:r:2027-01-01', 'Water the ferns 1/1']])
    expect(recipesDue(s, at('2027-01-01', 600))).toEqual([])
    expect(recipeNext(s, s.recipes[0], at('2027-01-01', 600))!.day).toBe('2027-01-08')
    const m = world(read('every other month on the 31st at 8')!)
    expect([clock(recipeNext(m, m.recipes[0], NOW)!.at)]).toEqual(['2026-12-31 480'])
  })

  it('missed by a few days it is made up for, once, and never one from before it was there', () => {
    const s = world(read('every friday at 9')!)
    expect(recipesDue(s, at('2027-01-04', 480))).toEqual([{ id: 'r', day: '2027-01-01' }])
    expect(recipesDue(make(s, at('2027-01-04', 480)), at('2027-01-04', 481))).toEqual([])
    // Thrown away, it does not come again.
    const gone = run(make(s, at('2027-01-04', 480)), at('2027-01-04', 490), { type: 'entry/delete', id: 'recipe:r:2027-01-01' })
    expect(recipesDue(gone, at('2027-01-05', 480))).toEqual([])
    const month = world(read('every month on the 27th')!)
    expect(recipesDue(month, NOW)).toEqual([])
    expect(recipesDue(month, at('2027-02-05', 480))).toEqual([])
  })

  it('off, it makes nothing, and turned on again it makes up for nothing', () => {
    let s = world(read('every other friday at 9')!)
    const was = [recipeNext(s, s.recipes[0], NOW)!.day, recipeNext(s, s.recipes[0], at('2027-01-09', 0))!.day]
    expect(was).toEqual(['2027-01-01', '2027-01-15'])
    s = run(s, NOW, { type: 'recipe/update', id: 'r', patch: { enabled: false } })
    expect(recipesDue(s, at('2027-01-01', 600))).toEqual([])
    s = run(s, at('2027-01-04', 600), { type: 'recipe/update', id: 'r', patch: { enabled: true } })
    expect(recipesDue(s, at('2027-01-04', 601))).toEqual([])
    // The same Fridays as before.
    expect(recipeNext(s, s.recipes[0], at('2027-01-04', 601))!.day).toBe('2027-01-15')
    let d = world(read('every 3 days')!)
    d = run(d, NOW, { type: 'recipe/update', id: 'r', patch: { enabled: false } })
    d = run(d, at('2027-01-01', 600), { type: 'recipe/update', id: 'r', patch: { enabled: true } })
    expect(recipeNext(d, d.recipes[0], at('2027-01-01', 601))!.day).toBe('2027-01-03')
  })

  it('those saved before run as they did', () => {
    const s = world({ kind: 'daily', days: 'weekdays', at: 360, holidays: false })
    expect(recipesDue(s, NOW)).toEqual([{ id: 'r', day: '2026-12-28' }])
    expect(recipesDue(s, at('2026-12-28', 300))).toEqual([])
    // New Year's Day, a Friday.
    expect(recipesDue(s, at('2027-01-01', 600))).toEqual([])
    expect(recipeNext(make(s, at('2026-12-31', 600)), s.recipes[0], at('2026-12-31', 601))!.day).toBe('2027-01-04')
    const key = world({ kind: 'key', key: 'Alt+H' }, { start: true })
    expect([recipesDue(key, NOW), recipeNext(key, key.recipes[0], NOW), key.recipes[0].start]).toEqual([[], null, true])
  })
})

describe('what it makes', () => {
  it('its notes and its checklist come along, and another device makes the same', () => {
    const s = world(read('every monday at 9')!, { notes: 'The ones in the kitchen too', steps: ['Fill the can', ' ', 'Turn the pots'] })
    expect(s.recipes[0].steps).toEqual(['Fill the can', 'Turn the pots'])
    const [a, b] = [make(s, NOW), make(s, NOW + 60_000)]
    expect(a.entries[0]).toMatchObject({ notes: 'The ones in the kitchen too', subtasks: [{ text: 'Fill the can', done: false }, { text: 'Turn the pots', done: false }] })
    expect(b.entries[0].subtasks).toEqual(a.entries[0].subtasks)
  })

  it('changed by hand, it keeps its place and its name', () => {
    let s = world(read('every monday at 9')!, { name: 'Ferns' })
    s = run(s, NOW, { type: 'recipe/add', recipe: { ...s.recipes[0], id: 'q', name: 'Second' } })
    s = run(s, NOW, { type: 'recipe/update', id: 'r', patch: { when: read('monthly on the 1st at 8')!, notes: 'All of them', steps: ['One'], estimateMin: 25 } })
    expect(s.recipes.map((r) => r.name)).toEqual(['Ferns', 'Second'])
    expect(s.recipes[0]).toMatchObject({ when: { kind: 'repeat', at: 480, repeat: { every: 'month', n: 1, day: 1 } }, notes: 'All of them', steps: ['One'], estimateMin: 25 })
    s = run(s, NOW, { type: 'recipe/update', id: 'r', patch: { notes: '', steps: [] } })
    expect([s.recipes[0].notes, s.recipes[0].steps]).toEqual([undefined, undefined])
    // What is no recipe any more is refused, and the one there was stays.
    expect(run(s, NOW, { type: 'recipe/update', id: 'r', patch: { line: ' ' } }).recipes).toEqual(s.recipes)
  })
  it('says the next one before it is made', () => {
    let s = world(read('every friday at 9')!, { line: 'HOM: Water the ferns {date}', estimateMin: 25, steps: ['Fill the can', 'Turn the pots'] })
    s = run(s, NOW, { type: 'ledger/create', name: 'Home', code: 'HOM', criterion: 'the house', theme: 'moss' } as never)
    const r = s.recipes[0]
    expect(recipeMakes(s, r, NOW)).toBe('Next Friday at 9 AM: Water the ferns 1/1, in HOM, 25 min, 2 steps')
    expect(recipeMakes(s, { ...r, when: read('daily', 600)!, steps: [], line: 'Sweep' }, NOW)).toBe('At once, for today: Sweep, in the tray, 25 min')
    expect(recipeMakes(s, { ...r, when: { kind: 'key', key: 'Alt+H' }, start: true, estimateMin: null, steps: ['One'] }, NOW)).toBe('Pressed today: Water the ferns 12/28, in HOM, 1 step, and started')
    expect(recipeMakes(s, { ...r, line: ' ' }, NOW)).toBe('')
    // As the line itself will be read: under a heading there, and how much it matters.
    s = run(s, NOW, { type: 'section/add', ledgerId: s.ledgers[0].id, name: 'Garden' })
    const g = { ...r, line: 'home/garden: Water the ferns p2', steps: [] }
    expect(recipeMakes(s, g, NOW)).toBe('Next Friday at 9 AM: Water the ferns, in HOM, Garden, priority 2, 25 min')
    s = run(s, NOW, { type: 'recipe/update', id: 'r', patch: { line: g.line } }, { type: 'recipe/run', id: 'r', day: '2027-01-01' })
    expect(s.entries.at(-1)).toMatchObject({ title: 'Water the ferns', level: 2, sectionId: s.ledgers[0].sections![0].id })
  })

  it('goes on counting its weeks when only its time is changed', () => {
    const was = read('every other friday at 9')!
    const later = recipeWhen(recipeTyped(was), at('2027-01-05', 0), TZ, 600)!
    expect(later).toMatchObject({ from: '2027-01-08', at: 600 })
    expect(recipeAgain(was, later)).toMatchObject({ from: '2027-01-01', at: 600 })
    expect(recipeAgain(was, read('every friday at 9')!)).toMatchObject({ repeat: { n: 1 } })
  })
})
