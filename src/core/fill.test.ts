import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, FILL_KINDS, fillsNow, mergeStates, migrate, reduce, sampleState, type Action, type Fill, type Filing, type MayorlyState } from './index'

// What the AI clerk fills in of a new task beside its ledger: only what the line leaves out, only what one lets it, taken off
// again in one go, and a change to it taught.

const T0 = new Date('2026-12-07T09:00:00').getTime()

function world() {
  let n = 0
  const newId = () => `id${++n}`
  let state = sampleState(T0, newId)
  let now = T0
  const w = {
    get s(): MayorlyState { return state },
    set now(t: number) { now = t },
    do(...actions: Action[]) { for (const a of actions) state = reduce(state, a, { now, newId, random: () => 0.5, device: 'here' }).state },
    ledger: (name: string) => state.ledgers.find((l) => l.name === name)!,
    entry: (title: string) => state.entries.find((e) => e.title === title)!,
    /** A line as it comes back from the clerk. */
    line(title: string, fill: Fill, more: Partial<Filing> = {}, text = title) {
      w.do({ type: 'entry/capture', text, filing: { title, ledgerId: state.ledgers[0].id, estimateMin: null, log: 'filed', model: 'small', confidence: 'sure', fill, ...more } })
      return w.entry(title)
    },
    fills: (p: Partial<MayorlyState['settings']['clerk']>) => w.do({ type: 'settings/update', patch: { clerk: { ...state.settings.clerk, ...p } } }),
    rules: () => state.houseRules.map((r) => r.text),
  }
  return w
}
const sectioned = () => {
  const w = world()
  w.do({ type: 'section/add', ledgerId: w.s.ledgers[0].id, name: 'Garden' })
  return { w, garden: w.s.ledgers[0].sections!.find((x) => x.name === 'Garden')!.id }
}
const ALL: Fill = { level: 2, tags: ['Phone', '#errand'], estimateMin: 45, steps: ['Measure it', 'Buy the board', 'Put it up'] }

describe('what the clerk fills in', () => {
  it('goes onto a task whose line left it out, and is known as such', () => {
    const { w, garden } = sectioned()
    const e = w.line('Fix the fence', { ...ALL, sectionId: garden })
    expect(e).toMatchObject({ level: 2, sectionId: garden, tags: ['phone', 'errand'], estimateMin: 45, filled: ['level', 'section', 'tags', 'estimate'] })
    // Steps are off until somebody wants them.
    expect(e.subtasks).toBeUndefined()
  })

  it('never says otherwise than the line does', () => {
    const w = world()
    const e = w.line('Fix the fence', ALL, { estimateMin: 20 }, 'fix the fence ~20 p3 #home2')
    expect(e.level).toBe(3)
    expect(e.estimateMin).toBe(20)
    expect(e.tags).toEqual(['home2'])
    expect(e.filled).toBeUndefined()
  })

  it('does only what it may, and nothing at all once it is off', () => {
    const w = world()
    w.fills({ fills: { level: false, section: true, tags: false, estimate: true, steps: true } })
    const e = w.line('Fix the fence', ALL)
    expect(e.level).toBeUndefined()
    expect(e.tags).toBeUndefined()
    expect(e.estimateMin).toBe(45)
    expect(e.subtasks?.map((x) => x.text)).toEqual(['Measure it', 'Buy the board', 'Put it up'])
    expect(new Set(e.subtasks?.map((x) => x.id)).size).toBe(3)
    w.fills({ fill: false })
    expect(fillsNow(w.s.settings.clerk)).toEqual([])
    expect(w.line('Oil the hinges', ALL)).not.toHaveProperty('filled')
    expect(w.entry('Oil the hinges').estimateMin).toBeNull()
  })

  it('keeps nonsense out', () => {
    const w = world()
    w.fills({ fills: { level: true, section: true, tags: true, estimate: true, steps: true } })
    const bad = { level: 7, sectionId: 'nowhere', tags: 'phone', estimateMin: 9000, steps: ['Only one'] } as unknown as Fill
    expect(w.line('Fix the fence', bad)).not.toHaveProperty('filled')
    expect(w.line('Oil the hinges', { tags: ['a', 'b', 'c', 'd', 'e'], steps: Array.from({ length: 30 }, (_, i) => `step ${i} ${'x'.repeat(400)}`) }).tags).toHaveLength(3)
    expect(w.entry('Oil the hinges').subtasks).toHaveLength(8)
    expect(w.entry('Oil the hinges').subtasks!.every((x) => x.text.length <= 160)).toBe(true)
  })

  it('goes onto one from the tray as it is filed, and onto one that was put into its ledger by hand', () => {
    const w = world()
    const { id: ledgerId } = w.s.ledgers[0]
    w.do({ type: 'entry/add', title: 'Fix the fence', ledgerId: null, estimateMin: null })
    w.do({ type: 'entry/file', id: w.entry('Fix the fence').id, ledgerId, estimateMin: null, log: 'filed', fill: ALL })
    expect(w.entry('Fix the fence')).toMatchObject({ ledgerId, level: 2, estimateMin: 45 })
    w.do({ type: 'entry/add', title: 'Oil the hinges', ledgerId, estimateMin: null })
    w.do({ type: 'entry/fill', id: w.entry('Oil the hinges').id, fill: { level: 3 }, log: "filled in 'Oil the hinges'" })
    expect(w.entry('Oil the hinges')).toMatchObject({ level: 3, filled: ['level'] })
    expect(w.s.clerkLog.at(-1)?.text).toBe("filled in 'Oil the hinges'")
    // Nothing of it is new: nothing is said either.
    const before = w.s.clerkLog.length
    w.do({ type: 'entry/fill', id: w.entry('Oil the hinges').id, fill: { level: 1 }, log: 'again' })
    expect(w.entry('Oil the hinges').level).toBe(3)
    expect(w.s.clerkLog).toHaveLength(before)
  })

  it('comes off again in one go, but for what somebody has done about it since', () => {
    const w = world()
    w.fills({ fills: { level: true, section: true, tags: true, estimate: true, steps: true } })
    const { id } = w.line('Fix the fence', ALL)
    w.do({ type: 'entry/subtask-toggle', id, subId: w.entry('Fix the fence').subtasks![0].id }, { type: 'entry/subtask-add', id, text: 'Paint it' }, { type: 'entry/update', id, patch: { tags: ['weekend'] } })
    w.do({ type: 'entry/unfill', id })
    const e = w.entry('Fix the fence')
    expect(e.level).toBeNull()
    expect(e.estimateMin).toBeNull()
    expect(e.tags).toEqual(['weekend'])
    expect(e.subtasks?.map((x) => x.text)).toEqual(['Measure it', 'Paint it'])
    expect(e.filled).toBeUndefined()
    const had = w.s
    w.do({ type: 'entry/unfill', id })
    expect(w.s.entries).toEqual(had.entries)
  })
})

describe('a change to it', () => {
  it('soon after is a rule of the house, one for each part, and the part is theirs from then on', () => {
    const w = world()
    const { id } = w.line('Fix the fence', ALL)
    w.do({ type: 'entry/update', id, patch: { level: 1 } })
    expect(w.rules()).toEqual(['Entries like "Fix the fence" are p1.'])
    expect(w.entry('Fix the fence').filled).toEqual(['tags', 'estimate'])
    w.do({ type: 'entry/update', id, patch: { level: 3 } })
    expect(w.rules()).toHaveLength(1)
    w.do({ type: 'entry/update', id, patch: { estimateMin: 90, tags: [] } })
    expect(w.rules()).toEqual(['Entries like "Fix the fence" are p1.', 'Entries like "Fix the fence" have no tags.', 'Entries like "Fix the fence" take about 90 minutes.'])
    // The next one like it, corrected as well, is the same rule put right.
    const again = w.line('Fix the fence', { level: 2 })
    w.do({ type: 'entry/update', id: w.s.entries.findLast((e) => e.title === again.title)!.id, patch: { level: null } })
    expect(w.rules()[0]).toBe('Entries like "Fix the fence" have no priority.')
    expect(w.rules()).toHaveLength(3)
  })

  it('that says the same is none, and neither is one days later', () => {
    const w = world()
    const { id } = w.line('Fix the fence', ALL)
    w.do({ type: 'entry/update', id, patch: { level: 2, title: 'Fix the back fence' } })
    expect(w.rules()).toEqual([])
    expect(w.entry('Fix the back fence').filled).toEqual(['level', 'tags', 'estimate'])
    w.now = T0 + 3 * 86_400_000
    w.do({ type: 'entry/update', id, patch: { level: 1 } })
    expect(w.rules()).toEqual([])
    expect(w.entry('Fix the back fence').filled).toEqual(['tags', 'estimate'])
  })

  it('of ledger teaches the ledger alone, though the section goes with it', () => {
    const { w, garden } = sectioned()
    const { id } = w.line('Fix the fence', { sectionId: garden, level: 2 })
    w.do({ type: 'entry/update', id, patch: { ledgerId: w.s.ledgers[1].id } })
    expect(w.rules()).toHaveLength(1)
    expect(w.rules()[0]).not.toMatch(/section/)
    expect(w.entry('Fix the fence').filled).toEqual(['level'])
    // And a rule about the ledger is not written over by one about the rest.
    w.do({ type: 'entry/update', id, patch: { level: 1 } })
    expect(w.rules()).toHaveLength(2)
  })
})

describe('around it', () => {
  it('is on in a new save and in one from before it, which keeps its own switches', () => {
    const old = JSON.parse(JSON.stringify(world().s)) as { settings: { clerk: Record<string, unknown> } }
    delete old.settings.clerk.fill
    delete old.settings.clerk.fills
    old.settings.clerk.createLedgers = false
    expect(migrate(old)?.settings.clerk).toMatchObject({ createLedgers: false, fill: true, fills: DEFAULT_SETTINGS.clerk.fills })
    expect(Object.keys(DEFAULT_SETTINGS.clerk.fills)).toEqual([...FILL_KINDS])
  })

  it('is the same on two devices that filled in one task before they met', () => {
    const w = world()
    w.fills({ fills: { level: true, section: true, tags: true, estimate: true, steps: true } })
    w.do({ type: 'entry/add', title: 'Fix the fence', ledgerId: w.s.ledgers[0].id, estimateMin: null, id: 'fence' })
    const base = w.s
    const on = (fill: Fill) => reduce(base, { type: 'entry/fill', id: 'fence', fill, log: 'x' }, { now: T0 + 1000, newId: () => 'z', random: () => 0.5, device: 'there' }).state
    const both = mergeStates(on(ALL), on({ ...ALL, steps: ['Measure it', 'Buy wood', 'Put it up'] }), T0, undefined, base)
    const steps = both.entries.find((e) => e.id === 'fence')!.subtasks!
    expect(steps).toHaveLength(3)
  })

  it('leaves the copy of a task and the next of a series their own', () => {
    const w = world()
    const { id } = w.line('Fix the fence', ALL)
    w.do({ type: 'entry/duplicate', id })
    const copy = w.s.entries.filter((e) => e.title === 'Fix the fence').at(-1)!
    expect(copy.id).not.toBe(id)
    expect(copy).toMatchObject({ level: 2, estimateMin: 45 })
    expect(copy.filled).toBeUndefined()
  })
})
