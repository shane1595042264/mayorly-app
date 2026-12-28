import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bySection, droppedOn, emptyState, prefixClerk, reduce, type Action, type Id, type MayorlyState } from '@core/index'
import { landing, linesOf, orderOf } from './headings'
import { lineUnder, listUnder } from './lineUnder'

const T0 = Date.UTC(2026, 11, 28, 15)
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: T0, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const home = (s: MayorlyState) => s.ledgers.find((l) => l.id === 'home')!
const sec = (s: MayorlyState, name: string) => home(s).sections!.find((x) => x.name === name)!
const add = (id: string, sectionId: Id | null = null): Action => ({ type: 'entry/add', id, title: id, ledgerId: 'home', estimateMin: null, sectionId })
/** Two with no section, two in the garden (one of them waits), one in the kitchen, none in the attic. */
const some = () => {
  const s = run(emptyState(), { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action, ...['Garden', 'Kitchen', 'Attic'].map((name): Action => ({ type: 'section/add', ledgerId: 'home', name })))
  return run(s, add('bulb'), add('boiler'), add('hose', sec(s, 'Garden').id), add('fence', sec(s, 'Garden').id), add('ferns', sec(s, 'Garden').id), add('kettle', sec(s, 'Kitchen').id),
    { type: 'entry/update', id: 'hose', patch: { wait: { kind: 'waiting', at: T0, said: 'the shop' } } })
}
const groups = (s: MayorlyState) => bySection(s, 'home', s.entries.filter((e) => e.ledgerId === 'home').sort((a, b) => a.order - b.order))
const none: ReadonlySet<Id> = new Set()
const named = (s: MayorlyState, ids: Id[]) => ids.map((id) => home(s).sections!.find((x) => x.id === id)?.name ?? id)
const page = (s: MayorlyState, folded = none, order = orderOf(groups(s), folded)) => linesOf(order, groups(s), folded).map((x) => (x.kind === 'head' ? `${x.section.name} ${x.count}` : `${x.n} ${x.id}`))

describe('a ledger with headings, as one list', () => {
  it('has those with no section first, each heading with its own under it, and an empty one too', () => {
    const s = some()
    expect(page(s)).toEqual(['1 bulb', '2 boiler', 'Garden 3', '3 fence', '4 ferns', '5 hose', 'Kitchen 1', '6 kettle', 'Attic 0'])
    // What waits has no place in the flow: it stands last under its own heading, and is in no order.
    expect(named(s, orderOf(groups(s), none))).toEqual(['bulb', 'boiler', 'Garden', 'fence', 'ferns', 'Kitchen', 'kettle', 'Attic'])
  })
  it('hides what is folded away and counts it all the same', () => {
    const s = some()
    const folded = new Set([sec(s, 'Garden').id])
    expect(page(s, folded)).toEqual(['1 bulb', '2 boiler', 'Garden 3', 'Kitchen 1', '6 kettle', 'Attic 0'])
  })
  it('is one list with no heading in it where the ledger has no section', () => {
    const s = run(emptyState(), { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action, add('bulb'), add('boiler'))
    expect(page(s)).toEqual(['1 bulb', '2 boiler'])
  })
})

describe('a row dragged among them', () => {
  const drag = (s: MayorlyState, id: Id, to: number, folded = none) => {
    const order = orderOf(groups(s), folded).filter((x) => x !== id)
    order.splice(to, 0, id)
    const at = landing(order, id, groups(s), folded)
    return { order, at, after: run(s, ...droppedOn(s, [id], { ledgerId: 'home', ...at })) }
  }
  it('stands under the heading above it, in front of the next one there', () => {
    const s = some()
    const { order, at, after } = drag(s, 'bulb', 3)
    expect(at).toEqual({ sectionId: sec(s, 'Garden').id, before: 'ferns' })
    // The page while it is in the hand is the page once it is down.
    expect(page(s, none, order).filter((x) => /\d /.test(x))).toEqual(page(after).filter((x) => /\d /.test(x)))
    expect(page(after)).toEqual(['1 boiler', 'Garden 4', '2 fence', '3 bulb', '4 ferns', '5 hose', 'Kitchen 1', '6 kettle', 'Attic 0'])
  })
  it('comes last where the next thing is another heading, or nothing', () => {
    const s = some()
    expect(drag(s, 'bulb', 4).at).toEqual({ sectionId: sec(s, 'Garden').id, before: null })
    expect(page(drag(s, 'kettle', 7).after)).toEqual(['1 bulb', '2 boiler', 'Garden 3', '3 fence', '4 ferns', '5 hose', 'Kitchen 0', 'Attic 1', '6 kettle'])
  })
  it('has no section above the first heading', () => {
    const s = some()
    const { at, after } = drag(s, 'kettle', 0)
    expect(at).toEqual({ sectionId: null, before: 'bulb' })
    expect(page(after).slice(0, 3)).toEqual(['1 kettle', '2 bulb', '3 boiler'])
  })
  it('goes under a folded one with no place among what nobody sees there', () => {
    const s = some()
    const id = sec(s, 'Garden').id
    const folded = new Set([id])
    const { at, after } = drag(s, 'bulb', 2, folded)
    expect(at).toEqual({ sectionId: id })
    expect(after.entries.find((e) => e.id === 'bulb')!.sectionId).toBe(id)
  })
})

describe('a line typed in the ledger itself', () => {
  beforeEach(() => void (n = 0))
  const typed = (s: MayorlyState, text: string, name: string | null, asIs?: string[]) => {
    const after = run(s, ...lineUnder(s, text, home(s), name ? sec(s, name) : null, T0, 'made', asIs))
    const was = new Set(s.entries.map((e) => e.id))
    const [e] = after.entries.filter((x) => !was.has(x.id))
    return { after, e, in: e && [e.title, e.ledgerId, home(s).sections!.find((x) => x.id === e.sectionId)?.name ?? null, e.level ?? null, e.estimateMin] }
  }
  it('goes under the heading the box stands at, and the rest of it is read', () => {
    const s = some()
    expect(typed(s, 'Mend the gate p1 ~45', 'Garden').in).toEqual(['Mend the gate', 'home', 'Garden', 1, 45])
    expect(typed(s, 'Mend the gate', null).in).toEqual(['Mend the gate', 'home', null, null, null])
    // Words that name another place are words here, and what is to stay as it is written stays.
    expect(typed(s, 'work: ring the office', 'Kitchen').in).toEqual(['work: ring the office', 'home', 'Kitchen', null, null])
    expect(typed(s, 'Read about p1 ~45', 'Garden', ['p1']).in).toEqual(['Read about p1', 'home', 'Garden', null, 45])
  })
  it('goes on the couch or to the chores where it says so', () => {
    const s = some()
    const couch = typed(s, 'couch: the long film', 'Garden')
    expect([couch.e, couch.after.leisure.map((x) => x.title)]).toEqual([undefined, ['the long film']])
    expect(typed(s, 'chore: water the ferns', null).after.chores.map((c) => c.title)).toEqual(['water the ferns'])
  })
  it('goes there by hand where no line can name the place', () => {
    const s = run(some(), { type: 'section/add', ledgerId: 'home', name: 'Attic: north' })
    expect(prefixClerk.file('HOM/Attic: north: x', s.ledgers).title).not.toBe('x')
    const { e, in: got } = typed(s, 'Insulate the hatch p2 ~20 by friday', 'Attic: north')
    expect(got).toEqual(['Insulate the hatch', 'home', 'Attic: north', 2, 20])
    expect(e.due).toBeGreaterThan(T0)
  })
  it('is a list where one was pasted, each under that heading', () => {
    const s = some()
    const id = sec(s, 'Kitchen').id
    expect(listUnder(s, 'one line', '', home(s), null, T0, () => 'x')).toBeNull()
    const got = listUnder(s, '- Wipe the shelves\n- Sort the jars\n- Oven', '', home(s), sec(s, 'Kitchen'), T0, () => `p${++n}`)!
    expect(got.count).toBe(3)
    const after = run(s, ...(got.many as Action[]))
    expect(after.entries.filter((e) => e.sectionId === id).map((e) => e.title)).toEqual(['kettle', 'Wipe the shelves', 'Sort the jars', 'Oven'])
    const one = run(s, ...(got.one as Action[])).entries.find((e) => e.subtasks?.length)!
    expect([one.ledgerId, one.sectionId]).toEqual(['home', id])
  })
})

describe('a heading that is folded', () => {
  it('is remembered on this computer, and a page with nothing kept or something broken has none', async () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
    vi.resetModules()
    const a = await import('./folded')
    expect([...a.foldedNow()]).toEqual([])
    a.fold('garden', true)
    a.fold('kitchen', true)
    const now = a.foldedNow()
    a.fold('garden', true)
    expect(a.foldedNow()).toBe(now)
    a.fold('garden', false)
    vi.resetModules()
    expect([...(await import('./folded')).foldedNow()]).toEqual(['kitchen'])
    kept.set('mayorly.folded', '{"no":')
    vi.resetModules()
    expect([...(await import('./folded')).foldedNow()]).toEqual([])
    vi.unstubAllGlobals()
  })
})
