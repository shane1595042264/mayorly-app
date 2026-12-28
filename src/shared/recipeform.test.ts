import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState, type Recipe } from '../core/index'
import { zonedEpoch } from '../core/zone'
import { recipeBoxes, recipeLike, recipePatch, recipeSeen, settledBoxes, type RecipeBoxes } from './recipeform'
import { recipeWhen } from './recipes'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, { type: 'ledger/create', name: 'Home', criterion: '', glyph: 'house' })
}
const seen = (s: MayorlyState, b: Partial<RecipeBoxes>, was?: Recipe) => recipeSeen(s, { ...recipeBoxes(was), ...b }, { id: 'r', was, now: NOW, ask: 'Only when asked' })
const kept = (more: Partial<Recipe>): Recipe => ({ id: 'r', name: 'Ferns', line: 'Water the ferns', when: { kind: 'key', key: 'Alt+1' }, estimateMin: null, start: true, enabled: true, createdAt: 5, ...more })

describe('a recipe in the boxes of a form', () => {
  it('opens as it was kept, and comes out the same when nothing was touched', () => {
    const s = world()
    const all: Recipe[] = [
      kept({ when: { ...recipeWhen('every other friday at 5pm', NOW, TZ, 540)! }, start: false, estimateMin: 20, notes: 'The ones by the window', steps: ['Rinse the can', 'Turn them'] }),
      kept({ when: { kind: 'daily', days: 'workdays', at: 390, holidays: true }, start: false }),
      kept({}),
      kept({ when: { kind: 'daily', days: 'everyday', at: 540, holidays: true }, start: false, enabled: false }),
    ]
    for (const r of all) {
      const made = run(s, { type: 'recipe/add', recipe: r })
      const { next, problem } = seen(made, {}, made.recipes[0])
      expect(problem).toBe('')
      expect(run(made, { type: 'recipe/update', id: 'r', patch: recipePatch(next!) }).recipes[0]).toEqual(made.recipes[0])
    }
  })
  it('says the next one it would make, and with too little said what is missing', () => {
    const s = world()
    expect(seen(s, { line: 'HOM: Water the ferns {date}', often: 'every friday at 5pm' }).makes).toBe('Next Friday at 5 PM: Water the ferns 1/1, in HOM')
    expect(seen(s, { line: 'Water the ferns', often: 'now and then' })).toMatchObject({ next: null, problem: expect.stringContaining('Say how often') })
    expect(seen(s, { line: 'Water the ferns', time: '' }).problem).toBe('Say at what time.')
    expect(seen(s, { line: 'Water the ferns', kind: 'key' }).problem).toBe('Press the key it is made with.')
    // An empty form scolds nobody.
    expect(seen(s, {}).problem).toBe('')
  })
  it('one to be asked for is kept off, and keeps its days for the day it is on again', () => {
    const s = world()
    const { next, makes } = seen(s, { line: 'Pack for the trip', kind: 'ask', often: 'every friday' })
    expect([makes, next!.enabled, next!.when.kind]).toEqual(['Only when asked', false, 'repeat'])
    const again = recipeBoxes(next!)
    expect([again.kind, again.often]).toEqual(['ask', 'every Friday'])
  })
  it('a time typed with how often goes to its own box as the cursor leaves', () => {
    const { read } = seen(world(), { line: 'x', often: 'Every other friday at 5pm', time: '09:00' })
    expect(settledBoxes(read!)).toEqual({ often: 'every other Friday', time: '17:00' })
  })
  it('a list pasted into the checklist loses its marks', () => {
    expect(seen(world(), { line: 'x', steps: '- Rinse the can\n2. Turn them\n\n  * Done? ' }).next!.steps).toEqual(['Rinse the can', 'Turn them', 'Done?'])
  })
  it('a task kept as one waits to be asked, with its ledger in front and its steps unticked', () => {
    let s = run(world(), { type: 'entry/capture', text: 'home: Clean the oven ~30' })
    const e = s.entries[0]
    s = run(s, { type: 'entry/subtask-add', id: e.id, text: 'Open a window' })
    s = run(s, { type: 'entry/subtask-toggle', id: e.id, subId: s.entries[0].subtasks![0].id })
    const like = recipeLike(s, s.entries[0])
    expect(like).toMatchObject({ line: `${s.ledgers[0].code}: Clean the oven`, estimateMin: 30, steps: ['Open a window'] })
    const made = run(s, { type: 'recipe/add', recipe: recipeSeen(s, recipeBoxes(undefined, like), { id: 'k', now: NOW, ask: '' }).next! }, { type: 'recipe/run', id: 'k', day: '2026-12-28' })
    expect(made.entries.at(-1)).toMatchObject({ title: 'Clean the oven', ledgerId: s.ledgers[0].id, estimateMin: 30, subtasks: [{ text: 'Open a window', done: false }] })
  })
})
