import { describe, expect, it } from 'vitest'
import {
  askedChore, balance, baseOf, CHORE_DAY_MS, CHORE_DONE_MS, CHORE_FORGET_MS, CHORES_CAP, choreShows, choresOf, clearing, choreTitle, cleanChores, DEFAULT_SETTINGS, mergeStates, migrate, reduce, sampleState,
  type Action, type HudEvent, type MayorlyState, type Settings,
} from './index'

// Chores (MAYOR-75) through the real reducer: which one a rest asks for, what the answers do, and two devices' lists as one.

const MIN = 60_000
const H = 60 * MIN
const T0 = new Date('2026-12-22T09:00:00').getTime()

function world(titles: string[], chores: Partial<Settings['chores']> = {}, o: { random?: () => number; from?: MayorlyState; now?: number; prefix?: string } = {}) {
  let n = 0
  const newId = () => `${o.prefix ?? ''}id${++n}`
  let now = o.now ?? T0
  let state = o.from ?? sampleState(now, newId)
  const events: HudEvent[] = []
  const w = {
    get s() { return state },
    get now() { return now },
    events,
    do(action: Action) {
      const r = reduce(state, action, { now, newId, random: o.random ?? (() => 0.5), device: 'here' })
      state = r.state
      events.push(...r.events)
      return r
    },
    pass(ms: number) { now += ms },
    wait(ms: number) {
      const end = now + ms
      while (now < end) {
        now = Math.min(end, now + 1000)
        w.do({ type: 'desk/tick' })
      }
    },
    /** To the start of the next rest, through whatever is on the desk. */
    rest() {
      if (state.desk.block?.kind === 'rest') w.do({ type: 'desk/skip' })
      w.do({ type: 'desk/skip' })
      expect(state.desk.block?.kind).toBe('rest')
      return w.asks
    },
    get asks() { return askedChore(state)?.chore?.title ?? null },
    id: (title: string) => state.chores.find((c) => c.title === title)!.id,
  }
  w.do({ type: 'settings/update', patch: { chores: { ...DEFAULT_SETTINGS.chores, ...chores } } })
  for (const t of titles) w.do({ type: 'chore/add', title: t })
  w.do({ type: 'entry/add', title: 'Lease', ledgerId: state.ledgers[0].id, estimateMin: null })
  w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: state.entries.at(-1)!.id })
  return w
}

describe('the list', () => {
  it('keeps one line per chore, none twice', () => {
    const w = world(['  Water the\n plants ', 'Dishes', 'dishes', '   '])
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Water the plants', 'Dishes'])
    w.do({ type: 'chore/update', id: w.id('Dishes'), title: 'Dishes and pans' })
    w.do({ type: 'chore/update', id: w.id('Dishes and pans'), title: ' ' })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Water the plants', 'Dishes and pans'])
    w.do({ type: 'chore/remove', id: w.id('Water the plants') })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes and pans'])
    // One taken off can be written again, which is the same one, and is forgotten after a month.
    w.do({ type: 'chore/add', title: 'water the Plants' })
    expect(w.s.chores.map((c) => c.title)).toEqual(['Dishes and pans', 'water the Plants'])
    w.do({ type: 'chore/remove', id: w.id('water the Plants') })
    w.pass(CHORE_FORGET_MS)
    w.do({ type: 'chore/add', title: 'Trash' })
    expect(w.s.chores.map((c) => c.title)).toEqual(['Dishes and pans', 'Trash'])
  })

  it('has no two chores of one name, and a new one beside one that was renamed', () => {
    const w = world(['Dishes', 'Trash'])
    w.do({ type: 'chore/update', id: w.id('Trash'), title: 'dishes' })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes', 'Trash'])
    // Its own name in other capitals is no other chore's.
    w.do({ type: 'chore/update', id: w.id('Dishes'), title: 'DISHES' })
    w.do({ type: 'chore/update', id: w.id('Trash'), title: 'Bins' })
    w.do({ type: 'chore/add', title: 'Trash' })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['DISHES', 'Bins', 'Trash'])
    expect(new Set(w.s.chores.map((c) => c.id)).size).toBe(3)
  })

  it('is one list when two devices write the same chore before they meet', () => {
    const base = world(['Dishes']).s
    const mac = world([], {}, { from: base, prefix: 'mac-' })
    const phone = world([], {}, { from: base, prefix: 'phone-' })
    mac.do({ type: 'chore/add', title: 'Vacuum' })
    phone.do({ type: 'chore/add', title: 'vacuum' })
    phone.do({ type: 'chore/add', title: 'Mop' })
    for (const [mine, theirs] of [[mac, phone], [phone, mac]]) for (const had of [null, baseOf(base)]) {
      const both = mergeStates(mine.s, theirs.s, null, undefined, had).chores.map((c) => c.title.toLowerCase())
      expect(both.sort()).toEqual(['dishes', 'mop', 'vacuum'])
    }
  })

  it('cuts a title at whole characters and holds a hundred', () => {
    const long = choreTitle('🧹'.repeat(200))
    expect([...long]).toHaveLength(120)
    // Half of an emoji cannot be written as a web address.
    expect(() => encodeURIComponent(long)).not.toThrow()
    const w = world(Array.from({ length: 130 }, (_, i) => `Chore ${i}`))
    expect(choresOf(w.s)).toHaveLength(100)
  })
})

describe('one taken off by mistake', () => {
  it('comes back where it was, with when it was last done', () => {
    const w = world(['Dishes', 'Mop', 'Dust'])
    w.do({ type: 'chore/done', id: w.id('Mop') })
    const done = w.s.chores[1].doneAt
    w.do({ type: 'chore/remove', id: w.id('Mop') })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes', 'Dust'])
    w.do({ type: 'chore/restore', id: w.id('Mop') })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes', 'Mop', 'Dust'])
    expect(w.s.chores[1]).toMatchObject({ doneAt: done, removedAt: null, seq: 4 })
  })

  it('not beside one written again meanwhile, nor onto a full list, nor what was never taken off', () => {
    const w = world(['Dishes'])
    const old = w.id('Dishes')
    w.do({ type: 'chore/restore', id: old })
    expect(w.s.chores[0].seq).toBe(1)
    w.do({ type: 'chore/remove', id: old })
    w.do({ type: 'chore/add', title: 'dishes' })
    w.do({ type: 'chore/restore', id: old })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['dishes'])
    for (let i = 0; i < CHORES_CAP; i++) w.do({ type: 'chore/add', title: `Chore ${i}` })
    w.do({ type: 'chore/remove', id: w.id('dishes') })
    w.do({ type: 'chore/add', title: 'One more' })
    w.do({ type: 'chore/restore', id: w.id('dishes') })
    expect(choresOf(w.s)).toHaveLength(CHORES_CAP)
    expect(choresOf(w.s).some((c) => c.title === 'dishes')).toBe(false)
  })
})

describe('what "done" means', () => {
  const pick = (w: ReturnType<typeof world>) => {
    const c = clearing(w.s, w.now)
    return c && [c.what, c.title]
  }

  it('is the chore while a rest asks for one, then nothing for a moment, then the task again', () => {
    let n = 0
    const base = sampleState(T0, () => `s${++n}`)
    const from = { ...base, tokens: [...base.tokens, { id: 'coins', at: T0, amount: 9, reason: 'tomato', sittingId: null } as never] }
    const w = world(['Dishes', 'Mop'], {}, { from })
    const task = w.s.entries.find((e) => e.id === w.s.desk.block?.entryId)
    expect(pick(w)).toEqual(task ? ['entry', task.title] : null)
    w.do({ type: 'leisure/add', title: 'Arcane' })
    w.do({ type: 'desk/select', leisureId: w.s.leisure[0].id })
    expect(pick(w)).toEqual(['couch', 'Arcane'])
    w.rest()
    expect(pick(w)).toEqual(['chore', 'Dishes'])
    w.do(clearing(w.s, w.now)!.action)
    // The clear key held down, or pressed twice, never goes on to the couch item behind the rest.
    expect(choreShows(w.s, w.now)).toBe(true)
    expect(pick(w)).toBeNull()
    w.pass(CHORE_DONE_MS)
    expect(choreShows(w.s, w.now)).toBe(false)
    expect(pick(w)).toEqual(['couch', 'Arcane'])
  })

  it('is taken back by its own undo, and is nothing while a chore is yours to pick', () => {
    const w = world(['Dishes', 'Mop'], { pick: 'choose' })
    w.rest()
    expect(pick(w)).toBeNull()
    w.do({ type: 'chore/another', id: w.id('Mop') })
    const c = clearing(w.s, w.now)!
    expect([c.what, c.title]).toEqual(['chore', 'Mop'])
    w.do(c.action)
    w.do(c.undo!)
    expect(askedChore(w.s)).toMatchObject({ done: false, chore: { title: 'Mop' } })
    // Put off, the rest is only a rest again.
    w.do({ type: 'chore/later' })
    expect(choreShows(w.s, w.now)).toBe(false)
  })
})

describe('what a rest asks for', () => {
  it('asks in turn, and only in a rest', () => {
    const w = world(['Dishes', 'Trash', 'Laundry'])
    expect(w.asks).toBeNull()
    expect([w.rest(), w.rest(), w.rest(), w.rest()]).toEqual(['Dishes', 'Trash', 'Laundry', 'Dishes'])
    w.do({ type: 'desk/skipRest' })
    expect(w.s.desk.block?.kind).toBe('focus')
    expect(w.asks).toBeNull()
  })

  it('asks at the end of a block by itself, and for the same one while the rest waits, runs or is held', () => {
    const w = world(['Dishes', 'Trash'])
    w.do({ type: 'settings/update', patch: { autoStartRest: false } })
    w.wait(25 * MIN)
    expect(w.s.desk).toMatchObject({ status: 'ready', block: { kind: 'rest' } })
    expect(w.asks).toBe('Dishes')
    w.do({ type: 'desk/resume' })
    w.wait(MIN)
    w.do({ type: 'desk/pause' })
    w.do({ type: 'desk/resume' })
    expect(w.asks).toBe('Dishes')
  })

  it('asks nothing with nothing on the list, or turned off, in the middle of a rest too', () => {
    expect(world([]).rest()).toBeNull()
    expect(world(['Dishes'], { on: false }).rest()).toBeNull()
    const w = world(['Dishes'])
    expect(w.rest()).toBe('Dishes')
    w.do({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, on: false } } })
    expect([w.asks, choreShows(w.s, w.now), clearing(w.s, w.now)?.what]).not.toContain('chore')
    expect(w.asks).toBeNull()
    w.do({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, on: true } } })
    expect(w.asks).toBe('Dishes')
  })

  it('leaves one done for another day, or, by turns, brings it back when its turn comes', () => {
    const w = world(['Dishes', 'Trash'])
    w.rest()
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    expect(askedChore(w.s)).toMatchObject({ chore: { title: 'Dishes' }, done: true, others: [{ title: 'Trash' }] })
    expect([w.rest(), w.rest()]).toEqual(['Trash', 'Trash'])
    w.do({ type: 'chore/done', id: w.id('Trash') })
    expect(w.rest()).toBeNull()
    w.pass(CHORE_DAY_MS)
    expect(w.rest()).toBe('Dishes')

    const turns = world(['Dishes', 'Trash'], { again: 'turn' })
    turns.rest()
    turns.do({ type: 'chore/done', id: turns.id('Dishes') })
    turns.pass(MIN)
    expect([turns.rest(), turns.rest()]).toEqual(['Trash', 'Dishes'])
    expect(askedChore(turns.s)?.done).toBe(false)
  })

  it('shuffles by the rest itself, so whoever works it out names the same one, and never the last one twice', () => {
    const titles = ['Dishes', 'Trash', 'Laundry', 'Plants', 'Desk']
    const a = world(titles, { pick: 'random' }, { random: () => 0.1 })
    const b = world(titles, { pick: 'random' }, { random: () => 0.9 })
    const asked: (string | null)[] = []
    for (let i = 0; i < 40; i++) {
      a.pass(7 * MIN)
      b.pass(7 * MIN)
      const t = a.rest()
      expect(b.rest()).toBe(t)
      expect(t).not.toBe(asked.at(-1))
      asked.push(t)
    }
    expect(new Set(asked).size).toBe(5)
  })

  it('lets you choose, and names nothing before you do', () => {
    const w = world(['Dishes', 'Trash'], { pick: 'choose' })
    w.rest()
    expect(askedChore(w.s)).toMatchObject({ chore: null, done: false, others: [{ title: 'Dishes' }, { title: 'Trash' }] })
    w.do({ type: 'chore/another', id: w.id('Trash') })
    expect(w.asks).toBe('Trash')
    // Another is the list again.
    w.do({ type: 'chore/another' })
    expect(askedChore(w.s)?.chore).toBeNull()
  })
})

describe('answering', () => {
  it('another goes round every one of them, in turn or shuffled, and stays put when it is the only one', () => {
    for (const pick of ['order', 'random'] as const) {
      const w = world(['Dishes', 'Trash', 'Laundry', 'Plants'], { pick })
      const seen = [w.rest()]
      for (let i = 0; i < 3; i++) {
        w.pass(1000)
        w.do({ type: 'chore/another' })
        seen.push(w.asks)
      }
      expect(new Set(seen).size, pick).toBe(4)
      w.pass(1000)
      w.do({ type: 'chore/another' })
      expect(w.asks, pick).toBe(seen[0])
    }
    const one = world(['Dishes'])
    one.rest()
    expect(askedChore(one.s)?.others).toEqual([])
    one.do({ type: 'chore/another' })
    expect(one.asks).toBe('Dishes')
  })

  it('not now is for this rest only', () => {
    const w = world(['Dishes', 'Trash'])
    w.rest()
    w.do({ type: 'chore/later' })
    expect(w.asks).toBeNull()
    expect([w.rest(), w.rest()]).toEqual(['Trash', 'Dishes'])
  })

  it('done says so once and can be taken back, even on a clock behind the one that began the rest', () => {
    const w = world(['Dishes'])
    w.rest()
    w.events.length = 0
    w.pass(-5 * MIN)
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    expect(askedChore(w.s)?.done).toBe(true)
    expect(w.events).toEqual([{ type: 'chore', at: w.now, id: w.id('Dishes'), title: 'Dishes' }])
    w.do({ type: 'chore/done', id: w.id('Dishes'), done: false })
    expect(askedChore(w.s)?.done).toBe(false)
    expect(w.events).toHaveLength(1)
  })

  it('goes away with a chore taken off the list, and follows one renamed', () => {
    const w = world(['Dishes', 'Trash'])
    w.rest()
    w.do({ type: 'chore/update', id: w.id('Dishes'), title: 'All the dishes' })
    expect(w.asks).toBe('All the dishes')
    w.do({ type: 'chore/remove', id: w.id('All the dishes') })
    expect(askedChore(w.s)).toBeNull()
  })

  it('costs no coin, earns none and leaves the clock and its record alone', () => {
    const run = (answer: (w: ReturnType<typeof world>) => void) => {
      const w = world(['Dishes', 'Trash'])
      w.wait(25 * MIN + 1000)
      answer(w)
      w.wait(6 * MIN)
      return { coins: balance(w.s), tokens: w.s.tokens, segments: w.s.segments, sittings: w.s.sittings, block: { ...w.s.desk.block, chore: null }, bank: w.s.desk.bankMs, at: w.s.desk.runStartedAt }
    }
    const plain = run(() => {})
    expect(run((w) => w.do({ type: 'chore/done', id: w.id('Dishes') }))).toEqual(plain)
    expect(run((w) => w.do({ type: 'chore/another' }))).toEqual(plain)
    expect(run((w) => w.do({ type: 'chore/later' }))).toEqual(plain)
  })
})

describe('two devices', () => {
  const synced = () => {
    const w = world(['Dishes', 'Trash'])
    return { from: structuredClone(w.s), at: w.now }
  }
  const on = (from: MayorlyState, now: number, prefix: string) => world([], {}, { from: structuredClone(from), now, prefix })
  const titles = (s: MayorlyState) => choresOf(s).map((c) => c.title).sort()

  it('the later change to a chore wins, a removal among them, whichever way they meet', () => {
    const { from, at } = synced()
    const a = on(from, at + H, 'a')
    const b = on(from, at + H, 'b')
    a.do({ type: 'chore/add', title: 'Laundry' })
    a.do({ type: 'chore/remove', id: a.id('Trash') })
    b.do({ type: 'chore/add', title: 'Plants' })
    b.do({ type: 'chore/done', id: b.id('Dishes') })
    for (const m of [mergeStates(a.s, b.s, at, 'here'), mergeStates(b.s, a.s, at, 'here')]) {
      expect(titles(m)).toEqual(['Dishes', 'Laundry', 'Plants'])
      expect(m.chores.find((c) => c.title === 'Dishes')?.doneAt).toBe(at + H)
    }
  })

  it('keeps the last time a chore was asked for, wherever that was, so the next rest asks for another', () => {
    const { from, at } = synced()
    const a = on(from, at + H, 'a')
    const b = on(from, at + H, 'b')
    expect(a.rest()).toBe('Dishes')
    b.do({ type: 'chore/update', id: b.id('Dishes'), title: 'All dishes' })
    const m = mergeStates(b.s, a.s, at, 'here')
    expect(m.chores[0]).toMatchObject({ title: 'All dishes', askedAt: at + H })
  })
})

describe('a save', () => {
  it('from before chores has an empty list and the usual settings', () => {
    const { chores: _c, ...old } = sampleState(T0, () => Math.random().toString())
    const { chores: _s, ...settings } = old.settings
    const s = migrate({ ...old, settings })!
    expect(s.chores).toEqual([])
    expect(s.settings.chores).toEqual({ on: true, pick: 'order', again: 'day' })
  })

  it('takes a list as it finds it and drops what is no chore', () => {
    expect(cleanChores([null, 3, { id: 'a' }, { id: 'a', title: 'Dishes', askedAt: 'x', seq: 2 }, { id: 'a', title: 'Again' }, { title: 'No id' }])).toEqual([
      { id: 'a', title: 'Dishes', createdAt: 0, seq: 2, askedAt: null, doneAt: null, removedAt: null },
    ])
    expect(cleanChores('no')).toEqual([])
  })
})
