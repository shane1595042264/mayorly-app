import { beforeEach, describe, expect, it, vi } from 'vitest'

const here = vi.hoisted(() => ({ toasts: [] as { text: string; undo?: () => void; still?: () => boolean }[] }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', API_URL: '', native: false, web: false, readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {}, tap: () => {} }))
vi.mock('./toast', () => ({ showToast: (text: string, o: object = {}) => void here.toasts.push({ text, ...o }) }))
import { PhoneEngine } from './engine'
import { addOffer, lineInto, offerOf, oneLine } from './pastelist'
import { act, current, setEngine } from './store'

let n = 0
const newId = () => `p${++n}`
const offer = (text: string, how?: Parameters<typeof offerOf>[4]) => offerOf(current(), text, Date.now(), newId, how)!
const open = () => current().entries.filter((e) => e.doneAt === null)
const place = (title: string) => current().ledgers.find((l) => l.id === open().find((e) => e.title === title)?.ledgerId)?.name ?? null
const ledger = (name: string) => current().ledgers.find((l) => l.name === name)!.id

beforeEach(async () => {
  vi.stubGlobal('location', { search: '?fresh' })
  here.toasts.length = 0
  setEngine(await PhoneEngine.boot())
  for (const name of ['Home', 'Garden']) act({ type: 'ledger/create', name, criterion: '', glyph: 'book' })
  act({ type: 'settings/update', patch: { calendar: { ...current().settings.calendar, tz: 'America/Chicago' } } })
})

describe('a list pasted on the phone', () => {
  const LIST = 'Weekend\n- [ ] Water the ferns every Sunday\n- home: descale the kettle ~20m\n- couch: the harbour game\n- Fold the towels'
  it('is so many tasks, read as typed ones are, without what is on the list, and one Undo for all', () => {
    act({ type: 'entry/capture', text: 'fold the towels' })
    const o = offer(LIST)
    expect([o.count, o.fresh]).toEqual([4, 3])
    expect(addOffer(o, 'many')).toBe(true)
    expect(open().map((e) => [e.title, e.estimateMin, e.repeat?.every ?? null])).toEqual([['fold the towels', null, null], ['Weekend: Water the ferns', null, 'week'], ['descale the kettle', 20, null]])
    expect([place('descale the kettle'), current().leisure.some((x) => x.title === 'the harbour game'), here.toasts[0].text, here.toasts[0].still!()]).toEqual(['Home', true, 'Added 3 tasks', true])
    here.toasts[0].undo!()
    expect([open().map((e) => e.title), current().leisure.filter((x) => x.archivedAt === null && x.title === 'the harbour game').length, here.toasts[0].still!()]).toEqual([['fold the towels'], 0, false])
  })
  it('or one task with them on its checklist, called what stands over them', () => {
    addOffer(offer(LIST), 'one')
    expect(open().map((e) => [e.title, e.subtasks?.map((x) => x.text)])).toEqual([['Weekend', ['Water the ferns every Sunday', 'home: descale the kettle ~20m', 'couch: the harbour game', 'Fold the towels']]])
    expect(here.toasts[0].text).toBe('Added Weekend, with 4 on its checklist')
    here.toasts[0].undo!()
    expect(open()).toEqual([])
  })
  it('adds nothing where all of it is there, and is no list with one thing on it', () => {
    act({ type: 'entry/capture', text: 'Dishes' })
    act({ type: 'entry/capture', text: 'Bins' })
    const o = offer('- dishes\n- bins\n- Bins')
    expect([o.fresh, addOffer(o, 'many'), here.toasts.length]).toEqual([0, false, 0])
    expect([offer('Dishes'), offer('Groceries:\n- bread')]).toEqual([null, null])
  })
  it('goes into the ledger whose box it was pasted in, but for a line that names another, and the box names the one task', () => {
    addOffer(offer('- sweep the path\n- home: water the ferns', { into: ledger('Garden') }), 'many')
    expect([place('sweep the path'), place('water the ferns')]).toEqual(['Garden', 'Home'])
    addOffer(offer('- gloves\n- seeds', { into: ledger('Garden'), typed: 'get ready for spring' }), 'one')
    expect([place('get ready for spring'), open().at(-1)!.subtasks!.length]).toEqual(['Garden', 2])
  })
  it('kept as one line has no breaks in it', () => {
    expect(oneLine(' Dishes \n\n  bins ')).toBe('Dishes bins')
  })
})

describe("a line typed in a ledger's own box", () => {
  const add = (text: string, into: string | null, asIs?: string[]) => {
    act(lineInto(current(), text, into && ledger(into), asIs))
    return open().at(-1)!
  }
  it('is read as one in Capture is, and stays in that ledger', () => {
    const e = add('call the vet every friday 20 min #errands', 'Garden')
    expect([e.title, e.repeat?.every, e.estimateMin, e.tags, e.due !== null, place('call the vet')]).toEqual(['call the vet', 'week', 20, ['errands'], true, 'Garden'])
    expect(add('home: sweep the path', 'Garden')).toMatchObject({ title: 'home: sweep the path', ledgerId: ledger('Garden') })
  })
  it('keeps the words that are meant as they are written', () => {
    const e = add('print the friday report', 'Home', ['friday'])
    expect([e.title, e.due ?? null, e.ledgerId]).toEqual(['print the friday report', null, ledger('Home')])
  })
  it("in the tray's box stays in the tray, and a word for the couch or the chores counts", () => {
    expect(add('garden: sweep the path', null)).toMatchObject({ title: 'garden: sweep the path', ledgerId: null })
    act(lineInto(current(), 'couch: the long film', null))
    expect(current().leisure.some((x) => x.title === 'the long film')).toBe(true)
  })
  it('under one of its sections is there with all that was read in it, whatever that is called', () => {
    for (const name of ['Pots', 'Beds: spring']) act({ type: 'section/add', ledgerId: ledger('Garden'), name })
    const [pots, beds] = current().ledgers.find((l) => l.name === 'Garden')!.sections!
    act(lineInto(current(), 'water the ferns p1 on friday', ledger('Garden'), [], pots.id))
    expect(open().at(-1)).toMatchObject({ title: 'water the ferns', level: 1, sectionId: pots.id, ledgerId: ledger('Garden') })
    expect(open().at(-1)!.due).toBeTruthy()
    act(lineInto(current(), 'dig them over ~30', ledger('Garden'), [], beds.id))
    expect(open().at(-1)).toMatchObject({ title: 'dig them over', estimateMin: 30, sectionId: beds.id })
    addOffer(offer('- gloves\n- home: sweep the path', { into: ledger('Garden'), under: pots.id }), 'many')
    expect(open().slice(-2).map((e) => [e.title, e.sectionId ?? null])).toEqual([['gloves', pots.id], ['sweep the path', null]])
  })
  it('is in a ledger no line can name as well', () => {
    act({ type: 'ledger/create', name: 'Étude at the piano', criterion: '', glyph: 'book' })
    const l = current().ledgers.at(-1)!
    const s = { ...current(), ledgers: current().ledgers.map((x) => (x.id === l.id ? { ...x, code: 'É É' } : x)) }
    expect(lineInto(s, 'scales ~15', l.id)).toEqual({ type: 'entry/add', title: 'scales', ledgerId: l.id, estimateMin: 15 })
  })
})
