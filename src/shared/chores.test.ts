import { describe, expect, it } from 'vitest'
import { choresOf, cleanRepeat, reduce, sampleState, type Action, type Chore, type ChoreRepeat, type MayorlyState } from '@core/index'
import { choreLine, choreRefused, choresFrom as from, dayFor, dayText, doneText, filedText, isList, laterOf, movedBack, repeatText, whenOf } from './chores'

const chore = (title: string, i = 0): Chore => ({ id: `${title}-${i}`, title, createdAt: 0, seq: 1, askedAt: null, doneAt: null, removedAt: null })

/** A Tuesday. */
const TODAY = '2026-12-22'
const choresFrom = (text: string, list: Chore[]) => ((r) => ({ ...r, add: r.add.map((x) => x.title) }))(from(text, list, TODAY))
const week = (...days: number[]): ChoreRepeat => ({ every: 'week', n: 1, days })

describe('how often, in words', () => {
  it('reads every wording it writes itself', () => {
    const all: ChoreRepeat[] = [
      { every: 'day', n: 1 }, { every: 'day', n: 2 }, { every: 'day', n: 3 }, week(0), week(1, 3, 5), week(1, 2, 3, 4, 5), week(0, 6), week(2, 4), { every: 'week', n: 2, days: [6] }, { every: 'week', n: 2, days: [1, 4] }, { every: 'week', n: 3, days: [0] },
      { every: 'week', n: 2, days: [1, 2, 3, 4, 5] }, { every: 'month', n: 1, day: 1 }, { every: 'month', n: 1, day: 22 }, { every: 'month', n: 2, day: 3 }, { every: 'month', n: 3, day: 31 }, { every: 'month', n: 6, day: 12 },
    ]
    for (const r of all) expect(whenOf(repeatText(r), TODAY), repeatText(r)).toEqual({ repeat: r })
    expect(all.map(repeatText).slice(3, 11)).toEqual(['Every Sunday', 'Every Mon, Wed and Fri', 'Weekdays', 'Weekends', 'Every Tue and Thu', 'Every other Saturday', 'Every other week on Mon and Thu', 'Every 3 weeks on Sunday'])
    expect(repeatText(null)).toBe('One time')
    expect(whenOf('one time', TODAY)).toEqual({ repeat: null })
    expect(repeatText(cleanRepeat({ every: 'week', n: 1, days: [0, 1, 2, 3, 4, 5, 6] }))).toBe('Every day')
  })
  it('reads what somebody types', () => {
    const says: [string, string, ChoreRepeat | null, (string | null)?][] = [
      ['clean bathroom every Sunday', 'clean bathroom', week(0)],
      ['I need to clean bathroom every Sunday', 'Clean bathroom', week(0)],
      ['Every Sunday, clean the bathroom', 'clean the bathroom', week(0)],
      ['Vacuum on Mondays and Thursdays', 'Vacuum', week(1, 4)],
      ['Vacuum every mon, wed & fri', 'Vacuum', week(1, 3, 5)],
      ['Water the plants every 3 days', 'Water the plants', { every: 'day', n: 3 }],
      ['Water the plants every other day.', 'Water the plants', { every: 'day', n: 2 }],
      ['Dishes daily', 'Dishes', { every: 'day', n: 1 }],
      ['Dishes every night', 'Dishes', { every: 'day', n: 1 }],
      ['Change the sheets every other Saturday', 'Change the sheets', { every: 'week', n: 2, days: [6] }],
      ['Change the sheets every two weeks', 'Change the sheets', { every: 'week', n: 2, days: [2] }],
      ['Laundry weekly', 'Laundry', week(2)],
      ['Laundry once a week on Sunday', 'Laundry', week(0)],
      ['Change the air filter every 3 months', 'Change the air filter', { every: 'month', n: 3, day: 22 }],
      ['Pay the rent on the 1st of every month', 'Pay the rent', { every: 'month', n: 1, day: 1 }],
      ['Clean the oven monthly', 'Clean the oven', { every: 'month', n: 1, day: 22 }],
      ['Clean the gutters every year', 'Clean the gutters', { every: 'month', n: 12, day: 22 }],
      ['Take out the trash tomorrow', 'Take out the trash', null, '2026-12-23'],
      ['Take out the trash on Friday', 'Take out the trash', null, '2026-12-25'],
      ['Fix the lamp next Tuesday', 'Fix the lamp', null, '2026-12-29'],
      ['Fix the lamp in two days', 'Fix the lamp', null, '2026-12-24'],
      ['打扫浴室每周日', '打扫浴室', week(0)],
      ['每周一三五 浇花', '浇花', week(1, 3, 5)],
      ['每天洗碗', '洗碗', { every: 'day', n: 1 }],
    ]
    for (const [text, title, repeat, due] of says) expect(choreLine(text, TODAY), text).toEqual({ title, when: due === undefined ? { repeat } : { repeat, due } })
  })
  it('leaves alone what only looks like it', () => {
    for (const x of ['Dishes', 'Read the Sunday Times', 'Get ready for tomorrow', 'Buy a gift for Friday', 'Every Sunday', 'Sort the photos from Monday', 'Tidy the weekend bag', 'Fix the 台灯', 'Do it once', 'Return the book by Friday']) expect(choreLine(x, TODAY), x).toEqual({ title: x, when: null })
  })
  it('says a day as near as it is', () => {
    expect(['2026-12-22', '2026-12-23', '2026-12-27', '2026-12-29', '2027-01-10', '2027-12-22'].map((d) => dayText(d, TODAY))).toEqual(['Today', 'Tomorrow', 'Sunday', 'Dec 29', 'Jan 10', 'Dec 22, 2027'])
  })
})

describe('writing the chore list', () => {
  it('takes how often from each line of a pasted list', () => {
    expect(from('- Mop every Sunday\n- Dust', [], TODAY).add).toEqual([{ title: 'Mop', when: { repeat: week(0) } }, { title: 'Dust', when: null }])
  })
  it('takes one chore a line, tidied, and none twice', () => {
    expect(choresFrom('Dishes\r\n\n  water   the plants \nDISHES\n', [])).toEqual({ add: ['Dishes', 'water the plants'], note: null })
    expect(choresFrom('Dishes\nMop', [chore('dishes')])).toEqual({ add: ['Mop'], note: null })
  })
  it('says why nothing went on', () => {
    expect(choresFrom(' dishes ', [chore('Dishes')])).toEqual({ add: [], note: 'That one is on the list already.' })
    expect(choresFrom('dishes\ndishes', [chore('Dishes')]).note).toBe('Those are on the list already.')
    expect(choresFrom('  \n ', [])).toEqual({ add: [], note: null })
  })
  it('stops at what the list holds, and says so', () => {
    const list = Array.from({ length: 99 }, (_, i) => chore(`Chore ${i}`))
    expect(choresFrom('Mop\nDust', list)).toEqual({ add: ['Mop'], note: 'The list holds 100. Take some off first.' })
    expect(choresFrom('Mop', list)).toEqual({ add: ['Mop'], note: null })
  })
  it('leaves the bullets, boxes and numbers of a copied list behind, and nothing of a name', () => {
    const copied = '- [ ] Vacuum\n- [x] Mop\n\u2022 Dust\n1. Iron shirts\n2) Clean the fridge\n\u2610 Bins\n\u2714\ufe0f Bed\n---\n-\n2 loads of laundry\n3rd shelf\nRe-pot the fern'
    expect(choresFrom(copied, []).add).toEqual(['Vacuum', 'Mop', 'Dust', 'Iron shirts', 'Clean the fridge', 'Bins', 'Bed', '2 loads of laundry', '3rd shelf', 'Re-pot the fern'])
    // One line is as you wrote it.
    expect(choresFrom('- Dust', []).add).toEqual(['- Dust'])
  })
  it('says why a name is refused, and lets a chore keep its own', () => {
    const list = [chore('Dishes'), chore('Mop')]
    expect(choreRefused('dishes', list)).toBe('That one is on the list already.')
    expect(choreRefused('DISHES', list, list[0].id)).toBeNull()
    expect(choreRefused('Dust', Array.from({ length: 100 }, (_, i) => chore(`Chore ${i}`)))).toBe('The list holds 100. Take some off first.')
  })
  it('tells a pasted list from a pasted line', () => {
    expect(isList('Mop\nDust')).toBe(true)
    expect(isList('Mop  \r\n\r\n  Dust')).toBe(true)
    expect(isList('Mop\n')).toBe(false)
    expect(isList('Mop the hall')).toBe(false)
  })
})

describe('a chore put off, missed, moved', () => {
  const TODAY = '2026-12-21'
  const c = (over: Partial<Chore> = {}): Chore => ({ id: 'c', title: 'Wash the towels', createdAt: 0, doneAt: null, askedAt: null, removedAt: null, seq: 0, repeat: { every: 'week', n: 1, days: [0] }, due: '2026-12-20', ...over }) as Chore

  it('not today keeps the day it was for, and one ahead comes onto the list now', () => {
    expect(laterOf(c(), TODAY)).toMatchObject({ to: { off: '2026-12-22' } })
    expect(dayFor(c(), '2026-12-24', TODAY)).toEqual({ off: '2026-12-24' })
    expect(dayFor(c(), TODAY, TODAY)).toEqual({ off: null })
    expect(dayFor(c({ due: '2026-12-27' }), null, TODAY)).toEqual({ due: TODAY })
  })

  it('says how many more there are to do where they add up, and else when it is next', () => {
    expect(doneText(c({ adds: true, due: '2026-12-13' }), TODAY)).toBe('Done: Wash the towels. 2 more to do.')
    expect(doneText(c({ due: '2026-12-27' }), TODAY)).toBe('Done: Wash the towels. Next on Sunday.')
    expect(doneText(c({ repeat: null, due: null }), TODAY)).toBe('Done: Wash the towels.')
  })

  it('says what it is on the list as', () => {
    expect(filedText(c())).toBe('is a chore: every Sunday')
    expect(filedText(c({ adds: true }))).toBe('is a chore: every Sunday, and missed ones add up')
    expect(filedText(c({ repeat: null }))).toBe('is on the chore list')
  })

  it('goes back as it was when a move is taken back, with what the clerk learned of it', () => {
    let n = 0
    const ctx = { now: Date.UTC(2026, 11, 21, 15), newId: () => `n${++n}`, random: () => 0.5, device: 'here' }
    const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, ctx).state, s)
    const s = run(sampleState(ctx.now, ctx.newId), { type: 'entry/add', ledgerId: null, title: 'Dust the shelves' } as Action)
    const e = s.entries.at(-1)!
    const seen = (x: MayorlyState) => ({ entries: x.entries.map((y) => [y.id, y.title, y.ledgerId]).sort(), chores: choresOf(x).map((y) => [y.id, y.title]), rules: x.houseRules.map((y) => y.text) })
    const there = run(s, { type: 'entry/toChore', id: e.id })
    expect(seen(there).chores.map((y) => y[1])).toEqual([e.title])
    expect(seen(run(there, ...movedBack(s, there)))).toEqual(seen(s))
    const listed = run(s, { type: 'chore/add', title: 'Wash the towels', byClerk: true } as Action)
    const back = run(listed, { type: 'chore/toEntry', id: choresOf(listed)[0].id, ledgerId: s.ledgers[0].id })
    expect(choresOf(back)).toEqual([])
    expect(seen(run(back, ...movedBack(listed, back)))).toEqual(seen(listed))
  })
})
