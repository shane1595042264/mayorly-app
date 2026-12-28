import { describe, expect, it } from 'vitest'
import { DEFAULT_HOTKEYS, firstRunState, parseSuperset, readLine, reduce, type Action, type Ctx, type MayorlyState } from '../core/index'
import { KEYS } from '../renderer/src/lib/keymap'
import { HOURS, OFFERS } from './welcome'
import { EXAMPLES, HOW, lookUp, privacyAt, STORED, WHAT, WHAT_TOMATO, withKeys, WORDS } from './words'

const NOW = Date.UTC(2026, 11, 28, 15)
let n = 0
const ctx: Ctx = { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'test' }
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, ctx).state, s)
const withLedgers = (...names: string[]) => run(firstRunState(NOW, ctx.newId), ...OFFERS.filter((o) => names.includes(o.name)).map((o): Action => ({ type: 'ledger/create', name: o.name, criterion: o.belongs, glyph: o.glyph, theme: o.theme })))

const said = [WHAT, WHAT_TOMATO, ...WORDS.flatMap((w) => [w.word, w.means, w.also]), ...HOW.flatMap((h) => [h.title, h.says, h.phone, h.also]), ...STORED.flatMap((x) => [x.what, x.where, x.phone, x.also]), ...Object.values(EXAMPLES), ...OFFERS.flatMap((o) => [o.name, o.belongs, o.task]), ...HOURS.flatMap((h) => [h.title, h.says])]

describe('the words', () => {
  it('has no dash nobody types, and nothing out of one person\'s life', () => {
    for (const t of said) {
      expect(t).not.toMatch(/[\u2013\u2014]/)
      expect(t).not.toMatch(/leetcode|dance|legal|career/i)
      expect(t.trim()).toBe(t)
      expect(t).not.toBe('')
    }
  })
  it('says what each of Mayorly\'s own words means, once', () => {
    const words = WORDS.map((w) => w.word)
    expect(new Set(words).size).toBe(words.length)
    for (const w of ['Tomato', 'Ledger', 'Flow', 'Superset', 'Couch', 'Tray', 'Harvest', 'Parked', 'Clerk', 'House rule', 'Recipe', 'Chore']) expect(words).toContain(w)
    // Nothing is explained by itself alone.
    for (const w of WORDS) expect(w.means.toLowerCase().replace(/[^a-z ]/g, '')).not.toBe(w.word.toLowerCase())
  })
  it('names only shortcuts and keys there are', () => {
    expect(HOW).toHaveLength(19)
    const keys = HOW.flatMap((h) => withKeys(h.says)).flatMap((x) => (typeof x === 'string' ? [] : [x.key]))
    expect(keys.length).toBeGreaterThan(12)
    for (const k of keys) expect(k in DEFAULT_HOTKEYS || KEYS.some((d) => d.id === k), k).toBe(true)
    // A phone has no keys to press.
    for (const h of HOW) expect(h.phone).not.toContain('{')
  })
  it('cuts a line at its keys and loses nothing of it', () => {
    expect(withKeys('Press {capture} now')).toEqual(['Press ', { key: 'capture' }, ' now'])
    expect(withKeys('{pause}')).toEqual([{ key: 'pause' }])
    expect(withKeys('nothing')).toEqual(['nothing'])
  })
  it('has the policy at the server it is told of', () => {
    expect(privacyAt()).toMatch(/^https:\/\/.+\/privacy$/)
    expect(privacyAt('https://example.test/')).toBe('https://example.test/privacy')
  })
})

describe('the examples', () => {
  it('are read as they say', () => {
    const s = withLedgers('Home', 'Study')
    const home = s.ledgers.find((l) => l.name === 'Home')!
    const f = readLine(EXAMPLES.capture, s.ledgers, NOW, 'UTC', 540)
    expect(f).toMatchObject({ ledgerId: home.id, estimateMin: 15, title: 'book the dentist' })
    expect(readLine(`fix the tap ${EXAMPLES.tag}`, s.ledgers, NOW, 'UTC', 540).ledgerId).toBe(home.id)
    expect(readLine(EXAMPLES.often, s.ledgers, NOW, 'UTC', 540).repeat).toBeTruthy()
    expect(parseSuperset(EXAMPLES.superset, s.ledgers, ctx.newId).ok).toBe(true)
  })
})

describe('looking something up', () => {
  const find = (q: string) => lookUp(WORDS, q, (w) => ({ name: w.word, rest: `${w.means} ${w.also}` })).map((w) => w.word)
  it('goes by every word typed, the name first', () => {
    expect(find('')).toHaveLength(WORDS.length)
    expect(find('ledger')[0]).toBe('Ledger')
    expect(find('project')).toContain('Ledger')
    expect(find('cáptùre')).toContain('Capture')
    expect(find('long break')).toEqual(['Rest'])
    expect(find('qqqq')).toEqual([])
  })
})
