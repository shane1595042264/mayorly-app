import { beforeEach, describe, expect, it, vi } from 'vitest'

// A ledger's sections on its page, on the phone's own engine: the page as rows, a row carried past a heading, a step up or
// down from its sheet, and which headings are folded on this phone.
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', API_URL: '', native: false, web: false, readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {}, tap: () => {} }))

import { bySection, droppedOn, openFlow, sectionsOf } from '@core/index'
import { PhoneEngine } from './engine'
import { movedTo } from './hold'
import { foldedNow, foldSection, headOf, headRow, onItsPage, restsUnder, rowsOf, seenUnder, stepOn } from './sections'
import { act, actAll, current, setEngine } from './store'
import { placeOf } from './tasks'

const NONE: ReadonlySet<string> = new Set()
const kept = new Map<string, string>()
const open = () => openFlow(current()).filter((e) => e.ledgerId === 'home')
const id = (title: string) => current().entries.find((e) => e.title === title)!.id
const entry = (title: string) => current().entries.find((e) => e.title === title)!
const section = (name: string) => sectionsOf(current(), 'home').find((x) => x.name === name)!.id
const rows = (folded = NONE) => rowsOf(bySection(current(), 'home', open()), folded)
/** The page as somebody reads it: "= Garden" is a heading. */
const page = (folded = NONE) => rows(folded).map((r) => { const h = headOf(r); return h === null ? current().entries.find((e) => e.id === r)!.title : `= ${sectionsOf(current(), 'home').find((x) => x.id === h)!.name}` })
/** Carried from where it stands to the place of the row that is at `to` now. */
const carry = (title: string, to: number, folded = NONE) => {
  const all = rows(folded)
  const now = movedTo(all, all.indexOf(id(title)), to)
  actAll(droppedOn(current(), [id(title)], { ledgerId: 'home', ...restsUnder(now, id(title), folded) }))
}

beforeEach(async () => {
  kept.clear()
  vi.stubGlobal('location', { search: '?fresh' })
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  setEngine(await PhoneEngine.boot())
  act({ type: 'ledger/create', id: 'home', name: 'Home', criterion: '', glyph: 'house' })
  act({ type: 'ledger/create', id: 'study', name: 'Study', criterion: '', glyph: 'book' })
  for (const name of ['Garden', 'Kitchen', 'Attic']) act({ type: 'section/add', ledgerId: 'home', name })
  for (const [title, under] of [['pay the rent', null], ['water the ferns', 'Garden'], ['descale the kettle', 'Kitchen'], ['sweep the path', 'Garden'], ['call the plumber', null]] as const) act({ type: 'entry/add', title, ledgerId: 'home', estimateMin: null, sectionId: under && section(under) })
})

describe("a ledger's page with sections", () => {
  it('has those with no section first, then each heading with its own, an empty one too', () => {
    expect(page()).toEqual(['pay the rent', 'call the plumber', '= Garden', 'water the ferns', 'sweep the path', '= Kitchen', 'descale the kettle', '= Attic'])
    expect(page(new Set([section('Garden')]))).toEqual(['pay the rent', 'call the plumber', '= Garden', '= Kitchen', 'descale the kettle', '= Attic'])
  })
  it('is only its tasks where a ledger has none', () => {
    act({ type: 'entry/add', title: 'read chapter two', ledgerId: 'study', estimateMin: null })
    expect(rowsOf(bySection(current(), 'study', openFlow(current()).filter((e) => e.ledgerId === 'study')), NONE)).toEqual([id('read chapter two')])
  })
})

describe('a row that is carried', () => {
  it('past a heading is in the section it was put down in, in front of the one that follows there', () => {
    carry('pay the rent', 3)
    expect(page()).toEqual(['call the plumber', '= Garden', 'water the ferns', 'pay the rent', 'sweep the path', '= Kitchen', 'descale the kettle', '= Attic'])
  })
  it('right under a heading is the first of it, over one the last of the section before', () => {
    carry('descale the kettle', 3)
    expect(page().slice(2, 6)).toEqual(['= Garden', 'descale the kettle', 'water the ferns', 'sweep the path'])
    carry('call the plumber', 5)
    expect(page()).toEqual(['pay the rent', '= Garden', 'descale the kettle', 'water the ferns', 'sweep the path', 'call the plumber', '= Kitchen', '= Attic'])
  })
  it('goes into an empty one at the foot of the page, and out of every one at its head', () => {
    carry('sweep the path', 7)
    expect(page().slice(-2)).toEqual(['= Attic', 'sweep the path'])
    carry('water the ferns', 0)
    expect([page()[0], entry('water the ferns').sectionId ?? null]).toEqual(['water the ferns', null])
  })
  it('under a folded heading is in that one, and its place in the flow is let be', () => {
    const shut = new Set([section('Garden')])
    const was = openFlow(current()).map((e) => e.title)
    carry('pay the rent', 2, shut)
    expect([entry('pay the rent').sectionId, page(shut)[0], openFlow(current()).map((e) => e.title)]).toEqual([section('Garden'), 'call the plumber', was])
  })
  it('within one section moves in the flow as it does in a ledger without any', () => {
    carry('sweep the path', 3)
    expect([page().slice(2, 5), entry('sweep the path').sectionId]).toEqual([['= Garden', 'sweep the path', 'water the ferns'], section('Garden')])
  })
})

describe("Earlier and Later on a task's sheet", () => {
  const HOME = { said: 'in Home', holds: (e: { ledgerId: string | null }) => e.ledgerId === 'home', ledgerId: 'home' }
  it('go by the headings where the sheet was opened from that page', () => {
    expect([onItsPage(current(), entry('sweep the path'), HOME), onItsPage(current(), entry('sweep the path'), null)]).toEqual([true, false])
    actAll(stepOn(current(), entry('sweep the path'), 1))
    expect(page().slice(4)).toEqual(['= Kitchen', 'sweep the path', 'descale the kettle', '= Attic'])
    actAll(stepOn(current(), entry('sweep the path'), -1))
    expect(page().slice(2, 5)).toEqual(['= Garden', 'water the ferns', 'sweep the path'])
    expect(stepOn(current(), entry('pay the rent'), -1)).toEqual([])
  })
  it('and its place is counted under its heading', () => {
    const said = (title: string) => placeOf(openFlow(current()), id(title), seenUnder(current(), entry(title)))!.words
    expect(said('sweep the path')).toMatch(/^2 of 2 in Home, Garden, after water the ferns\. /)
    expect(said('pay the rent')).toMatch(/^First of 2 in Home, under no section\. /)
  })
})

describe('a folded heading', () => {
  it('is kept on this phone alone, and let go of once the section is gone', () => {
    // As a phone of somebody's own is: the preview writes nothing down.
    const engine = { scratch: false, state: current(), act: () => {}, dispatch: () => {} }
    const [garden, attic] = [section('Garden'), section('Attic')]
    setEngine(engine as unknown as PhoneEngine)
    foldSection(garden, true)
    foldSection(attic, true)
    expect(JSON.parse(kept.get('mayorly.folded')!)).toEqual([garden, attic])
    engine.state = { ...engine.state, ledgers: engine.state.ledgers.map((l) => ({ ...l, sections: l.sections?.filter((x) => x.id !== attic) })) }
    foldSection(garden, false)
    expect([[...foldedNow()], kept.get('mayorly.folded')]).toEqual([[], '[]'])
  })
  it('in the preview is folded while it is looked at', () => {
    foldSection(section('Garden'), true)
    expect([foldedNow().has(section('Garden')), kept.size]).toEqual([true, 0])
    foldSection(section('Garden'), false)
  })
  it('stands for nothing but a heading', () => {
    expect([headOf(headRow('x')), headOf('x')]).toEqual(['x', null])
  })
})
