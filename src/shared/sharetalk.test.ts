import { afterEach, describe, expect, it, vi } from 'vitest'
import { baseOf, cleanTalk, emptyState, migrate, openFlow, reduce, SAID_MAX, searchAll, TALK_MOST, zonedEpoch, type Action, type Entry, type MayorlyState } from '../core/index'
import { addedIn, addedLine, listOf, readAct, sourceOf, stepsOf, tellAdded, UNDO_MS, type GuestAct } from './share'

// Taking a task on a shared list, and writing under one: by its guests and by whose list it is.

const TZ = 'America/New_York'
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const ledger = (name: string): Action => ({ type: 'ledger/create', name, criterion: `What is ${name}`, glyph: 'House' as never })
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, ledger('Groceries'), ledger('Private'), ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const idOf = (s: MayorlyState, name = 'Groceries') => s.ledgers.find((l) => l.name === name)!.id
const of = (s: MayorlyState, title: string): Entry => s.entries.find((e) => e.title === title)!
const EDIT = { edit: true, notes: false }
const list = (s: MayorlyState, choice = EDIT, name?: string) => listOf(sourceOf(s, idOf(s, name)), choice, NOW)!
const row = (s: MayorlyState, title: string) => list(s).open.find((t) => t.title === title)!
/** Does it, and what the page was told. */
const does = (s: MayorlyState, a: GuestAct, by = 'Sam', now = NOW) => {
  const x = stepsOf(s, idOf(s), EDIT, a, by, now)
  return 'no' in x ? { s, no: x.no, n: 0 } : { s: run(s, now, ...x.steps), said: x.said, n: x.steps.length }
}

describe('taking a task', () => {
  it('has the list say whose it is, and puts it out of the owner\'s flow until it is given back', () => {
    const s = world('groceries: milk', 'groceries: eggs')
    const id = of(s, 'milk').id
    expect(row(s, 'milk')).toEqual({ id, title: 'milk', free: true })
    const took = does(s, { act: 'take', id })
    expect(took.said).toBe('Sam does milk')
    expect(row(took.s, 'milk')).toEqual({ id, title: 'milk', who: 'Sam' })
    // Where it stood: nothing jumps from under the finger that took it.
    expect(list(took.s).open.map((t) => t.title)).toEqual(['milk', 'eggs'])
    expect(openFlow(took.s).map((e) => e.title)).toEqual(['eggs'])
    // The same again is no change, somebody else cannot have it as well, and given back it is in the flow again.
    expect(does(took.s, { act: 'take', id })).toMatchObject({ n: 0, said: 'Sam does milk' })
    expect(does(took.s, { act: 'take', id }, 'Kim')).toMatchObject({ no: 'Sam has that one.' })
    const free = does(took.s, { act: 'leave', id })
    expect([row(free.s, 'milk').free, openFlow(free.s).length]).toEqual([true, 2])
    expect(does(free.s, { act: 'leave', id }).n).toBe(0)
  })
  it('is refused, with no word of why, where it waits for something of the owner\'s or the timer is on it', () => {
    let s = world('groceries: milk', 'groceries: eggs', 'private: ask the landlord')
    s = run(s, NOW, { type: 'entry/update', id: of(s, 'milk').id, patch: { wait: { kind: 'waiting', said: 'the refund', at: NOW } } },
      { type: 'desk/deploy', mode: 'pomodoro', supersetId: null, entryId: of(s, 'eggs').id, ledgerId: idOf(s), leisureId: null })
    for (const title of ['milk', 'eggs']) expect(does(s, { act: 'take', id: of(s, title).id })).toMatchObject({ no: 'That one cannot be taken just now.' })
    expect(JSON.stringify(list(s))).not.toContain('refund')
    expect(does(s, { act: 'take', id: of(s, 'ask the landlord').id }).no).toMatch(/not on this list/)
    expect(s.desk.block?.entryId).toBe(of(s, 'eggs').id)
  })
  it('is the owner\'s to give, by the name of somebody who was on the list', () => {
    let s = world('groceries: milk', 'groceries: eggs')
    s = does(s, { act: 'add', text: 'bread', id: 'share-1' }, 'Kim').s
    s = run(s, NOW, ...['milk', 'eggs'].map((t, i): Action => ({ type: 'entry/update', id: of(s, t).id, patch: { wait: { kind: 'waiting', said: ['kim', 'Robin'][i], at: NOW } } })))
    expect(row(s, 'milk').who).toBe('kim')
    // Somebody nobody there knows of is the owner's own affair.
    expect(row(s, 'eggs')).toEqual({ id: of(s, 'eggs').id, title: 'eggs' })
  })
})

describe('writing under a task', () => {
  const say = (id: string, text: string, k = text): GuestAct => ({ act: 'say', id, text, said: `share-${k}` })
  it('is read by both sides, the oldest first, and never on another ledger\'s list', () => {
    let s = world('groceries: milk')
    const id = of(s, 'milk').id
    s = does(s, say(id, 'only the small ones left')).s
    s = run(s, NOW + MIN, { type: 'entry/say', id, text: ' two of\n them then ' })
    expect(row(s, 'milk').talk).toEqual([{ id: 'share-only the small ones left', by: 'Sam', text: 'only the small ones left' }, { id: expect.any(String), by: '', text: 'two of them then' }])
    // The same line sent again is one line, and it is found like anything else that was written.
    expect(does(s, say(id, 'only the small ones left')).n).toBe(0)
    expect(searchAll(s, 'small ones', { now: NOW }).found.map((x) => x.title)).toEqual(['milk'])
    // Moved to another ledger, those who open that one's link read none of it.
    s = run(s, NOW, { type: 'entry/update', id, patch: { ledgerId: idOf(s, 'Private') } })
    expect(list(s, EDIT, 'Private').open).toEqual([{ id, title: 'milk', free: true }])
  })
  it('is taken back by who just wrote it, and by nobody ten minutes later', () => {
    const s = world('groceries: milk')
    const id = of(s, 'milk').id
    const said = does(s, say(id, 'none left')).s
    expect(row(does(said, { act: 'unsay', id, said: 'share-none left' }).s, 'milk').talk).toBeUndefined()
    expect(does(said, { act: 'unsay', id, said: 'share-none left' }, 'Sam', NOW + UNDO_MS + 1).no).toMatch(/stays/)
  })
  it('has an end: a line of so many letters, a task of so many lines', () => {
    let s = world('groceries: milk')
    const id = of(s, 'milk').id
    const long = readAct({ act: 'say', id, key: 'k'.repeat(16), text: 'x'.repeat(2000) }, (k) => k) as { text: string }
    expect(long.text).toHaveLength(SAID_MAX)
    for (let i = 0; i < TALK_MOST; i++) s = run(s, NOW, { type: 'entry/say', id, text: `line ${i}`, by: 'Sam' })
    expect(does(s, say(id, 'one more')).no).toMatch(/as much as fits/)
    expect(run(s, NOW, { type: 'entry/say', id, text: 'one more' }).entries).toEqual(s.entries)
    expect(readAct({ act: 'say', id, key: 'short', text: 'hello' }, (k) => k)).toBeNull()
    expect(cleanTalk([{ id: 'a', text: 'ok', at: 1, list: 'l', by: ' Sam\n' }, { id: 'a', text: 'twice', at: 2, list: 'l' }, { text: 'no id' }, null, 3])).toEqual([{ id: 'a', text: 'ok', at: 1, list: 'l', by: 'Sam' }])
  })
  it('stands through a merge, both sides\' lines, and through an app that knows nothing of it', () => {
    let s = world('groceries: milk')
    const id = of(s, 'milk').id
    s = run(s, NOW, { type: 'entry/say', id, text: 'first' })
    const here = run(s, NOW + MIN, { type: 'entry/say', id, text: 'from here' })
    const there = run(s, NOW + 2 * MIN, { type: 'entry/say', id, text: 'from there', by: 'Sam' })
    const both = reduce(here, { type: 'sync/merge', state: there, syncedAt: NOW, base: baseOf(s) }, { now: NOW + 3 * MIN, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state
    expect(row(both, 'milk').talk!.map((x) => x.text)).toEqual(['first', 'from here', 'from there'])
    const old = structuredClone(both)
    for (const e of old.entries) delete e.talk
    const back = reduce(both, { type: 'sync/replace', state: old }, { now: NOW + 4 * MIN, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state
    expect(row(back, 'milk').talk).toHaveLength(3)
    expect(migrate(JSON.parse(JSON.stringify(back)))!.entries).toEqual(back.entries)
  })
  it('is not on a copy, nor on the next one of a task that comes back', () => {
    let s = world('groceries: milk')
    const id = of(s, 'milk').id
    s = run(s, NOW, { type: 'entry/update', id, patch: { repeat: { every: 1, unit: 'week', on: [1] } as never } }, { type: 'entry/say', id, text: 'the blue one', by: 'Sam' }, { type: 'entry/duplicate', id }, { type: 'entry/complete', id })
    const open = s.entries.filter((e) => e.doneAt === null)
    expect(open.length).toBeGreaterThan(0)
    expect(open.every((e) => !e.talk && !e.wait)).toBe(true)
  })
})

describe('what the owner hears of it', () => {
  afterEach(() => void vi.unstubAllGlobals())
  it('is who took what and what they wrote, once, and nothing of their own answer', () => {
    const before = world('groceries: milk', 'groceries: eggs')
    const [milk, eggs] = [of(before, 'milk').id, of(before, 'eggs').id]
    const took = does(before, { act: 'take', id: milk }).s
    expect(addedLine(addedIn(before, took, NOW))).toBe('Sam takes milk')
    const wrote = does(took, { act: 'say', id: eggs, said: 'share-1', text: 'none left, shall I get the free range ones?' }).s
    expect(addedLine(addedIn(took, wrote, NOW))).toBe('Sam on eggs: none left, shall I get the free range ones?')
    expect(addedLine(addedIn(before, wrote, NOW))).toBe('Sam: 2 new things on Groceries')
    expect(addedIn(wrote, wrote, NOW)).toEqual([])
    const own = run(wrote, NOW, { type: 'entry/say', id: eggs, text: 'yes' }, { type: 'entry/update', id: eggs, patch: { wait: { kind: 'waiting', said: 'Sam', at: NOW } } })
    expect(addedIn(wrote, own, NOW)).toEqual([])
    // A week later it is no news to a computer that was off.
    expect(addedIn(before, wrote, NOW + 7 * 86_400_000)).toEqual([])
  })
  it('waits its minute on a page, whose timer is nobody else\'s to call', () => {
    const real = globalThis.setTimeout
    let waits = 0
    vi.stubGlobal('setTimeout', function (this: unknown, fn: () => void, ms: number) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
      waits++
      return real(fn, Math.min(ms, 1))
    })
    const lines: string[] = []
    const hear = tellAdded((l) => lines.push(l), () => true)
    const one = (title: string) => [{ id: title, by: 'Sam', title, ledger: 'Groceries' }]
    hear(one('milk'))
    hear(one('eggs'))
    expect([lines, waits]).toEqual([['Sam added milk to Groceries'], 1])
  })
})
