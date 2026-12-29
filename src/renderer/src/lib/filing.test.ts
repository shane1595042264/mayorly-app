import { Reorder } from 'motion/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type Entry, type MayorlyState } from '@core/index'
import { AiOrder, moveAsker, turnAsker } from '../deck/AiOrder'
import { LevelField } from '../deck/FactBoxes'
import { LedgerSelect, placeOfOption } from '../deck/LedgerSelect'
import { useTaskList, DragRow } from '../deck/TaskList'
import { useDrop } from './Drops'
import { FilePop } from './FilePop'
import { CHORES, COUCH, fileTo, lettersOf, placesOf } from './filing'
import { conflictsOf, KEYS, keysFor } from './keymap'

const did = vi.hoisted(() => [] as unknown[])
vi.mock('../lib/art', async (real) => ({ ...(await real<typeof import('./art')>()), art: () => undefined }))
vi.mock('../bridge', () => ({ bridge: {} }))
vi.mock('../store', () => ({ current: () => null, dispatch: (a: unknown) => void did.push(a), useNow: () => 0, useAi: () => ({}) }))

const T0 = Date.UTC(2026, 11, 28, 15)
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: T0, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const at = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!
const shelf = () => run(emptyState(),
  { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action,
  { type: 'ledger/create', id: 'health', name: 'Health', code: 'HEA', criterion: '', glyph: 'heart' } as Action,
  { type: 'entry/add', title: 'Water the ferns', ledgerId: 'home', estimateMin: null },
  { type: 'entry/add', title: 'Book the dentist', ledgerId: null, estimateMin: 20 })
/** Two sections in Home, and the ferns in the first of them. */
const parted = () => {
  const s = run(shelf(), { type: 'section/add', ledgerId: 'home', name: 'Garden' }, { type: 'section/add', ledgerId: 'home', name: 'Kitchen' })
  return run(s, { type: 'entry/update', id: at(s, 'Water the ferns').id, patch: { sectionId: s.ledgers[0].sections![0].id } })
}
// Whoever had the focus before a panel came up.
vi.stubGlobal('document', { activeElement: null })
beforeEach(() => void did.splice(0))

describe('a letter for each ledger', () => {
  it('is the first of its code, and the next one where that is taken', () => {
    expect(lettersOf(['WRK', 'HOM', 'HEA', 'TRAY'])).toEqual(['w', 'h', 'e', 't'])
    // First letters come before anybody's second: OH does not take the h.
    expect(lettersOf(['O', 'OH', 'HOM'])).toEqual(['o', null, 'h'])
  })
  it('is never a key that moves in the list, nor a digit or a sign', () => {
    expect(lettersOf(['JOB', 'KIT', '1ST', 'J'], ['j', 'k', 'ArrowDown'])).toEqual(['o', 'i', 's', null])
  })
})

describe('where a task can go', () => {
  it('is each ledger by its number, the tray, the couch, and the chores for one nobody has worked on', () => {
    const s = shelf()
    const all = placesOf(s, [at(s, 'Water the ferns')], ['j', 'k'])
    expect(all.map((p) => [p.to, p.digit, p.letter])).toEqual([['home', '1', 'h'], ['health', '2', 'e'], [null, '0', 't'], [CHORES, null, 'c'], [COUCH, null, 'o']])
    expect(placesOf(s, s.entries).map((p) => p.to)).toEqual(['home', 'health', null, COUCH])
    const worked = run(s, { type: 'desk/deploy', mode: 'pomodoro', entryId: at(s, 'Water the ferns').id })
    expect(placesOf(worked, [at(worked, 'Water the ferns')]).some((p) => p.to === CHORES)).toBe(false)
  })
  it('is gone to in one act, one or many', () => {
    const s = shelf()
    const ids = s.entries.map((e) => e.id)
    fileTo(s, [ids[0]], 'health')
    fileTo(s, ids, 'health')
    fileTo(s, ids, null)
    fileTo(s, ids, COUCH)
    fileTo(s, [ids[1]], CHORES)
    fileTo(s, [ids[0]], COUCH)
    expect(did).toEqual([
      { type: 'entry/update', id: ids[0], patch: { ledgerId: 'health' } },
      { type: 'entry/batch', ids, patch: { ledgerId: 'health' } },
      { type: 'entry/batch', ids, patch: { ledgerId: null } },
      { type: 'entry/batch', ids, to: 'couch' },
      { type: 'entry/toChore', id: ids[1] },
      { type: 'entry/toLeisure', id: ids[0], start: false, log: "couch 'Water the ferns': moved by hand" },
    ])
  })
  it('shows the letter in the code, and stands on where the task is now', () => {
    const s = shelf()
    const html = renderToStaticMarkup(createElement(FilePop, { s, ids: [at(s, 'Book the dentist').id], what: 'Book the dentist', close: () => {} }))
    expect(html).toContain('<b>H</b>OM')
    expect(html).toContain('H<b>E</b>A')
    expect(html).toMatch(/aria-selected="true"[^>]*class="file-to is-on"[^>]*><i[^>]*>0<\/i>/)
    expect(html).toContain('here')
  })
  it('is a heading of a ledger too, under it and with no key of its own', () => {
    const s = parted()
    const [garden, kitchen] = s.ledgers[0].sections!
    const [ferns, dentist] = s.entries
    const all = placesOf(s, [dentist], ['j', 'k'])
    expect(all.map((p) => [p.to, p.section?.name ?? null, p.digit, p.letter])).toEqual([
      ['home', null, '1', 'h'], ['home', 'Garden', null, null], ['home', 'Kitchen', null, null], ['health', null, '2', 'e'], [null, null, '0', 't'], [CHORES, null, null, 'c'], [COUCH, null, null, 'o'],
    ])
    const pop = (id: string) => renderToStaticMarkup(createElement(FilePop, { s, ids: [id], what: '', close: () => {} }))
    // It stands on where the task is: its section, or its ledger where it is in none.
    expect(pop(ferns.id)).toMatch(/aria-selected="true"[^>]*aria-label="Home, Garden"[^>]*class="file-to is-section is-on"/)
    expect(pop(dentist.id)).toMatch(/aria-selected="true"[^>]*class="file-to is-on"[^>]*><i[^>]*>0<\/i>/)
    // Into another section it stays in its ledger, out of it too; from another ledger both change at once.
    for (const [id, sectionId] of [[ferns.id, kitchen.id], [ferns.id, null], [dentist.id, garden.id]] as const) fileTo(s, [id], 'home', sectionId)
    const after = did.splice(0).map((a) => run(s, a as Action)).map((x) => [ferns.id, dentist.id].map((id) => x.entries.find((e) => e.id === id)!).map((e) => [e.ledgerId, e.sectionId ?? null]))
    expect(after).toEqual([[['home', kitchen.id], [null, null]], [['home', null], [null, null]], [['home', garden.id], ['home', garden.id]]])
  })
  it('is in the menu of a row the same way, whose face stays the code of the ledger', () => {
    const s = parted()
    const [garden] = s.ledgers[0].sections!
    const menu = (e: Entry) => renderToStaticMarkup(createElement(LedgerSelect, { e, s })).match(/<select[^>]*>|<option[^>]*>[^<]*/g)!
    const mine = menu(s.entries[0])
    expect(mine[0]).toContain('title="Home, Garden"')
    expect(mine.filter((x) => /selected/.test(x))).toEqual(['<option value="home" selected="">HOM'])
    expect(mine.map((x) => x.replace(/<[^>]*>|\u00a0/g, '')).slice(1, 7)).toEqual(['TRAY', 'HOM', 'Garden (here)', 'Kitchen', 'No section', 'HEA'])
    expect(menu(s.entries[1]).join()).not.toMatch(/here|No section|title=/)
    expect([placeOfOption(s, garden.id, null), placeOfOption(s, '@top', 'home'), placeOfOption(s, 'health', 'home')]).toEqual([{ ledgerId: 'home', sectionId: garden.id }, { ledgerId: 'home', sectionId: null }, null])
  })
})

describe('how much a task matters', () => {
  it('is one of four, of which Tab reaches the one that is on', () => {
    const html = (level: 1 | 3 | null) => renderToStaticMarkup(createElement(LevelField, { level, set: () => {} })).match(/<button[^>]*>/g)!
    expect(html(null).map((x) => x.match(/aria-label="([^"]*)"/)![1])).toEqual(['priority 1', 'priority 2', 'priority 3', 'no priority'])
    expect(html(3).map((x) => [/aria-checked="true"/.test(x), /tabindex="0"/.test(x)])).toEqual([[false, false], [false, false], [true, true], [false, false]])
    expect(html(null)[3]).toContain('tabindex="0"')
  })
})

describe('the keys of the lists', () => {
  const s = emptyState().settings
  it('that came last do nothing else where they work, and are in the Keymap', () => {
    for (const id of ['list.file', 'list.byPlan', 'list.print', 'list.level', 'list.section']) {
      expect(KEYS.some((k) => k.id === id && k.note), id).toBe(true)
      expect(conflictsOf(id, keysFor(id, s), s).map((k) => k.id), id).toEqual([])
    }
  })
  it('are on a row of the list: its grip, its number, its boxes', () => {
    const s = shelf()
    const Row = () => {
      const l = useTaskList(s, s.entries.map((e) => e.id), () => false)
      const drop = useDrop(s, l.marks, l.ids, () => {}, () => {})
      const e = s.entries[0]
      return createElement(Reorder.Group, { values: l.ids, onReorder: () => {}, children: createElement(DragRow, { l, e, at: 0, of: 2, live: false, now: T0, look: l.look(e, false, T0), drop }) })
    }
    const html = renderToStaticMarkup(createElement(Row))
    expect(html).toContain('aria-label="Move Water the ferns"')
    expect(html).toContain(`data-row="${s.entries[0].id}"`)
    expect(html.match(/<button[^>]*>(?:(?!<\/button>).)*<button/)).toBeNull()
  })
})

describe('the order of the AIs', () => {
  it('is changed one place at a time, and not past its ends', () => {
    const s = emptyState()
    const ids = s.settings.voice.askers.map((a) => a.id)
    const orders = () => did.map((a) => (a as { patch: { voice: { askers: { id: string }[] } } }).patch.voice.askers.map((x) => x.id))
    moveAsker(s, ids[0], 1)
    moveAsker(s, ids[0], -1)
    moveAsker(s, ids.at(-1)!, 1)
    moveAsker(s, ids.at(-1)!, -1)
    moveAsker(s, 'nobody', 1)
    expect(orders()).toEqual([[ids[1], ids[0], ...ids.slice(2)], [...ids.slice(0, -2), ids.at(-1), ids.at(-2)]])
    did.splice(0)
    turnAsker(s, ids[1])
    expect((did[0] as { patch: { voice: { askers: { on: boolean }[] } } }).patch.voice.askers.map((x) => x.on)).toEqual(s.settings.voice.askers.map((x, i) => (i === 1 ? !x.on : x.on)))
  })
  it('shows the one the keys are on', () => {
    const s = emptyState()
    const [first] = s.settings.voice.askers
    const html = renderToStaticMarkup(createElement(AiOrder, { s, who: { keys: [], plans: [], round: [], next: null } as never, sel: `asker:${first.id}` }))
    expect(html.match(/is-selected/g)).toHaveLength(1)
    expect(html).toContain(`data-row="asker:${first.id}"`)
  })
})
