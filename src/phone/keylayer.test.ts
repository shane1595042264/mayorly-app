import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { countSoFar } from '../renderer/src/lib/count'
import { listen } from './keylayer'

// Only the parts of a screen the keys ask for. The list, the counts and the routing of a press are real.
const state = vi.hoisted(() => ({
  settings: { tips: { rows: 'keys', digits: 'tabs', letters: true } },
  entries: [{ id: 'work', doneAt: null }], leisure: [{ id: 'show', archivedAt: null }], desk: { status: 'idle' },
  chores: [{ id: 'dishes', title: 'Dishes', removedAt: null, doneAt: null, repeat: null }],
}))
const calls = vi.hoisted(() => ({ clearTask: vi.fn(), deleteTask: vi.fn(), putOff: vi.fn() }))
const chores = vi.hoisted(() => ({ finish: vi.fn(), later: vi.fn(), remove: vi.fn() }))
vi.mock('./taskacts', () => calls)
vi.mock('./choreacts', () => chores)
vi.mock('./store', () => ({ current: () => state, currentEngine: () => ({ on: () => () => {} }) }))
vi.mock('./webkeys', () => ({ keyboard: () => true, keysOn: () => true, onKeys: () => () => {} }))
vi.mock('./sheets', () => ({ topLayer: () => sheet }))
vi.mock('./focus', () => ({ put: (el: Item) => el.focus() }))
vi.mock('./pages', () => ({ pageBack: () => false }))
vi.mock('./marks', () => ({ marking: () => false }))
vi.mock('./keymarks', () => ({
  box: 'box', search: 'search', draw: vi.fn(), reveal: vi.fn(),
  rowsIn: (page: Item) => page.rows, mainOf: (x: Item) => x.main ?? x, rowOf: (x: Item) => (page.rows.includes(x) || sheet?.rows.includes(x) ? x : null),
  onSheet: () => [{ el: input, code: 't' }, { el: save, code: 'Enter' }, { el: icons, code: 'i' }],
  inFront: (at: Item) => (at === icons ? [{ el: icon, code: 'ba' }] : [{ el: input, code: 'ab' }]),
  inView: (x: Item) => page.rows.indexOf(x) >= top, isMany: (x: Item) => x === icons,
  press: (el: Item) => { pressed.push(el); if (el === input) el.focus() },
}))

class Item {
  dataset: Record<string, string> = {}
  isConnected = true
  rows: Item[] = []
  main?: Item
  tick?: Item
  constructor(public kind = 'button') {}
  matches(selector: string) { return selector.split(', ').includes(this.kind) || (selector === 'search' && this.kind === 'box') || (selector === ':focus-visible' && this === active) }
  hasAttribute() { return false }
  removeAttribute() {}
  toggleAttribute() {}
  querySelectorAll() { return [] }
  closest(s: string) { return ['task', 'chore'].some((x) => this.dataset[x] && s.includes(`[data-${x}]`)) || this.matches(s) ? this : null }
  focus() { active = this }
  querySelector(s: string) {
    if (s.startsWith('.chore-tick')) return this.tick ?? null
    if (s.startsWith('.screen')) return page
    if (s === 'search') return input
    return null
  }
}
let active: Item
let sheet: Item | null
/** The first row that shows where the page is scrolled to. */
let top = 0
let pressed: Item[] = []
const input = new Item('box')
const [save, icons, icon] = [new Item(), new Item('group'), new Item()]
const page = new Item()
page.dataset.place = 'ledgers'
page.rows = Array.from({ length: 30 }, () => new Item())
page.rows[0].dataset.task = 'work'
const run = vi.fn()
let layer: ReturnType<typeof listen>
/** What the page would do before its next picture. */
let paint: () => void
function key(k: string, repeat = false, type = 'keydown') {
  const preventDefault = vi.fn()
  layer.key({ key: k, code: k === ' ' ? 'Space' : k, type, repeat, target: active, preventDefault, stopPropagation() {} } as unknown as KeyboardEvent)
  return preventDefault
}
beforeEach(() => {
  vi.stubGlobal('HTMLElement', Item)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', Object.assign(new EventTarget(), { documentElement: new Item(), querySelector: (s: string) => s === '.stage[data-place]' ? page : null }))
  vi.stubGlobal('ResizeObserver', class { disconnect() {} })
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => { paint = f; return 1 })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  active = page
  sheet = null
  top = 0
  pressed = []
  state.settings.tips.digits = 'tabs'
  layer = listen(run)
})
afterEach(() => { layer.stop(); vi.unstubAllGlobals(); vi.clearAllMocks() })

it('counts from before the press, past repeats, then releases the digits to the places', () => {
  key('j')
  key('j', true)
  key('1')
  key('2')
  key('j', true)
  expect(active).toBe(page.rows[11])
  expect(countSoFar()).toBe('12')
  key('j', false, 'keyup')
  key('4')
  expect(run).toHaveBeenCalledExactlyOnceWith('couch')
})

it('takes digits first when asked, and still turns places with q and e', () => {
  state.settings.tips.digits = 'rows'
  key('4')
  key('ArrowDown')
  expect(active).toBe(page.rows[3])
  key('ArrowDown', false, 'keyup')
  key('G')
  expect(active).toBe(page.rows.at(-1))
  key('k')
  expect(active).toBe(page.rows.at(-2))
  key('g')
  expect(active).toBe(page.rows[0])
  key('q')
  key('e')
  expect(run.mock.calls).toEqual([['desk'], ['calendar']])
})

it('keeps a step on the top sheet, gives the box the cursor only on Enter and leaves typing alone', () => {
  sheet = new Item('[role=dialog]')
  const row = new Item('label')
  row.main = input
  sheet.rows = [row]
  key('j')
  expect(active).toBe(row)
  row.tick = new Item()
  key(' ')
  expect(pressed).toEqual([row.tick])
  key('Enter')
  expect(active).toBe(input)
  for (const k of ['j', 'n', '/', 'f', 'Enter', ' ']) expect(key(k)).not.toHaveBeenCalled()
  key('Escape')
  expect(active).toBe(sheet)
  key('t')
  expect(active).toBe(input)
  key('Escape')
  expect(key('Escape')).not.toHaveBeenCalled()
  expect(run).not.toHaveBeenCalled()
})

it('cancels F a step before a sheet and accepts only a whole mark', () => {
  sheet = new Item('[role=dialog]')
  key('f')
  key('a')
  expect(key('Escape')).toHaveBeenCalledOnce()
  expect(key('Escape')).not.toHaveBeenCalled()
  key('f')
  key('x')
  expect(calls.deleteTask).not.toHaveBeenCalled()
  key('f')
  key('a')
  key('b')
  expect(active).toBe(input)
})

it('uses the task acts, never twice for one held key, and moves to the neighbour', () => {
  key('j')
  key('z')
  expect(calls.putOff).toHaveBeenCalledExactlyOnceWith('work')
  key('x', true)
  expect(calls.deleteTask).not.toHaveBeenCalled()
  key('x')
  expect(calls.deleteTask).toHaveBeenCalledExactlyOnceWith('work')
  expect(active).toBe(page.rows[1])
  key('k')
  key('c')
  expect(calls.clearTask).toHaveBeenCalledExactlyOnceWith('work')
})

it('hands focus down from a search and back up, leaving Enter and Space on the button', () => {
  active = input
  key('ArrowDown')
  expect(active).toBe(page.rows[0])
  expect(key('Enter')).not.toHaveBeenCalled()
  expect(key(' ')).not.toHaveBeenCalled()
  key('ArrowUp')
  expect(active).toBe(input)
  expect(key('Enter')).not.toHaveBeenCalled()
})

it('uses the focused row after Tab and never acts on a row which has left the page', () => {
  active = page.rows[3]
  key('j')
  expect(active).toBe(page.rows[4])
  key('g')
  const first = page.rows.shift()!
  try {
    key('x')
    expect(calls.deleteTask).not.toHaveBeenCalled()
  } finally { page.rows.unshift(first) }
})

it.each(['scroll', 'click', 'pointerdown'])('takes the two letters away on %s', (event) => {
  key('f')
  key('a')
  window.dispatchEvent(new Event(event))
  expect(key('b')).not.toHaveBeenCalled()
  expect(active).toBe(page)
})

it('begins with what is on the screen where no row is picked', () => {
  top = 7
  key('j')
  expect(active).toBe(page.rows[7])
  key('j', false, 'keyup')
  active = page
  window.dispatchEvent(new Event('pointerdown'))
  key('3')
  expect(run).toHaveBeenCalledExactlyOnceWith('calendar')
})

it('gives a chore what its circle and its sheet do, and a couch item no tomorrow', () => {
  page.rows[1].dataset.chore = 'dishes'
  page.rows[4].dataset.task = 'show'
  key('g')
  for (const k of ['j', 'z', 'k', 'c', 'k', 'x']) key(k)
  expect([chores.later, chores.finish, chores.remove].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
  expect(active).toBe(page.rows[2])
  expect(chores.later.mock.calls[0][0]).toBe(state.chores[0])
  key('j')
  key('j')
  key('z')
  expect(active).toBe(page.rows[4])
  expect(calls.putOff).not.toHaveBeenCalled()
  key('c')
  expect(calls.clearTask).toHaveBeenLastCalledWith('show')
  delete page.rows[1].dataset.chore
  delete page.rows[4].dataset.task
})

it('presses the main button of a sheet with Enter, never by a held one nor from a row or a box', () => {
  sheet = new Item('[role=dialog]')
  sheet.rows = [new Item()]
  active = sheet
  key('Enter', true)
  expect(pressed).toEqual([])
  key('E')
  key('Enter')
  expect(pressed).toEqual([save])
  key('j')
  expect(key('Enter')).not.toHaveBeenCalled()
  active = input
  key('Enter')
  expect(pressed).toEqual([save])
})

it('puts letters on each of a big group by the one letter it has', () => {
  sheet = new Item('[role=dialog]')
  active = sheet
  key('i')
  expect(pressed).toEqual([])
  // Its own way into view is no scroll of the person's.
  window.dispatchEvent(new Event('scroll'))
  key('b')
  key('a')
  expect(pressed).toEqual([icon])
  key('t')
  expect(active).toBe(input)
})

it('goes on with the next row when one went, and begins another list anew', () => {
  const rows = page.rows
  try {
    key('j')
    key('j')
    paint()
    page.rows = rows.filter((x) => x !== rows[1])
    paint()
    expect(active).toBe(rows[2])
    page.rows = [new Item(), new Item(), new Item()]
    paint()
    active = page
    key('j')
    expect(active).toBe(page.rows[0])
  } finally { page.rows = rows }
})
