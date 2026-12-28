import { describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState, type Recipe } from '@core/index'
import { recipeTyped, recipeWhen } from '../shared/recipes'
import { zonedEpoch } from '../core/zone'

const app = vi.hoisted(() => ({ front: (_: { isActive: boolean }) => {}, hears: () => {}, asked: 0 }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async (_: string, f: typeof app.front) => { app.front = f; return { remove() {} } } } }))
vi.mock('./account', () => ({ freshAccount: () => { app.asked++; return new Promise<void>((yes) => { app.hears = yes }) } }))
import { keyName, makeNow, oftenWords, recipeNextText, recipesLine, recipeWhenText, runDue, startRecipes } from './recipes'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const DAY = '2026-12-28'
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state, s)
const recipe = (more: Partial<Recipe> = {}): Recipe => ({ id: 'r', name: 'Ferns', line: 'Water the ferns {date}', when: { kind: 'daily', days: 'everyday', at: 360, holidays: true }, estimateMin: null, start: false, enabled: true, createdAt: 0, ...more })
const world = (...rs: Recipe[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, ...rs.map((r): Action => ({ type: 'recipe/add', recipe: r })))
}
/** An engine as far as the recipes know one. */
const phone = (s: MayorlyState) => ({ state: s, said: [] as string[], dispatch(a: Action) { this.said.push(a.type); this.state = run(this.state, a); return [] as never } })

describe('recipes made by a phone', () => {
  it('makes what is due once, however often it looks, and none beside one a computer made', () => {
    const mine = phone(world(recipe()))
    runDue(mine, NOW)
    runDue(mine, NOW + 60_000)
    expect([mine.said, mine.state.entries.map((e) => e.id)]).toEqual([['recipe/run'], [`recipe:r:${DAY}`]])
    const theirs = phone(run(world(recipe()), { type: 'recipe/run', id: 'r', day: DAY }))
    runDue(theirs, NOW)
    expect(theirs.said).toEqual([])
  })
  it('makes nothing for one that is off, on a key, not due yet, or thrown away today', () => {
    const quiet = phone(world(recipe({ enabled: false }), recipe({ id: 'k', when: { kind: 'key', key: 'Alt+1' } }), recipe({ id: 'l', when: { kind: 'daily', days: 'everyday', at: 1200, holidays: true }, createdAt: NOW })))
    runDue(quiet, NOW)
    expect(quiet.said).toEqual([])
    const thrown = phone(run(world(recipe()), { type: 'recipe/run', id: 'r', day: DAY }, { type: 'entry/delete', id: `recipe:r:${DAY}` }))
    runDue(thrown, NOW)
    expect(thrown.state.entries).toEqual([])
  })
})

describe('while Mayorly is open on the phone', () => {
  it('the account is heard first, then each minute is enough, and nothing is made behind the lock', async () => {
    vi.useFakeTimers({ now: NOW })
    const settle = () => vi.advanceTimersByTimeAsync(0)
    const engine = phone(world(recipe(), recipe({ id: 'l', when: { kind: 'daily', days: 'everyday', at: 10 * 60 + 32, holidays: true } })))
    startRecipes(engine as never)
    await vi.advanceTimersByTimeAsync(3000)
    expect(engine.state.entries).toEqual([])
    app.hears()
    await settle()
    expect(engine.state.entries.map((e) => e.id)).toEqual([`recipe:r:${DAY}`])
    app.front({ isActive: false })
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(engine.state.entries.length).toBe(1)
    // Back: again the account first, which here has the other one already.
    app.front({ isActive: true })
    engine.state = run(engine.state, { type: 'recipe/run', id: 'l', day: DAY }, { type: 'entry/delete', id: `recipe:l:${DAY}` })
    app.hears()
    await settle()
    await vi.advanceTimersByTimeAsync(2 * 60_000)
    expect([engine.state.entries.length, app.asked]).toEqual([1, 2])
    vi.useRealTimers()
  })
})

describe('one made by hand', () => {
  it('is the same one a computer would make today, and there is one a day', () => {
    const s = world(recipe({ enabled: false }))
    const one = makeNow(s, s.recipes[0], NOW)
    expect(one).toEqual({ act: { type: 'recipe/run', id: 'r', day: DAY }, entryId: `recipe:r:${DAY}` })
    const made = run(s, (one as { act: Action }).act)
    expect(made.entries[0].title).toBe('Water the ferns 12/28')
    expect(makeNow(made, s.recipes[0], NOW)).toMatchObject({ no: "Today's one is there already.", thrown: false })
    expect(makeNow(run(made, { type: 'entry/complete', id: made.entries[0].id }), s.recipes[0], NOW)).toMatchObject({ no: "Today's one is done already." })
    expect(makeNow(run(made, { type: 'entry/delete', id: made.entries[0].id }), s.recipes[0], NOW)).toMatchObject({ no: "Today's one is in the trash.", thrown: true })
  })
})

describe('what the list says', () => {
  it('names when each runs, and a key as a computer has it', () => {
    const s = world()
    const friday = recipe({ when: recipeWhen('every friday at 5pm', NOW, TZ, 540)! })
    expect([recipeWhenText(friday), recipeNextText(s, friday, NOW)]).toEqual(['Every Friday at 5 PM', 'Next Friday at 5 PM: Water the ferns 1/1, in the tray'])
    const key = recipe({ when: { kind: 'key', key: 'Alt+Shift+1' }, start: true })
    expect([recipeWhenText(key), recipeNextText(s, key, NOW)]).toEqual(['Alt or Option + Shift + 1 on a computer', 'Makes Water the ferns 12/28, in the tray'])
    expect(recipeWhenText({ ...friday, enabled: false })).toBe('When you ask')
    expect(keyName('CmdOrCtrl+K')).toBe('Cmd or Ctrl + K')
  })
  it('counts them, and how many come by themselves', () => {
    expect(recipesLine(world())).toBe('Tasks that make themselves on their days')
    expect(recipesLine(world(recipe()))).toBe('1 recipe, all on their days')
    expect(recipesLine(world(recipe(), recipe({ id: 'b', enabled: false })))).toBe('2 recipes, 1 on its days')
    expect(recipesLine(world(recipe({ enabled: false })))).toBe('1 recipe, none on days of its own')
  })
  it.each([NOW, zonedEpoch(TZ, 2027, 1, 31, 600), zonedEpoch(TZ, 2027, 2, 1, 600)])('offers words the box reads (%d)', (now) => {
    const all = oftenWords(now, TZ)
    expect(all.length).toBe(5)
    for (const o of all) {
      const w = recipeWhen(o.text, now, TZ, 540)
      // It stays as it was tapped once the box has been left.
      expect(w && recipeTyped(w)).toBe(o.text)
    }
  })
})
