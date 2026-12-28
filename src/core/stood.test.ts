import { describe, expect, it } from 'vitest'
import { emptyState } from './seed'
import { reduce, type Action } from './reducer'
import { openFlow } from './planner'
import { baseOf } from './merge'
import type { Entry, MayorlyState } from './model'
import { againId } from './repeats'

const MIN = 60_000
const DAY = 86_400_000
const T0 = Date.UTC(2026, 11, 28, 15, 30)

interface World { s: MayorlyState; now: number; do(...list: Action[]): World; id(t: string): string; e(t: string): Entry; flow(): string; old(s?: MayorlyState): MayorlyState }
function world(...titles: string[]): World {
  let n = 0
  const base = emptyState()
  const w: World = {
    s: { ...base, settings: { ...base.settings, calendar: { ...base.settings.calendar, tz: 'America/New_York' } } } as MayorlyState,
    now: T0,
    do: (...list: Action[]) => {
      for (const a of list) { w.now += 1000; w.s = reduce(w.s, a, { now: w.now, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state }
      return w
    },
    id: (t: string) => [...w.s.entries, ...w.s.trash].find((e) => e.title === t)!.id,
    e: (t: string) => w.s.entries.find((e) => e.title === t)!,
    flow: () => openFlow(w.s).map((e) => e.title).join(' '),
    /** An app from before this: what it writes knows nothing of `was`. */
    old: (s = w.s) => ({ ...s, entries: s.entries.map(({ was: _, ...e }) => e), trash: s.trash.map(({ was: _, ...e }) => e) }) as MayorlyState,
  }
  for (const title of titles) w.do({ type: 'entry/add', title, ledgerId: null, estimateMin: null })
  return w
}
const clear = (w: ReturnType<typeof world>, ...ts: string[]) => w.do(...ts.map((t): Action => ({ type: 'entry/complete', id: w.id(t) })))
const reopen = (w: ReturnType<typeof world>, ...ts: string[]) => w.do(...ts.map((t): Action => ({ type: 'entry/reopen', id: w.id(t) })))
const bin = (w: ReturnType<typeof world>, ...ts: string[]) => w.do(...ts.map((t): Action => ({ type: 'entry/delete', id: w.id(t) })))
const back = (w: ReturnType<typeof world>, ...ts: string[]) => w.do(...ts.map((t): Action => ({ type: 'entry/restore', id: w.id(t) })))

describe('a task that is brought back', () => {
  it('stands where it stood, opened again or out of the trash', () => {
    const w = world('a', 'b', 'c', 'd')
    expect(reopen(clear(w, 'b'), 'b').flow()).toBe('a b c d')
    expect(back(bin(w, 'a'), 'a').flow()).toBe('a b c d')
    expect(reopen(clear(w, 'd'), 'd').flow()).toBe('a b c d')
    expect(w.s.entries.some((e) => 'was' in e)).toBe(false)
  })
  it('in whatever order several come back', () => {
    const all = (xs: string[]): string[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => all([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])))
    for (const gone of [['a', 'b', 'c'], ['b', 'c', 'd'], ['c', 'a', 'd'], ['d', 'b', 'a']]) {
      for (const again of all(gone)) {
        expect([again.join(), reopen(clear(world('a', 'b', 'c', 'd', 'e'), ...gone), ...again).flow()]).toEqual([again.join(), 'a b c d e'])
        expect([again.join(), back(bin(world('a', 'b', 'c', 'd', 'e'), ...gone), ...again).flow()]).toEqual([again.join(), 'a b c d e'])
      }
    }
  })
  it('goes by who is still there, when the others have been moved, cleared or thrown away since', () => {
    const w = world('a', 'b', 'c', 'd', 'e')
    clear(w, 'b')
    w.do({ type: 'entry/move', id: w.id('e'), toIndex: 0 })
    expect(reopen(w, 'b').flow()).toBe('e a b c d')
    // Between two that have parted it is above the one it was above.
    clear(w, 'b')
    w.do({ type: 'entry/move', id: w.id('c'), toIndex: 0 })
    expect(reopen(w, 'b').flow()).toBe('b c e a d')
    // Whoever it stood above went after it: then it is above whom that one stood above.
    const x = world('a', 'b', 'c', 'd')
    clear(x, 'b', 'c')
    x.do({ type: 'entry/move', id: x.id('a'), toIndex: 1 })
    expect(reopen(x, 'b').flow()).toBe('b d a')
  })
  it('is above what was written down since it left, the last of the flow as it was', () => {
    const w = clear(world('a', 'b'), 'b')
    w.do({ type: 'entry/add', title: 'c', ledgerId: null, estimateMin: null })
    expect(reopen(w, 'b').flow()).toBe('a b c')
  })
  it('is the last of the flow where nobody it knew is left, or a month later', () => {
    const w = world('a', 'b', 'c')
    clear(w, 'a')
    bin(w, 'b', 'c').do({ type: 'trash/empty' }, { type: 'entry/add', title: 'd', ledgerId: null, estimateMin: null })
    expect(reopen(w, 'a').flow()).toBe('d a')
    const x = clear(world('a', 'b', 'c'), 'a')
    x.now += 31 * DAY
    clear(x, 'b')
    expect([x.e('a').was, !!x.e('b').was]).toEqual([undefined, true])
    expect(reopen(x, 'a').flow()).toBe('c a')
  })
  it('that waits for something, or comes back by itself, finds its place too', () => {
    const w = world('a', 'b', 'c')
    w.do({ type: 'entry/update', id: w.id('b'), patch: { wait: { kind: 'someday', at: T0 } } })
    reopen(clear(w, 'b'), 'b').do({ type: 'entry/update', id: w.id('b'), patch: { wait: null } })
    expect(w.flow()).toBe('a b c')
    w.do({ type: 'entry/update', id: w.id('b'), patch: { repeat: { every: 'day', n: 1 } } })
    const id = w.id('b')
    clear(w, 'b')
    const next = w.s.entries.find((e) => e.id.startsWith(againId(id, '')))!
    expect([w.flow(), next.was]).toEqual(['a b c', undefined])
    w.do({ type: 'entry/reopen', id })
    expect([w.flow(), w.s.entries.length]).toEqual(['a b c', 3])
  })
  it('off the couch list again, or no chore after all', () => {
    const w = world('a', 'b', 'c')
    const id = w.id('b')
    w.do({ type: 'entry/toLeisure', id, log: 'moved by hand' } as Action, { type: 'entry/restore', id })
    expect(w.flow()).toBe('a b c')
    w.do({ type: 'entry/toChore', id }, { type: 'entry/restore', id })
    expect(w.flow()).toBe('a b c')
  })
  it('deleted from among the cleared ones is among them again, and still knows its place', () => {
    const w = bin(clear(world('a', 'b', 'c'), 'b'), 'b')
    back(w, 'b')
    expect([w.flow(), w.e('b').doneAt !== null]).toEqual(['a c', true])
    expect(reopen(w, 'b').flow()).toBe('a b c')
  })
})

describe('its slots and its pins', () => {
  const slots = (w: ReturnType<typeof world>) => w.s.supersets[0].slots.map((x) => (x.target.kind === 'entry' ? w.s.entries.find((e) => e.id === (x.target as { entryId: string }).entryId)?.title : 'ledger')).join(' ')
  const round = (...titles: string[]) => {
    const w = world(...titles)
    return w.do({ type: 'superset/save', superset: { id: 'ss', name: 'Evening', slots: titles.map((t, i) => ({ id: `s${i}`, target: { kind: 'entry', entryId: w.id(t) }, minutes: 10 + i })), rounds: 2, restMin: 5, roundRestMin: 10, order: 'fixed', onClear: 'next-slot' } })
  }
  it('are given back out of the trash', () => {
    const w = bin(round('a', 'b', 'c'), 'b')
    expect(slots(w)).toBe('a c')
    expect([slots(back(w, 'b')), w.s.supersets[0].slots[1].minutes]).toEqual(['a b c', 11])
    bin(w, 'a', 'b', 'c')
    expect(slots(back(w, 'c', 'a', 'b')).split(' ').sort().join(' ')).toBe('a b c')
  })
  it('also of one that had been cleared, and only where the superset is there and has room', () => {
    const w = bin(clear(round('a', 'b'), 'b'), 'b')
    expect(slots(back(w, 'b'))).toBe('a b')
    bin(w, 'b').do({ type: 'superset/delete', id: 'ss' })
    expect(back(w, 'b').s.supersets).toEqual([])
    const full = bin(round('a', 'b'), 'b')
    const ss = full.s.supersets[0]
    full.do({ type: 'superset/save', superset: { ...ss, slots: Array.from({ length: 12 }, (_, i) => ({ ...ss.slots[0], id: `x${i}` })) } })
    expect(back(full, 'b').s.supersets[0].slots).toHaveLength(12)
  })
  const pin = (w: ReturnType<typeof world>, t: string, from: number, to: number, origin: 'user' | 'clerk') => w.do({ type: 'calendar/event-add', title: '', start: T0 + from * MIN, end: T0 + to * MIN, entryId: w.id(t), origin })
  const pins = (w: ReturnType<typeof world>, t: string) => w.s.calendar.events.filter((e) => e.entryId === w.id(t)).map((e) => [e.origin, (e.start - T0) / MIN])
  it('are its own again on the calendar, the clerk’s placed anew', () => {
    for (const [go, come] of [[clear, reopen], [bin, back]] as const) {
      const w = world('a', 'b')
      pin(w, 'a', 60, 90, 'clerk')
      pin(w, 'a', 120, 150, 'user')
      const was = pins(w, 'a')
      go(w, 'a')
      expect([pins(w, 'a'), w.s.calendar.events.length]).toEqual([[], 1])
      come(w, 'a')
      expect(pins(w, 'a').sort()).toEqual(was.sort())
    }
  })
  it('but not where the time is over, or something else is there by now, or the event is gone', () => {
    const w = world('a', 'b')
    pin(w, 'a', 60, 90, 'clerk')
    pin(w, 'a', 120, 150, 'clerk')
    pin(w, 'a', 200, 230, 'clerk')
    pin(w, 'a', 300, 330, 'user')
    clear(w, 'a')
    w.do({ type: 'calendar/event-delete', id: w.s.calendar.events[0].id }, { type: 'calendar/event-add', title: 'Dentist', start: T0 + 140 * MIN, end: T0 + 170 * MIN })
    w.now = T0 + 95 * MIN
    expect(pins(reopen(w, 'a'), 'a')).toEqual([['clerk', 200]])
  })
  it('and an undo that puts them back itself does not make them twice', () => {
    const w = world('a')
    pin(w, 'a', 60, 90, 'clerk')
    reopen(clear(w, 'a'), 'a')
    pin(w, 'a', 60, 90, 'clerk')
    expect(pins(w, 'a')).toEqual([['clerk', 60]])
  })
})

describe('where it stood, on several devices', () => {
  const merge = (here: MayorlyState, there: MayorlyState, base: MayorlyState | null, now: number, how: 'sync/merge' | 'sync/replace' = 'sync/merge') =>
    reduce(here, { type: how, state: there, syncedAt: base ? T0 + 5000 : null, base: base ? baseOf(base) : null } as Action, { now, newId: () => 'new', random: () => 0.5, device: 'pc' }).state
  const flow = (s: MayorlyState) => openFlow(s).map((e) => e.title).join(' ')
  it('goes along with the clearing or the deletion', () => {
    const w = world('a', 'b', 'c', 'd')
    const base = w.s
    clear(w, 'b')
    bin(w, 'c')
    for (const how of ['sync/merge', 'sync/replace'] as const) {
      const there = world()
      there.now = w.now
      there.s = merge(base, w.s, base, w.now, how)
      expect(flow(there.s)).toBe('a d')
      expect([how, back(reopen(there, 'b'), 'c').flow()]).toEqual([how, 'a b c d'])
    }
  })
  it('is of the later clearing, where both cleared it', () => {
    const w = world('a', 'b', 'c')
    const base = w.s
    const x = world()
    x.s = base
    x.now = w.now + 60_000
    x.do({ type: 'entry/move', id: w.id('b'), toIndex: 2 })
    clear(x, 'b')
    clear(w, 'b')
    for (const [here, there] of [[w.s, x.s], [x.s, w.s]]) {
      const b = merge(here, there, base, x.now).entries.find((e) => e.title === 'b')!
      expect([b.doneAt === b.was?.at, b.was?.under]).toEqual([true, null])
    }
  })
  it('means nothing once an app from before has cleared it again, or opened it', () => {
    const w = clear(world('a', 'b', 'c'), 'b')
    w.s = { ...w.s, entries: w.s.entries.map((e) => (e.title === 'b' ? { ...e, doneAt: w.now + 5 } : e)) }
    expect(reopen(w, 'b').flow()).toBe('a c b')
  })
  it('comes back where such an app has left it out', () => {
    const w = world('a', 'b', 'c', 'd')
    const base = w.s
    clear(w, 'b')
    bin(w, 'c')
    const synced = w.s
    // It took this copy in, renamed one, and sent it on without what it does not know.
    const sent = w.old({ ...synced, entries: synced.entries.map((e) => (e.title === 'a' ? { ...e, title: 'aa' } : e)) })
    for (const [how, from] of [['sync/merge', synced], ['sync/replace', synced], ['sync/merge', base]] as const) {
      const there = world()
      there.now = w.now
      there.s = merge(synced, sent, from, w.now, how)
      expect([how, back(reopen(there, 'b'), 'c').flow()]).toEqual([how, 'aa b c d'])
    }
    // Opened again there, it has no place to go back to.
    const opened = w.old({ ...synced, entries: synced.entries.map((e) => (e.title === 'b' ? { ...e, doneAt: null } : e)) })
    expect(merge(synced, opened, synced, w.now, 'sync/replace').entries.some((e) => 'was' in e)).toBe(false)
  })
  it('is nobody’s change to the task: forgotten here, it does not bring one back that was deleted there', () => {
    const w = clear(world('a', 'b', 'c'), 'b')
    const base = w.s
    const forgot = w.old()
    bin(w, 'b')
    const s = merge(forgot, w.s, base, w.now)
    expect([s.entries.map((e) => e.title), s.trash.map((t) => t.title)]).toEqual([['a', 'c'], ['b']])
  })
  it('one deleted for good and put back into the trash is there on the other device too', () => {
    const w = bin(world('a', 'b'), 'b')
    const base = w.s
    const t = w.s.trash[0]
    w.do({ type: 'trash/drop', id: t.id })
    const dropped = w.s
    w.do({ type: 'trash/drop', id: t.id, back: t })
    // The other one had not heard, or had: either way it is in the trash of both.
    for (const [there, from] of [[base, base], [dropped, dropped]] as const) {
      expect(merge(there, w.s, from, w.now).trash).toEqual([t])
      expect(merge(w.s, there, from, w.now).trash).toEqual([t])
    }
    // Restored there meanwhile, it stays on the list.
    const x = world()
    x.s = base
    x.now = w.now
    back(x, 'b')
    expect([merge(w.s, x.s, base, x.now).trash, flow(merge(w.s, x.s, base, x.now))]).toEqual([[], 'a b'])
  })
  it('a pin that came back stays through a merge', () => {
    const w = world('a', 'b')
    w.do({ type: 'calendar/event-add', title: '', start: T0 + 60 * MIN, end: T0 + 90 * MIN, entryId: w.id('a'), origin: 'clerk' })
    clear(w, 'a')
    const base = w.s
    reopen(w, 'a')
    for (const from of [base, null]) expect(merge(w.s, base, from, w.now).calendar.events.map((e) => e.entryId)).toEqual([w.id('a')])
  })
})
