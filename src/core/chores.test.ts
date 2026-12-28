import { describe, expect, it } from 'vitest'
import './frozen.setup'
import {
  addDays, askedChore, balance, baseOf, CHORE_DONE_MS, choreFirst, choreNext, choresAhead, choresDone, choresNow, cleanRepeat, CHORE_FORGET_MS, CHORES_CAP, choreOwed, choresOf, choreToday, clearing, choreTitle, cleanChores, DEFAULT_SETTINGS, lateText, mergeStates, migrate, nextChore, reduce, repeatText, sampleState, shownChore,
  type Action, type ChoreRepeat, type Filing, type HudEvent, type MayorlyState, type Settings,
} from './index'

// Chores (MAYOR-75) through the real reducer: which one a rest asks for, what the answers do, and two devices' lists as one.

const MIN = 60_000
const H = 60 * MIN
const T0 = new Date('2026-12-22T09:00:00').getTime()

const DAILY: ChoreRepeat = { every: 'day', n: 1 }
const SUNDAYS: ChoreRepeat = { every: 'week', n: 1, days: [0] }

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

describe('the key for another chore', () => {
  const press = (w: ReturnType<typeof world>) => {
    const c = nextChore(w.s, w.now)
    if (c && typeof c !== 'string') w.do(c)
    return typeof c === 'string' ? c : w.asks
  }
  it('goes round the whole list, whichever way one is picked', () => {
    for (const pick of ['order', 'random', 'choose'] as const) {
      const w = world(['Dishes', 'Mop', 'Trash'], { pick })
      const first = w.rest()
      const seen = [press(w), press(w), press(w)]
      expect(new Set(seen), pick).toEqual(new Set(['Dishes', 'Mop', 'Trash']))
      if (first) expect(seen[2], pick).toBe(first)
    }
  })
  it('says why where there is none, and nothing for the moment one you did still shows', () => {
    const w = world(['Dishes'])
    expect(press(w)).toBe('No chore to change: a rest asks for one')
    w.rest()
    expect(press(w)).toBe('That is the only chore on the list')
    w.do(clearing(w.s, w.now)!.action)
    expect(nextChore(w.s, w.now)).toBeNull()
  })
})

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
    w.do({ type: 'chore/update', id: w.id('Mop'), repeat: DAILY })
    w.do({ type: 'chore/done', id: w.id('Mop') })
    const done = w.s.chores[1].doneAt
    w.do({ type: 'chore/remove', id: w.id('Mop') })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes', 'Dust'])
    w.do({ type: 'chore/restore', id: w.id('Mop') })
    expect(choresOf(w.s).map((c) => c.title)).toEqual(['Dishes', 'Mop', 'Dust'])
    expect(w.s.chores[1]).toMatchObject({ doneAt: done, removedAt: null, repeat: DAILY, seq: 5 })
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
    const w = world(['Dishes', 'Mop'], { keep: false }, { from })
    const task = w.s.entries.find((e) => e.id === w.s.desk.block?.entryId)
    expect(pick(w)).toEqual(task ? ['entry', task.title] : null)
    w.do({ type: 'leisure/add', title: 'Arcane' })
    w.do({ type: 'desk/select', leisureId: w.s.leisure[0].id })
    expect(pick(w)).toEqual(['couch', 'Arcane'])
    w.rest()
    expect(pick(w)).toEqual(['chore', 'Dishes'])
    w.do(clearing(w.s, w.now)!.action)
    // The clear key held down, or pressed twice, never goes on to the couch item behind the rest.
    expect(!!shownChore(w.s, w.now)).toBe(true)
    expect(pick(w)).toBeNull()
    w.pass(CHORE_DONE_MS)
    expect(!!shownChore(w.s, w.now)).toBe(false)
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
    expect(!!shownChore(w.s, w.now)).toBe(false)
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
    expect([w.asks, !!shownChore(w.s, w.now), clearing(w.s, w.now)?.what]).not.toContain('chore')
    expect(w.asks).toBeNull()
    w.do({ type: 'settings/update', patch: { chores: { ...w.s.settings.chores, on: true } } })
    expect(w.asks).toBe('Dishes')
  })

  it('never asks for one that is done again, but a routine from its next day on', () => {
    const w = world(['Dishes', 'Trash'], { keep: false })
    w.do({ type: 'chore/update', id: w.id('Dishes'), repeat: DAILY })
    w.rest()
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    expect(askedChore(w.s)).toMatchObject({ chore: { title: 'Dishes' }, done: true, others: [{ title: 'Trash' }] })
    expect([w.rest(), w.rest()]).toEqual(['Trash', 'Trash'])
    w.do({ type: 'chore/done', id: w.id('Trash') })
    // It still shows as done in the rest that asked for it, though it is off the list by now.
    expect(askedChore(w.s)).toMatchObject({ chore: { title: 'Trash' }, done: true })
    expect(w.rest()).toBeNull()
    w.pass(24 * H)
    expect([w.rest(), w.rest()]).toEqual(['Dishes', 'Dishes'])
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
    expect(w.asks).toBe('Trash')
    w.do({ type: 'chore/remove', id: w.id('Trash') })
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

describe('a rest goes on asking', () => {
  it('for the next one once one is done, which shows a moment longer, and stops when nothing is left', () => {
    const w = world(['Dishes', 'Mop', 'Bins'])
    expect(w.rest()).toBe('Dishes')
    w.wait(MIN)
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    expect(shownChore(w.s, w.now)).toMatchObject({ done: true, chore: { title: 'Dishes' }, next: { title: 'Mop' } })
    // The clear key held down never goes on to the next chore, nor to what is behind the rest.
    expect(clearing(w.s, w.now)).toBeNull()
    w.pass(CHORE_DONE_MS)
    expect(shownChore(w.s, w.now)).toMatchObject({ done: false, chore: { title: 'Mop' } })
    expect(clearing(w.s, w.now)).toMatchObject({ what: 'chore', title: 'Mop' })
    w.do({ type: 'chore/done', id: w.id('Mop') })
    w.do({ type: 'chore/done', id: w.id('Bins') })
    expect(shownChore(w.s, w.now)).toMatchObject({ done: true, chore: { title: 'Bins' } })
    w.pass(CHORE_DONE_MS + 10)
    expect(shownChore(w.s, w.now)).toBeNull()
  })

  it('and goes back to the one that was not done after all', () => {
    const w = world(['Dishes', 'Mop'])
    w.rest()
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    expect(w.asks).toBe('Mop')
    w.do({ type: 'chore/done', id: w.id('Dishes'), done: false })
    expect(shownChore(w.s, w.now)).toMatchObject({ done: false, chore: { title: 'Dishes' } })
  })

  it('for one that comes onto the list after it began with none: written here, by an agent, or due by now', () => {
    const w = world([])
    expect(w.rest()).toBeNull()
    w.do({ type: 'chore/add', title: 'Shine the shoes' })
    expect(w.asks).toBe('Shine the shoes')
    // An agent's word for the list comes from another device, and the rest's own asks at its next tick.
    const x = world([], { keep: false })
    x.rest()
    x.do({ type: 'desk/claim', name: 'Here' })
    const told = reduce(x.s, { type: 'chore/add', title: 'Mop' }, { now: x.now, newId: () => 'z', random: () => 0, device: 'mayorly-connector' }).state
    expect([told.chores.length, askedChore(told)]).toEqual([1, null])
    x.do({ type: 'sync/replace', state: told })
    x.wait(2000)
    expect(x.asks).toBe('Mop')
    const y = world([])
    y.do({ type: 'chore/add', title: 'Dishes', due: '2026-12-23' })
    y.pass(18.98 * H)
    expect(y.rest()).toBeNull()
    y.wait(2 * MIN)
    expect(y.asks).toBe('Dishes')
  })

  it('never after not now, nor for another once one is done where that is turned off', () => {
    const w = world(['Dishes', 'Mop'])
    w.rest()
    w.do({ type: 'chore/later' })
    w.do({ type: 'chore/add', title: 'Bins' })
    w.wait(2000)
    expect(w.asks).toBeNull()
    expect(w.rest()).not.toBeNull()
    const one = world(['Dishes', 'Mop'], { keep: false })
    one.rest()
    one.do({ type: 'chore/done', id: one.id('Dishes') })
    one.wait(10_000)
    expect(shownChore(one.s, one.now)).toBeNull()
    expect(one.rest()).toBe('Mop')
  })

  it('shuffled it never asks for the same one at once, and where you choose it shows what is left', () => {
    const w = world(['A', 'B', 'C', 'D'], { pick: 'random' })
    const seen = [w.rest()!]
    while (choresNow(w.s, w.now).length > 1) {
      w.do({ type: 'chore/done', id: w.id(seen.at(-1)!) })
      seen.push(w.asks!)
      w.pass(MIN)
    }
    expect([...seen].sort()).toEqual(['A', 'B', 'C', 'D'])
    const pick = world(['Dishes', 'Mop'], { pick: 'choose' })
    pick.rest()
    pick.do({ type: 'chore/another', id: pick.id('Mop') })
    pick.do({ type: 'chore/done', id: pick.id('Mop') })
    pick.pass(CHORE_DONE_MS)
    expect(shownChore(pick.s, pick.now)).toMatchObject({ chore: null, others: [{ title: 'Dishes' }] })
  })
})

describe('put off while a rest asks for it', () => {
  it('leaves the rest to another one, to your pick, or to nothing', () => {
    const w = world(['Dishes', 'Mop'])
    expect(w.rest()).toBe('Dishes')
    w.do({ type: 'chore/update', id: w.id('Dishes'), due: '2026-12-23' })
    expect(w.asks).toBe('Mop')
    // Another name or another day in the past moves nothing.
    w.do({ type: 'chore/update', id: w.id('Mop'), title: 'Mop the floor' })
    expect(w.asks).toBe('Mop the floor')
    w.do({ type: 'chore/update', id: w.id('Mop the floor'), due: '2026-12-23' })
    expect(askedChore(w.s)).toBeNull()
    const pick = world(['Dishes', 'Mop'], { pick: 'choose' })
    pick.rest()
    pick.do({ type: 'chore/another', id: pick.id('Mop') })
    pick.do({ type: 'chore/update', id: pick.id('Mop'), due: '2026-12-23' })
    expect(askedChore(pick.s)).toMatchObject({ chore: null, others: [{ title: 'Dishes' }] })
    // One that was done in this rest is still that one.
    const done = world(['Dishes', 'Mop'], { keep: false })
    done.do({ type: 'chore/update', id: done.id('Dishes'), repeat: DAILY })
    done.rest()
    done.do({ type: 'chore/done', id: done.id('Dishes') })
    done.do({ type: 'chore/update', id: done.id('Dishes'), due: '2026-12-25' })
    expect(askedChore(done.s)).toMatchObject({ chore: { title: 'Dishes' }, done: true })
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
    b.do({ type: 'chore/update', id: b.id('Dishes'), repeat: DAILY })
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

describe('one time, unless it repeats', () => {
  const list = (w: ReturnType<typeof world>) => ({ now: choresNow(w.s, w.now).map((c) => c.title), ahead: choresAhead(w.s, w.now).map((c) => `${c.title} ${c.due}`), done: choresDone(w.s, w.now).map((c) => c.title) })
  // T0 is a Tuesday, the 22nd.
  it('is off the list once it is done, there with Undo for the day, and may be written again', () => {
    const w = world(['Dishes', 'Fix the lamp'])
    w.do({ type: 'chore/done', id: w.id('Fix the lamp') })
    expect(list(w)).toEqual({ now: ['Dishes'], ahead: [], done: ['Fix the lamp'] })
    // Done is done: said again, nothing more comes of it.
    const seq = w.s.chores[1].seq
    expect(w.do({ type: 'chore/done', id: w.id('Fix the lamp') }).events).toEqual([])
    expect(w.s.chores[1].seq).toBe(seq)
    w.do({ type: 'chore/done', id: w.id('Fix the lamp'), done: false })
    expect(list(w)).toEqual({ now: ['Dishes', 'Fix the lamp'], ahead: [], done: [] })
    w.do({ type: 'chore/done', id: w.id('Fix the lamp') })
    w.do({ type: 'chore/add', title: 'fix the lamp' })
    expect(list(w)).toEqual({ now: ['Dishes', 'fix the lamp'], ahead: [], done: [] })
    w.do({ type: 'chore/done', id: w.id('fix the lamp') })
    w.pass(CHORE_FORGET_MS)
    w.do({ type: 'chore/add', title: 'Mop' })
    expect(w.s.chores.map((c) => c.title)).toEqual(['Dishes', 'Mop'])
  })

  it('an undo brings none back beside one of its name', () => {
    const w = world(['Dishes', 'Bins'])
    w.do({ type: 'chore/update', id: w.id('Bins'), title: 'Trash' })
    const old = w.id('Trash')
    w.do({ type: 'chore/done', id: old })
    w.do({ type: 'chore/update', id: w.id('Dishes'), title: 'Trash' })
    w.do({ type: 'chore/done', id: old, done: false })
    expect(choresOf(w.s)).toHaveLength(1)
  })

  it('a routine waits for its day, is on the list from then until it is done, and there once however late', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'Clean the bathroom', repeat: SUNDAYS })
    expect(list(w)).toEqual({ now: [], ahead: ['Clean the bathroom 2026-12-27'], done: [] })
    expect(w.rest()).toBeNull()
    // Four on Sunday morning, not midnight: Saturday's evening is Saturday's.
    w.pass(4 * 24 * H + 18 * H)
    expect(list(w).now).toEqual([])
    w.pass(H)
    expect(list(w).now).toEqual(['Clean the bathroom'])
    expect(w.rest()).toBe('Clean the bathroom')
    // Two Sundays went by: it is one bathroom.
    w.pass(9 * 24 * H)
    expect(list(w)).toEqual({ now: ['Clean the bathroom'], ahead: [], done: [] })
    w.do({ type: 'chore/done', id: w.id('Clean the bathroom') })
    expect(list(w)).toEqual({ now: [], ahead: ['Clean the bathroom 2027-01-10'], done: ['Clean the bathroom'] })
    w.do({ type: 'chore/done', id: w.id('Clean the bathroom'), done: false })
    expect(list(w)).toEqual({ now: ['Clean the bathroom'], ahead: [], done: [] })
  })

  it('done early counts for the day it was for, and said twice it was done once', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'Clean the bathroom', repeat: SUNDAYS })
    for (const _ of [1, 2]) w.do({ type: 'chore/done', id: w.id('Clean the bathroom') })
    expect(list(w).ahead).toEqual(['Clean the bathroom 2027-01-03'])
    w.do({ type: 'chore/done', id: w.id('Clean the bathroom'), done: false })
    expect(list(w).ahead).toEqual(['Clean the bathroom 2026-12-27'])
  })

  it('an undo gives back when it was last done', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'Dishes', repeat: DAILY })
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    w.pass(24 * H)
    w.do({ type: 'chore/done', id: w.id('Dishes') })
    w.do({ type: 'chore/done', id: w.id('Dishes'), done: false })
    expect(w.s.chores[0]).toMatchObject({ doneAt: T0, due: '2026-12-23' })
  })

  it('not today is tomorrow, for this once', () => {
    const w = world(['Fix the lamp'])
    w.do({ type: 'chore/add', title: 'Clean the bathroom', repeat: SUNDAYS })
    w.do({ type: 'chore/update', id: w.id('Fix the lamp'), due: '2026-12-23' })
    w.pass(5 * 24 * H)
    w.do({ type: 'chore/update', id: w.id('Clean the bathroom'), off: '2026-12-28' })
    expect(choresNow(w.s, w.now).map((c) => c.title)).toEqual(['Fix the lamp'])
    expect(choresAhead(w.s, w.now)[0]).toMatchObject({ due: '2026-12-27', off: '2026-12-28' })
    w.pass(24 * H)
    expect(lateText(choresNow(w.s, w.now)[1], '2026-12-28')).toBe('Overdue since yesterday')
    w.do({ type: 'chore/done', id: w.id('Clean the bathroom') })
    expect(list(w).ahead).toEqual(['Clean the bathroom 2027-01-03'])
  })

  it('a new repeat finds its own day, and the same one again keeps the day it has', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'Plants', repeat: { every: 'day', n: 3 } })
    w.do({ type: 'chore/done', id: w.id('Plants') })
    expect(list(w).ahead).toEqual(['Plants 2026-12-25'])
    w.do({ type: 'chore/update', id: w.id('Plants'), title: 'Water the plants', repeat: { every: 'day', n: 3 } })
    expect(list(w).ahead).toEqual(['Water the plants 2026-12-25'])
    w.do({ type: 'chore/update', id: w.id('Water the plants'), repeat: { every: 'day', n: 7 } })
    expect(list(w).ahead).toEqual(['Water the plants 2026-12-29'])
    w.do({ type: 'chore/update', id: w.id('Water the plants'), repeat: { every: 'week', n: 1, days: [2] } })
    // It was done today, a Tuesday.
    expect(list(w).ahead).toEqual(['Water the plants 2026-12-29'])
    w.do({ type: 'chore/update', id: w.id('Water the plants'), repeat: null })
    expect(w.s.chores[0]).toMatchObject({ repeat: null, due: null, doneAt: null })
    expect(list(w).now).toEqual(['Water the plants'])
  })
})

describe('a missed one', () => {
  const day = (w: ReturnType<typeof world>) => choreToday(w.s, w.now)
  const says = (w: ReturnType<typeof world>) => lateText(w.s.chores[0], day(w))
  const did = (w: ReturnType<typeof world>) => { w.do({ type: 'chore/done', id: w.s.chores[0].id }); w.pass(MIN) }

  it('stays, overdue, and once is enough', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'Wash the towels', repeat: SUNDAYS })
    w.pass(5 * 24 * H)
    expect([choresNow(w.s, w.now).length, says(w)]).toEqual([1, ''])
    w.pass(24 * H)
    expect(says(w)).toBe('Overdue since yesterday')
    w.pass(2 * 24 * H)
    expect(says(w)).toBe('Overdue since Sunday')
    w.pass(7 * 24 * H)
    expect(says(w)).toBe('Overdue since Dec 27')
    did(w)
    expect(w.s.chores[0]).toMatchObject({ due: '2027-01-10', adds: false })
  })

  it('adds up where that is chosen: each is done by itself, the oldest first', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'One practice problem', repeat: SUNDAYS, adds: true })
    w.pass((5 + 15) * 24 * H)
    expect([choreOwed(w.s.chores[0], day(w)), says(w)]).toEqual([3, '3 to do, since Dec 27'])
    did(w)
    expect(says(w)).toBe('2 to do, since Jan 3')
    w.do({ type: 'chore/done', id: w.s.chores[0].id, done: false })
    expect(says(w)).toBe('3 to do, since Dec 27')
    did(w); did(w)
    expect(says(w)).toBe('Overdue since yesterday')
    did(w)
    expect(w.s.chores[0].due).toBe('2027-01-17')
    // Even, once more on the same day is the same one again.
    did(w)
    expect(w.s.chores[0].due).toBe('2027-01-17')
  })

  it('is asked for again in the same rest while more of it is owed', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'One practice problem', repeat: SUNDAYS, adds: true })
    w.pass(13 * 24 * H)
    expect(w.rest()).toBe('One practice problem')
    did(w)
    expect(askedChore(w.s)).toMatchObject({ done: false, chore: { title: 'One practice problem' } })
    did(w)
    expect(askedChore(w.s)?.done).toBe(true)
  })

  it('is forgotten when you say so, put off without being forgotten, and never said of one for every day', () => {
    const w = world([])
    w.do({ type: 'chore/add', title: 'One practice problem', repeat: SUNDAYS, adds: true })
    w.pass(13 * 24 * H)
    w.do({ type: 'chore/update', id: w.s.chores[0].id, off: addDays(day(w), 1) })
    expect(choresNow(w.s, w.now)).toEqual([])
    w.pass(24 * H)
    expect(says(w)).toBe('2 to do, since Dec 27')
    const { due, off } = w.s.chores[0]
    w.do({ type: 'chore/update', id: w.s.chores[0].id, due: choreFirst(SUNDAYS, day(w)) })
    expect(w.s.chores[0]).toMatchObject({ due: '2027-01-10' })
    w.do({ type: 'chore/update', id: w.s.chores[0].id, due, off: off ?? null })
    expect(says(w)).toBe('2 to do, since Dec 27')
    const daily = world([])
    daily.do({ type: 'chore/add', title: 'Dishes', repeat: DAILY })
    daily.pass(72 * H)
    expect([choresNow(daily.s, daily.now).length, says(daily)]).toEqual([1, ''])
    daily.do({ type: 'chore/update', id: daily.s.chores[0].id, adds: true })
    expect(says(daily)).toBe('4 to do, since Tuesday')
  })

  it('one to do once is overdue after the day it was for, and one put off is not', () => {
    const w = world(['Fix the lamp'])
    w.do({ type: 'chore/add', title: 'Return the drill', due: '2026-12-23' })
    w.do({ type: 'chore/update', id: w.id('Fix the lamp'), off: '2026-12-23' })
    w.pass(48 * H)
    expect(choresNow(w.s, w.now).map((c) => [c.title, lateText(c, day(w))])).toEqual([['Fix the lamp', ''], ['Return the drill', 'Overdue since yesterday']])
  })

  it('an app that does not know that they add up takes nothing of it away', () => {
    const old = (s: MayorlyState): MayorlyState => ({ ...structuredClone(s), chores: s.chores.map(({ adds: _a, off: _o, byClerk: _c, ...c }) => c) })
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const w = world([])
      w.do({ type: 'chore/add', title: 'One practice problem', repeat: SUNDAYS, adds: true })
      w.pass(20 * 24 * H)
      const take = (s: MayorlyState) => w.do(type === 'sync/replace' ? { type, state: s } : { type, state: s, syncedAt: w.now, base: baseOf(w.s) })
      const phone = old(w.s)
      take(phone)
      expect([w.s.chores[0].adds, says(w)], type).toEqual([true, '3 to do, since Dec 27'])
      // Done over there, it went to the next Sunday: here it is one of the three.
      phone.chores[0] = { ...phone.chores[0], doneAt: w.now, due: '2027-01-17', seq: 2 }
      take(phone)
      expect(says(w), type).toBe('2 to do, since Jan 3')
    }
  })
})

describe('the clerk and the chores', () => {
  const file = (w: ReturnType<typeof world>, text: string, filing?: Filing, start?: boolean) => w.do({ type: 'entry/capture', text, filing, start })
  const clerks = (title: string, chore: Filing['chore'], more: Partial<Filing> = {}): Filing => ({ title, ledgerId: null, estimateMin: null, log: 'x', chore, ...more })

  it('chore: typed by hand goes on the list with nothing guessed, and says how often in its own words', () => {
    const w = world([])
    const before = w.s.entries.length
    file(w, 'chore: descale the kettle')
    file(w, 'Chores: mop the kitchen every Sunday')
    file(w, '家务：倒垃圾')
    file(w, 'sweep the stairs #chore')
    expect(w.s.entries).toHaveLength(before)
    expect(w.s.chores.map((c) => [c.title, repeatText(c.repeat), !!c.byClerk])).toEqual([['descale the kettle', 'One time', false], ['mop the kitchen', 'Every Sunday', false], ['倒垃圾', 'One time', false], ['sweep the stairs', 'One time', false]])
    // Once is all it takes, and a ledger of that name keeps the word.
    file(w, 'chore: Descale the kettle')
    expect(choresOf(w.s)).toHaveLength(4)
    w.do({ type: 'ledger/create', name: 'Chores', criterion: 'Things at home', glyph: 'house' })
    file(w, 'chores: buy a mop')
    expect([choresOf(w.s).length, w.s.entries.at(-1)?.title]).toEqual([4, 'buy a mop'])
  })

  it('in a rest it is asked for there and then', () => {
    const w = world([])
    w.rest()
    file(w, 'chore: descale the kettle')
    expect(w.asks).toBe('descale the kettle')
  })

  it('takes what the clerk read, and a line it had put in the tray, unless somebody worked on that', () => {
    const w = world([])
    file(w, 'wash the towels', clerks('Wash the towels', { repeat: { every: 'week', n: 1, days: [2] }, adds: false }))
    expect(w.s.chores[0]).toMatchObject({ title: 'Wash the towels', byClerk: true, adds: false, due: '2026-12-22' })
    w.do({ type: 'entry/add', title: 'Water the ferns every 3 days', ledgerId: null, estimateMin: null })
    const e = w.s.entries.at(-1)!
    w.do({ type: 'entry/toChore', id: e.id, title: 'Water the ferns', repeat: { every: 'day', n: 3 }, byClerk: true })
    expect([w.s.entries.some((x) => x.id === e.id), w.s.trash.some((x) => x.id === e.id), w.s.chores[1]?.title]).toEqual([false, true, 'Water the ferns'])
    const on = w.s.desk.block!.entryId!
    w.do({ type: 'entry/toChore', id: on })
    expect(w.s.entries.some((x) => x.id === on)).toBe(true)
    // With the list full, the line is kept as a task.
    for (let i = choresOf(w.s).length; i < CHORES_CAP; i++) w.do({ type: 'chore/add', title: `Chore ${i}` })
    file(w, 'chore: one more')
    expect(w.s.entries.at(-1)?.title).toBe('one more')
  })

  it('learns from what you change of what it set, one rule a chore, and from nothing you wrote yourself', () => {
    const w = world(['Mop'])
    const rules = () => w.s.houseRules.filter((r) => r.learnedFrom?.chore).map((r) => r.text)
    w.do({ type: 'chore/update', id: w.id('Mop'), repeat: SUNDAYS })
    expect(rules()).toEqual([])
    file(w, 'wash the towels', clerks('Wash the towels', { repeat: { every: 'week', n: 1, days: [2] } }))
    const id = w.id('Wash the towels')
    w.do({ type: 'chore/update', id, title: 'Wash the towels', off: '2026-12-24' })
    expect(rules()).toEqual([])
    w.do({ type: 'chore/update', id, repeat: { every: 'week', n: 2, days: [0] } })
    expect(rules()).toEqual(['"Wash the towels" is a chore: every other Sunday, and missed ones do not add up.'])
    w.do({ type: 'chore/update', id, adds: true })
    expect(rules()).toEqual(['"Wash the towels" is a chore: every other Sunday, and missed ones add up.'])
    // No chore at all, to you: a task in a ledger.
    const to = w.s.ledgers[0]
    w.do({ type: 'chore/toEntry', id, ledgerId: to.id })
    expect([w.asks, w.s.entries.at(-1)?.ledgerId, choresOf(w.s).length]).toEqual([null, to.id, 1])
    expect(rules()).toEqual([`"Wash the towels" is not a chore: it goes to ${to.name}.`])
    // And a line it filed as a task that is one.
    file(w, 'x', { title: 'Scrub the grill', ledgerId: to.id, estimateMin: null, log: 'x' })
    w.do({ type: 'entry/toChore', id: w.s.entries.at(-1)!.id })
    expect(rules()[1]).toBe(`Things like "Scrub the grill" are chores, not ${to.name}.`)
  })
})

describe('the days of a routine', () => {
  const run = (r: ChoreRepeat, from: string, n: number) => { const out: string[] = []; for (let d = from; out.length < n;) out.push((d = choreNext(r, d)).slice(2)); return out }
  it('every few days, weekdays, every other week, by the month', () => {
    expect(run({ every: 'day', n: 1 }, '2026-12-30', 3)).toEqual(['26-12-31', '27-01-01', '27-01-02'])
    expect(run({ every: 'week', n: 1, days: [1, 4] }, '2026-12-22', 3)).toEqual(['26-12-24', '26-12-28', '26-12-31'])
    expect(run({ every: 'week', n: 2, days: [0], from: '2026-12-27' }, '2026-12-22', 3)).toEqual(['26-12-27', '27-01-10', '27-01-24'])
    // Done three weeks late, every other Sunday stays the same Sundays.
    expect(choreNext({ every: 'week', n: 2, days: [0], from: '2026-12-27' }, '2027-01-19')).toBe('2027-01-24')
    expect(run({ every: 'month', n: 1, day: 31 }, '2026-12-31', 4)).toEqual(['27-01-31', '27-02-28', '27-03-31', '27-04-30'])
    expect(run({ every: 'month', n: 3, day: 1, from: '2027-01-01' }, '2026-12-22', 3)).toEqual(['27-01-01', '27-04-01', '27-07-01'])
  })
  it('begins today where today is one of them, and says which weeks those of every other week are', () => {
    expect(choreFirst({ every: 'week', n: 1, days: [2] }, '2026-12-22')).toBe('2026-12-22')
    expect(choreFirst({ every: 'week', n: 2, days: [2] }, '2026-12-22', '2026-12-22')).toBe('2027-01-05')
    const w = world([])
    w.do({ type: 'chore/add', title: 'Sheets', repeat: { every: 'week', n: 2, days: [6] } })
    expect(w.s.chores[0]).toMatchObject({ due: '2026-12-26', repeat: { every: 'week', n: 2, days: [6], from: '2026-12-26' } })
  })
  it('takes no repeat that is none', () => {
    for (const x of [null, 3, {}, { every: 'week' }, { every: 'week', days: [9] }, { every: 'year', n: 1 }]) expect(cleanRepeat(x)).toBeNull()
    expect(cleanRepeat({ every: 'week', n: 0, days: [3, 1, 3, 'x'] })).toEqual({ every: 'week', n: 1, days: [1, 3] })
    expect(cleanRepeat({ every: 'month', n: 1.4, day: 99 })).toEqual({ every: 'month', n: 1, day: 31 })
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('an app from before routines', () => {
  /** What it sends on: a chore's repeat and day are gone. */
  const old = (s: MayorlyState): MayorlyState => ({ ...structuredClone(s), chores: s.chores.map(({ repeat: _r, due: _d, before: _b, ...c }) => c) })
  const take = (w: ReturnType<typeof world>, s: MayorlyState, type: 'sync/replace' | 'sync/merge') => w.do(type === 'sync/replace' ? { type, state: s } : { type, state: s, syncedAt: w.now, base: baseOf(w.s) })
  it('takes no routine away, and what is done there comes back on its day here', () => {
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const w = world([])
      w.do({ type: 'chore/add', title: 'Clean the bathroom', repeat: { every: 'week', n: 1, days: [2] } })
      const [c] = w.s.chores
      const phone = old(w.s)
      take(w, phone, type)
      expect(w.s.chores, type).toEqual([c])
      phone.chores[0] = { ...phone.chores[0], doneAt: T0 + H, seq: 2 }
      take(w, phone, type)
      expect(w.s.chores[0], type).toMatchObject({ repeat: c.repeat, due: '2026-12-29', doneAt: T0 + H })
      phone.chores[0] = { ...phone.chores[0], doneAt: null, seq: 3 }
      take(w, phone, type)
      expect(w.s.chores[0], type).toMatchObject({ repeat: c.repeat, due: '2026-12-22', doneAt: null })
    }
  })
  it('its own list: one never done is one to do once, one that was done comes back every day', () => {
    const w = world(['Dishes', 'Fix the lamp'])
    const s = old(w.s)
    s.chores[0].doneAt = T0 - 48 * H
    const now = migrate(s)!
    expect(now.chores.map((c) => [c.title, c.repeat, c.due])).toEqual([['Dishes', DAILY, null], ['Fix the lamp', null, null]])
    expect(choresNow(now, T0).map((c) => c.title)).toEqual(['Dishes', 'Fix the lamp'])
  })
})

describe('a save', () => {
  it('from before chores has an empty list and the usual settings', () => {
    const { chores: _c, ...old } = sampleState(T0, () => Math.random().toString())
    const { chores: _s, ...settings } = old.settings
    const s = migrate({ ...old, settings })!
    expect(s.chores).toEqual([])
    expect(s.settings.chores).toEqual({ on: true, pick: 'order', keep: true, again: 'day' })
  })

  it('takes a list as it finds it and drops what is no chore', () => {
    expect(cleanChores([null, 3, { id: 'a' }, { id: 'a', title: 'Dishes', askedAt: 'x', seq: 2 }, { id: 'a', title: 'Again' }, { title: 'No id' }])).toEqual([
      { id: 'a', title: 'Dishes', createdAt: 0, seq: 2, askedAt: null, doneAt: null, removedAt: null },
    ])
    expect(cleanChores('no')).toEqual([])
  })
})
