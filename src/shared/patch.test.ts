import { isDeepStrictEqual } from 'node:util'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  accountCopy, baseOf, couchTomatoes, dayStats, entrySpentMs, entryTomatoes, everOn, leisureSpentMs, recentTasks, reduce, sampleState, SCOPES, startOfDay,
  type Action, type Ctx, type MayorlyState, type ScopedKey, type SyncBase,
} from '../core/index'
import { frozen } from '../core/frozen.fixture'
import { longId, seeded, years } from '../core/scale.fixture'
import { changed, changeOf, follow, follower, teller, type Patch, type StateLine } from './patch'
import { makeUndo } from './undo'
import { replanAction } from './windows'

const MIN = 60_000
const DAY = 24 * 60 * MIN
const T0 = new Date('2026-12-07T09:00:00').getTime()

/** As it comes out at the other end of a line between two processes: nothing in it is the object that went in. */
const sent = <T>(x: T): T => structuredClone(x)
const bytes = (x: unknown) => (x === null ? 0 : JSON.stringify(x).length)

/** Runs of a hundred steps; `SEEDS=500` for more. */
const SEEDS = Number(process.env.SEEDS ?? 40)
const WORDS = ['dishes', 'water the ferns', 'dentist by Friday', 'sweep the porch 25', 'call the plumber tomorrow', 'mop every Sunday', 'chore: dust', 'LEG: read the lease', 'pick a film']

/** Anything somebody may do, or a clock, a sync or an agent, at random: some of it makes no sense where it is done, as in life. */
function anything(s: MayorlyState, r: () => number, now: number, n: number): Action {
  const pick = <T,>(from: readonly T[]): T | undefined => from[Math.floor(r() * from.length)]
  const id = (from: readonly { id: string }[]) => (r() < 0.03 ? 'nobody' : pick(from)?.id ?? 'nobody')
  const open = s.entries.filter((e) => e.doneAt === null)
  const [entry, any, ledger, couch, market] = [id(open), id(s.entries), id(s.ledgers), id(s.leisure), id(s.market)]
  const text = `${pick(WORDS)!} ${n}`
  const day = new Date(now + Math.floor(r() * 9) * DAY).toISOString().slice(0, 10)
  const all: (() => Action)[] = [
    () => ({ type: 'desk/tick' }), () => ({ type: 'desk/tick' }), () => ({ type: 'desk/tick' }),
    () => ({ type: 'desk/claim', name: 'here' }), () => ({ type: 'desk/pause' }), () => ({ type: 'desk/resume' }), () => ({ type: 'desk/resume' }), () => ({ type: 'desk/skip' }), () => ({ type: 'desk/skipRest' }), () => ({ type: 'desk/switch' }),
    () => ({ type: 'desk/standDown' }), () => ({ type: 'desk/leave', at: now }), () => ({ type: 'desk/back' }),
    () => ({ type: 'desk/select', entryId: entry }), () => ({ type: 'desk/select', leisureId: couch }), () => ({ type: 'desk/select', ledgerId: ledger }),
    () => ({ type: 'desk/deploy', mode: pick(['pomodoro', 'blitz', 'superset', 'couch'] as const)!, entryId: entry, leisureId: couch, supersetId: id(s.supersets) }),
    () => ({ type: 'entry/capture', text, start: r() < 0.2 }), () => ({ type: 'entry/add', title: text, ledgerId: ledger, estimateMin: 25 }), () => ({ type: 'entry/note', id: any, text }),
    () => ({ type: 'entry/subtask-add', id: entry, text }), () => ({ type: 'entry/subtask-toggle', id: any, subId: pick(s.entries.find((e) => e.id === any)?.subtasks ?? [])?.id ?? 'x' }), () => ({ type: 'entry/cue-add', id: r() < 0.5 ? entry : couch, text }),
    () => ({ type: 'entry/update', id: any, patch: pick([{ title: text }, { ledgerId: ledger }, { due: now + 2 * DAY }, { due: null }, { rush: true }, { estimateMin: 50 }, { notBefore: now + DAY }, { remindAt: now + 60 * MIN }])! }),
    () => ({ type: 'entry/batch', ids: open.slice(0, 4).map((e) => e.id), to: pick(['clear', 'delete', 'couch', { day }] as const) }), () => ({ type: 'entry/batch', ids: open.slice(-3).map((e) => e.id), patch: { ledgerId: ledger } }),
    () => ({ type: 'entry/import', items: [{ id: `import:${n}`, title: text }] } as unknown as Action),
    () => ({ type: 'entry/complete', id: entry }), () => ({ type: 'entry/complete', id: entry }), () => ({ type: 'entry/reopen', id: any }), () => ({ type: 'entry/skip', id: entry }), () => ({ type: 'entry/delete', id: any }), () => ({ type: 'entry/move', id: entry, toIndex: Math.floor(r() * 8) }),
    () => ({ type: 'entry/restore', id: id(s.trash) }), () => ({ type: 'trash/drop', id: id(s.trash) }), () => (r() < 0.2 ? { type: 'trash/empty' } : { type: 'desk/tick' }), () => ({ type: 'entry/toLeisure', id: entry }), () => ({ type: 'entry/toChore', id: entry }),
    () => ({ type: 'ledger/create', name: `Garden ${n}`, criterion: 'Things that grow.', glyph: 'plant' }), () => ({ type: 'ledger/update', id: ledger, patch: { name: `Porch ${n}` } }), () => (r() < 0.3 ? { type: 'ledger/delete', id: ledger } : { type: 'desk/tick' }),
    () => ({ type: 'leisure/add', title: text }), () => ({ type: 'leisure/clear', id: couch }), () => ({ type: 'leisure/delete', id: couch }), () => ({ type: 'leisure/restore', id: couch }),
    () => ({ type: 'market/add', title: text, price: 1 }), () => ({ type: 'market/buy', id: market }), () => ({ type: 'market/undo' }), () => ({ type: 'market/delete', id: market }),
    () => ({ type: 'chore/add', title: text, repeat: pick([null, { every: 1, unit: 'day' }] as never[]) }), () => ({ type: 'chore/done', id: id(s.chores) }), () => ({ type: 'chore/remove', id: id(s.chores) }), () => ({ type: 'chore/another' }), () => ({ type: 'chore/later' }),
    () => ({ type: 'rule/add', text }), () => ({ type: 'rule/delete', id: id(s.houseRules) }),
    () => ({ type: 'calendar/event-add', title: text, start: now + 60 * MIN, end: now + 120 * MIN, entryId: r() < 0.3 ? entry : null }), () => ({ type: 'calendar/event-update', id: id(s.calendar.events), patch: { start: now + 90 * MIN, end: now + 150 * MIN } }), () => ({ type: 'calendar/event-delete', id: id(s.calendar.events) }),
    () => ({ type: 'calendar/pin', blockId: id(s.calendar.blocks) }), () => ({ type: 'calendar/work-day', day, off: r() < 0.5 }),
    () => ({ type: 'settings/update', patch: pick([{ hudScale: 0.7 + r() }, { focusMin: 25 + Math.floor(r() * 30) }, { sound: r() < 0.5 }, { text: { ...s.settings.text, deck: 1 + r() / 2 } }, { keymap: { 'list.down': [`Key${n}`] } }, { ownKeys: r() < 0.5 ? {} : { [`do:${n}`]: 'Alt+Shift+F9' } }])! }),
    () => ({ type: 'settings/scope', key: pick(Object.keys(SCOPES) as ScopedKey[])!, scope: pick(['universal', 'device'] as const)! }),
    () => ({ type: 'birthdays/read', people: [{ id: `p${n}`, name: 'Ada', month: 3, day: 1 + (n % 28) }] } as unknown as Action),
    () => ({ type: 'voice/ear', on: r() < 0.5 }),
    () => replanAction(s, now) ?? { type: 'desk/tick' }, () => replanAction(s, now) ?? { type: 'desk/tick' },
  ]
  return pick(all)!()
}

/** What the page works out of the log, of whatever it has. */
const read = (s: MayorlyState, now: number) => [
  ...s.entries.map((e) => [entryTomatoes(s, e.id, now), entrySpentMs(s, e.id, now), everOn(s, e.id)]),
  ...s.leisure.map((x) => [couchTomatoes(s, x.id, now), leisureSpentMs(s, x.id, now)]),
  dayStats(s, startOfDay(now), now), recentTasks(s, 20),
]

describe('what a page is sent', () => {
  it('has the page show the very state there is, whatever is done to it, and keeps every object that says the same', async () => {
    let [steps, spoke, synced, undone] = [0, 0, 0, 0]
    for (let seed = 1; seed <= SEEDS; seed++) {
      const r = seeded(seed)
      let [now, ids] = [T0, 0]
      const newId = () => `${seed}-${ids++}`
      const ctx = (device = 'here'): Ctx => ({ now, newId, random: r, device })
      let s = sampleState(now, newId)
      // Another device of the same account, and what the two last had in common.
      let there = reduce(sent(s), { type: 'desk/claim', name: 'there' }, ctx('there')).state
      let base: SyncBase = baseOf(s)
      let since = now
      let page = sent(s)
      let was = s
      /** The page after one more step: as good as the state, and nothing in it new that says what was there already. */
      const told = (why: string) => {
        const c = changeOf(was, s)
        const before = frozen(page)
        if (c) page = follow(page, sent(c))
        // Said by the test only where it is not so: the test's own look is ten times as slow.
        if (!isDeepStrictEqual(page, s)) expect(page, `${seed}: ${why}`).toStrictEqual(s)
        for (const key of Object.keys(s) as (keyof MayorlyState)[]) {
          const [x, y] = [was[key], s[key]]
          if (x === y && page[key] !== before[key]) throw new Error(`${seed}: ${why} made ${key} anew`)
          if (Array.isArray(x) && Array.isArray(y)) {
            const mine = page[key] as unknown[]
            const had = before[key] as unknown[]
            for (let i = 0; i < x.length; i++) if (x[i] === y[i] && mine[i] !== had[i]) throw new Error(`${seed}: ${why} made one of ${key} anew`)
          }
        }
        was = s
        steps++
        if (c) spoke++
      }
      const act = (a: Action) => {
        // One that throws leaves the state as it was, as it does in the app.
        try { s = reduce(s, a, ctx()).state } catch { return }
        told(a.type)
      }
      const undo = makeUndo({ state: () => s, ctx, act, note: () => {} })
      for (let i = 0; i < 100; i++) {
        now += r() < 0.1 ? Math.floor(r() * 40) * MIN : Math.floor(r() * 90_000)
        if (r() < 0.4) there = reduce(there, anything(there, r, now, 1000 + i), ctx('there')).state
        const roll = r()
        if (roll < 0.04) {
          act({ type: 'sync/merge', state: sent(accountCopy(there)), syncedAt: since, base, ...(r() < 0.5 ? { agent: 'Claude' } : {}) })
          there = reduce(there, { type: 'sync/replace', state: sent(accountCopy(s)) }, ctx('there')).state
          base = baseOf(s)
          since = now
          synced++
        } else if (roll < 0.06) {
          act({ type: 'sync/replace', state: JSON.parse(JSON.stringify(accountCopy(there))) })
          base = baseOf(s)
          since = now
          synced++
        } else if (roll < 0.14) {
          const n = steps
          if (r() < 0.7) undo.undo()
          else undo.redo()
          undone += steps - n
        } else {
          const [a, before] = [anything(s, r, now, i), s]
          act(a)
          undo.acted(a, before)
          // What was done in one moment is one step of the undo, closed as the moment ends.
          await null
        }
        if (r() < 0.1) expect(read(page, now)).toEqual(read(sent(s), now))
      }
    }
    expect(steps).toBeGreaterThan(SEEDS * 90)
    expect(Math.min(spoke / 20, synced, undone)).toBeGreaterThan(SEEDS)
  })

  const roundTrip = (a: unknown, b: unknown) => {
    const c = changeOf(a, b)
    expect(c ? changed(frozen(a), sent(c)) : a).toStrictEqual(b)
    return c
  }
  const items = (ids: string) => [...ids].map((id) => ({ id, text: `the one called ${id}` }))

  it('sends of a list what came, went, moved and changed, and where the rest stood', () => {
    const [a, d] = ['abcdef', 'the one called d']
    expect(roundTrip(items(a), items(a))).toBeNull()
    expect(roundTrip(items(a), items('abcdefg'))).toEqual({ list: [[0, 6], { add: items('g') }] })
    expect(roundTrip(items(a), items('abdef'))).toEqual({ list: [[0, 2], [3, 3]] })
    expect(roundTrip(items(a), items('fabcde'))).toEqual({ list: [[5, 1], [0, 5]] })
    expect(roundTrip(items(a), items('bcdefa'))).toEqual({ list: [[1, 5], [0, 1]] })
    expect(roundTrip(items(a), items('abxcdef'))).toEqual({ list: [[0, 2], { add: items('x') }, [2, 4]] })
    expect(roundTrip(items(a), items(a).map((x) => (x.id === 'd' ? { ...x, done: true } : x)))).toEqual({ list: [[0, 3], { add: [{ id: 'd', text: d, done: true }] }, [4, 2]] })
    expect(roundTrip(items(a), [])).toEqual({ list: [] })
    expect(roundTrip([], items('a'))).toEqual({ list: [{ add: items('a') }] })
    for (let seed = 1; seed <= 400; seed++) {
      const r = seeded(seed)
      const some = () => items([...'abcdefghij'].filter(() => r() < 0.7).sort(() => r() - 0.5).join('')).map((x) => (r() < 0.2 ? { ...x, text: 'another' } : x))
      roundTrip(some(), some())
      // Things without an id, twice the same among them.
      roundTrip(Array.from({ length: 6 }, () => Math.floor(r() * 3)), Array.from({ length: 7 }, () => Math.floor(r() * 3)))
    }
  })

  it('tells what is not there from what is there and empty', () => {
    roundTrip({ a: 1, b: undefined }, { a: 1 })
    roundTrip({ a: 1 }, { a: 1, b: undefined })
    roundTrip({ a: undefined }, { b: undefined })
    roundTrip({ a: [undefined], b: null }, { a: [null], b: {} })
    roundTrip({ a: { x: undefined, y: 1 } }, { a: { z: undefined, y: 1 } })
    roundTrip({ list: [{ id: 'a', x: undefined }] }, { list: [{ id: 'a' }] })
  })
})

describe('the line between the two', () => {
  /** A main process and a page with a line between them that loses what it is told to lose, and is as slow as it is told to be. */
  function line(first: MayorlyState) {
    let s = first
    let [asked, ids] = [0, 0]
    const heard: ((p: Patch) => void)[] = []
    const answers: (() => void)[] = []
    const lose = { patch: false, answer: false, wait: false }
    const main = teller(() => s, (p) => { const x = sent(p); if (!lose.patch) for (const fn of heard) fn(x) })
    const states: StateLine = {
      whole: () => {
        asked++
        const w = sent(main.whole())
        if (lose.answer) return Promise.reject(new Error('no answer'))
        return new Promise((done) => (lose.wait ? answers.push(() => done(w)) : done(w)))
      },
      onPatch: (fn) => (heard.push(fn), () => {}),
    }
    return {
      states, lose,
      asked: () => asked,
      state: () => s,
      answer: () => { lose.wait = false; for (const fn of answers.splice(0)) fn() },
      act: (a: Action) => { s = reduce(s, a, { now: T0, newId: () => `n${ids++}`, random: () => 0.5, device: 'here' }).state; main.tell() },
    }
  }
  const note = (text: string): Action => ({ type: 'entry/capture', text })
  let l: ReturnType<typeof line>
  let ids = 0
  beforeEach(() => { l = line(sampleState(T0, () => `s${ids++}`)) })
  /** A page that shows what it hears. */
  const page = (later?: Parameters<typeof follower>[1]) => {
    const f = follower(l.states, later)
    const shown: { s?: MayorlyState; times: number } = { times: 0 }
    f.onState((s) => { shown.s = s; shown.times++ })
    return { shown, f }
  }

  it('is given all of it once, and what is new from there on', async () => {
    const { shown, f } = page()
    l.act(note('dishes'))
    // Nobody there has asked for it: a caption shows no state, and never has one.
    expect([shown.times, l.asked()]).toEqual([0, 0])
    expect(await f.getState()).toStrictEqual(l.state())
    for (const text of ['ferns', 'porch', 'dentist']) {
      l.act(note(text))
      expect(shown.s).toStrictEqual(l.state())
    }
    expect(await f.getState()).toBe(shown.s)
    expect(l.asked()).toBe(1)
  })

  it('asks for all of it again when one was lost, once, whichever comes next', async () => {
    const { shown, f } = page()
    await f.getState()
    l.lose.patch = true
    l.act(note('dishes'))
    l.act(note('ferns'))
    l.lose.patch = false
    const before = shown.s
    l.act(note('porch'))
    l.act(note('dentist'))
    // The last good one stays up until then.
    expect(shown.s).toBe(before)
    await vi.waitFor(() => expect(shown.s).toStrictEqual(l.state()))
    l.act(note('film'))
    expect(shown.s).toStrictEqual(l.state())
    expect(l.asked()).toBe(2)
  })

  it('takes in what came while all of it was on its way, whatever comes first', async () => {
    const { shown, f } = page()
    l.lose.wait = true
    const first = f.getState()
    l.act(note('dishes'))
    l.act(note('ferns'))
    expect(shown.times).toBe(0)
    l.answer()
    await first
    expect(shown.s).toStrictEqual(l.state())
    expect([shown.times, l.asked()]).toEqual([1, 1])
  })

  it('asks again after a while when nobody answered', async () => {
    const waits: (() => void)[] = []
    const { f } = page((fn) => void waits.push(fn))
    l.lose.answer = true
    const first = f.getState()
    await vi.waitFor(() => expect(waits.length).toBe(1))
    l.lose.answer = false
    waits[0]()
    expect(await first).toStrictEqual(l.state())
  })

  it('has all of it sent again when a patch does not fit what is there', async () => {
    let broken: (p: Patch) => void = () => {}
    const g = follower({ whole: l.states.whole, onPatch: (fn) => { broken = fn; return () => {} } })
    let shows: MayorlyState | null = null
    g.onState((s) => (shows = s))
    await g.getState()
    broken({ from: 1, n: 2, change: { of: { entries: { list: [[0, 100_000]] } } } })
    await vi.waitFor(() => expect(l.asked()).toBe(2))
    await vi.waitFor(() => expect(shows).toStrictEqual(l.state()))
  })

  it('says nothing when a step only made new objects that say the same', () => {
    let s = l.state()
    let told = 0
    const main = teller(() => s, () => told++)
    s = sent(s)
    main.tell()
    expect([told, main.whole().n]).toEqual([0, 1])
  })
})

// What made it slow once was all of it going to every page at every act: fourteen megabytes at three years. Counted, not
// timed: a test computer is as fast as it is that day.
describe('some years of it', () => {
  let s: MayorlyState
  let now: number
  let ids = 0
  const act = (from: MayorlyState, a: Action) => reduce(from, a, { now, newId: () => longId('f', ++ids), random: () => 0.5, device: 'here' }).state
  beforeEach(() => {
    ({ s, now } = years())
    s = act(act(s, { type: 'desk/claim', name: 'here' }), { type: 'desk/select', mode: 'pomodoro', entryId: s.entries.at(-1)!.id })
    s = act(s, replanAction(s, now)!)
  })

  it('sends a few kilobytes at an act, and nothing where nothing changed', () => {
    const open = s.entries.filter((e) => e.doneAt === null)
    const sizes: Record<string, number> = {}
    const step = (name: string, ...list: Action[]) => {
      const was = s
      now += 3 * MIN
      for (const a of list) s = act(s, a)
      sizes[name] = bytes(changeOf(was, s))
    }
    expect(bytes(s)).toBeGreaterThan(10_000_000)
    const claim: Action = { type: 'desk/claim', name: 'here' }
    step('switch', claim, { type: 'desk/select', entryId: open[40].id })
    step('switch and plan', claim, { type: 'desk/select', entryId: open[90].id }, replanAction(s, now + 3 * MIN)!)
    step('pause', claim, { type: 'desk/pause' })
    step('resume', claim, { type: 'desk/resume' })
    step('note', claim, { type: 'entry/note', id: open[3].id, text: 'the big one by the window' })
    step('slider', { type: 'settings/update', patch: { hudScale: 1.15 } })
    step('clear', claim, { type: 'entry/complete', id: open[100].id })
    step('delete', claim, { type: 'entry/delete', id: open[120].id })
    step('to the top', claim, { type: 'entry/move', id: open[200].id, toIndex: 0 })
    // Moved to the top of the flow, every task of the flow has another place in it.
    for (const [name, size] of Object.entries(sizes)) expect(size, name).toBeLessThan(name === 'to the top' ? 100_000 : 20_000)
    expect(sizes.slider).toBeLessThan(200)
    expect(sizes.pause).toBeLessThan(2000)
    // Another device's copy of it, all of it new objects that say the same.
    expect(changeOf(s, sent(s))).toBeNull()
  })

  it('looks into nothing that both share: not one interval that is over', () => {
    let looks = 0
    const middle = s.segments.length >> 1
    const seen = new Proxy(s.segments[middle], { get(of, key) { looks++; return Reflect.get(of, key) }, ownKeys(of) { looks++; return Reflect.ownKeys(of) } })
    s = { ...s, segments: s.segments.map((x, i) => (i === middle ? seen : x)) }
    const was = s
    s = act(act(s, { type: 'desk/pause' }), { type: 'desk/resume' })
    looks = 0
    changeOf(was, s)
    expect(looks).toBe(0)
  })

  it('leaves what the page knows of its log known, so no row goes through years of it again', () => {
    let page = sent(s)
    const rows = (at: number) => page.entries.slice(-300).map((e) => [entrySpentMs(page, e.id, at), entryTomatoes(page, e.id, at)])
    rows(now)
    for (const a of [{ type: 'desk/pause' }, { type: 'desk/resume' }, { type: 'desk/select', entryId: s.entries.at(-9)!.id }, { type: 'desk/skip' }] as Action[]) {
      now += 7 * MIN
      const was = s
      s = act(s, a)
      // Anybody who looks at one in the middle of the page's log looks at all of it.
      let looks = 0
      const middle = page.segments.length >> 1
      const real = page.segments[middle]
      page.segments[middle] = new Proxy(real, { get(of, key) { looks++; return Reflect.get(of, key) } })
      page = follow(page, sent(changeOf(was, s)!))
      const said = rows(now)
      expect(looks).toBe(0)
      page.segments[middle] = real
      expect(said).toEqual(sent(s).entries.slice(-300).map((e) => [entrySpentMs(s, e.id, now), entryTomatoes(s, e.id, now)]))
    }
  })
})
