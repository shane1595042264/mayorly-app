import { describe, expect, it } from 'vitest'
import { emptyState, firstRunState, LEDGER_CAP, LEDGER_THEMES, readLine, reduce, type Action, type Ctx, type MayorlyState } from '../core/index'
import { GLYPH_NAMES } from './glyph-names'
import { allThings, firstLine, firstNew, HOURS, hoursNow, nothingHere, OFFERS, startLedgers, welcomeAt, WELCOME_OVER, withHours } from './welcome'

const NOW = Date.UTC(2026, 11, 28, 15)
let n = 0
const ctx: Ctx = { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'test' }
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, ctx).state, s)
const withLedgers = (...names: string[]) => run(firstRunState(NOW, ctx.newId), ...OFFERS.filter((o) => names.includes(o.name)).map((o): Action => ({ type: 'ledger/create', name: o.name, criterion: o.belongs, glyph: o.glyph, theme: o.theme })))

describe('the welcome\'s choices', () => {
  it('offers ledgers the app can make', () => {
    for (const o of OFFERS) {
      expect(GLYPH_NAMES).toContain(o.glyph)
      expect(LEDGER_THEMES).toContain(o.theme)
    }
    const s = withLedgers(...OFFERS.map((o) => o.name))
    expect(s.ledgers).toHaveLength(OFFERS.length)
    expect(new Set(s.ledgers.map((l) => l.code)).size).toBe(OFFERS.length)
    expect(new Set(s.ledgers.map((l) => l.theme)).size).toBe(OFFERS.length)
  })
  it('makes ledgers of what was picked, no name twice and none past the last bay', () => {
    const icon = () => 'plant'
    const own = [{ name: ' Garden ', belongs: ' Beds and ferns. ' }, { name: 'home', belongs: '' }, { name: ' ', belongs: 'nothing' }]
    const s = run(withLedgers('Work'), ...startLedgers(withLedgers('Work'), ['Home', 'Work'], own, icon))
    expect(s.ledgers.map((l) => [l.name, l.criterion])).toEqual([
      ['Work', OFFERS[0].belongs], ['Home', OFFERS[1].belongs], ['Garden', 'Beds and ferns.'],
    ])
    expect(new Set(s.ledgers.map((l) => l.theme)).size).toBe(3)
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Part ${i}`, belongs: '' }))
    expect(startLedgers(s, [], many, icon)).toHaveLength(LEDGER_CAP - 3)
  })
  it('knows somebody who has nothing here yet', () => {
    expect(nothingHere(emptyState())).toBe(true)
    expect(nothingHere(firstRunState(NOW, ctx.newId))).toBe(true)
    expect(nothingHere(withLedgers('Home'))).toBe(false)
    expect(nothingHere(run(emptyState(), { type: 'entry/capture', text: 'dishes' }))).toBe(false)
  })
  it('starts with weekdays by day, and puts each choice in and finds it again', () => {
    const s = withLedgers('Work', 'Home')
    expect(hoursNow(s)).toBe('days')
    for (const h of HOURS) {
      const next = run(s, { type: 'settings/update', patch: { calendar: withHours(s, h.id)! } })
      expect(hoursNow(next)).toBe(h.id)
    }
    expect(withHours(s, 'none')).toBeNull()
  })
  it('gives a job\'s hours to the ledger called Work, and leaves one chosen before', () => {
    const s = withLedgers('Work', 'Home')
    const [work, home] = s.ledgers
    expect(withHours(s, 'job')!.work.ledgerIds).toEqual([work.id])
    const had = { ...s, settings: { ...s.settings, calendar: { ...s.settings.calendar, work: { ...s.settings.calendar.work, ledgerIds: [home.id] } } } }
    expect(withHours(had, 'job')!.work.ledgerIds).toEqual([home.id])
    expect(withHours(withLedgers('Home'), 'job')!.work.ledgerIds).toEqual([])
    // Hours of one's own are none of the choices.
    const own = { ...s, settings: { ...s.settings, calendar: { ...s.settings.calendar, hours: [[], [], [], [], [], [], [{ start: 60, end: 120 }]] } } }
    expect(hoursNow(own)).toBeNull()
  })
  it('offers a first line in a ledger they have', () => {
    for (const o of OFFERS) {
      const s = withLedgers(o.name)
      const f = readLine(firstLine(s.ledgers), s.ledgers, NOW, 'UTC', 540)
      expect(f.ledgerId).toBe(s.ledgers[0].id)
      expect(f.estimateMin).toBeGreaterThan(0)
    }
    expect(firstLine([{ name: 'Garden' }])).toBe('garden: book the dentist ~15')
    expect(firstLine([])).toBe('book the dentist ~15')
  })
  it('is shown to somebody new, once, and goes on where it was left', () => {
    const steps = ['hello', 'ledgers', 'keys'] as const
    const s = firstRunState(NOW, ctx.newId)
    expect(welcomeAt(s, null, steps)).toBe('hello')
    expect(welcomeAt(s, 'ledgers', steps)).toBe('ledgers')
    // Begun, it goes on though there is something by now.
    expect(welcomeAt(withLedgers('Home'), 'keys', steps)).toBe('keys')
    expect(welcomeAt(withLedgers('Home'), null, steps)).toBeNull()
    expect(welcomeAt(s, WELCOME_OVER, steps)).toBeNull()
    // A step of another version is none of these.
    expect(welcomeAt(withLedgers('Home'), 'voice', steps)).toBeNull()
  })
  it('finds what was written down, wherever it went', () => {
    const s = withLedgers('Home')
    const had = allThings(s)
    expect(firstNew(s, had)).toBeNull()
    expect(firstNew(run(s, { type: 'entry/capture', text: 'home: water the ferns' }), had)).toMatchObject({ kind: 'entry', title: 'water the ferns' })
    expect(firstNew(run(s, { type: 'entry/capture', text: 'couch: the next episode' }), had)).toMatchObject({ kind: 'couch' })
    expect(firstNew(run(s, { type: 'entry/capture', text: 'chore: dishes' }), had)).toMatchObject({ kind: 'chore', title: 'dishes' })
  })
})
