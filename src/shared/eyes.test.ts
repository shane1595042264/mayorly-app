import { describe, expect, it } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import { EYE, eyeBreaks, eyeClock, eyeDesk, eyeForced, eyeFrom, eyeNear, eyeNow, eyeRing, eyeRingOf, eyeRun, eyeSkipped, eyeStep, eyeTells, eyeTold, ringAt, sameRing, type EyeClock, type EyeDo, type EyeLook, type EyeRing, type Stretch } from './eyes'

const MIN = 60_000
type See = Partial<Omit<EyeLook, 'now'>>
const calm = { on: true, counts: true, rests: false, idleMs: 3000, hold: null, soon: false }

/** `sec` seconds of looks, `see(t)` saying what the shell sees at second t: the clock after them, and what it did when. */
function run(sec: number, see: (t: number) => See = () => ({}), from: EyeClock = eyeClock(0)) {
  let clock = from
  const did: [number, EyeDo][] = []
  const t0 = from.at / 1000
  for (let t = t0 + 1; t <= t0 + sec; t++) {
    const [next, d] = eyeStep(clock, { now: t * 1000, ...calm, ...see(t) })
    clock = next
    if (d) did.push([t, d])
  }
  return { clock, did }
}

describe('the eye break: when it comes', () => {
  it('comes 20 minutes into each focus block of 25, with a word five seconds before, and lasts 20 seconds', () => {
    const pomodoro = (t: number): See => {
      const x = t % 1800
      return x < 1500 ? { soon: 1500 - x < 120 } : { counts: false, rests: true }
    }
    expect(run(3600, pomodoro).did).toEqual([[1200, 'lead'], [1205, 'black'], [1225, 'end'], [3000, 'lead'], [3005, 'black'], [3025, 'end']])
  })

  it('comes twice in a block of 50', () => {
    expect(run(3000, (t) => ({ soon: 3000 - t < 120 })).did.filter(([, d]) => d === 'black')).toEqual([[1205, 'black'], [2430, 'black']])
  })

  it('leaves a block of 20 to its rest', () => {
    expect(run(1500, (t) => (t < 1200 ? { soon: 1200 - t < 120 } : { counts: false, rests: true })).did).toEqual([])
  })

  it('waits for a pause in typing, however long that takes', () => {
    expect(run(1500, (t) => ({ idleMs: t < 1400 ? 200 : (t - 1400) * 1000 })).did).toEqual([[1200, 'lead'], [1402, 'black'], [1422, 'end']])
  })

  it('never comes over a film, and three minutes without a touch is a break taken', () => {
    const r = run(3600, (t) => ({ idleMs: t < 1100 ? 3000 : (t - 1100) * 1000 }))
    expect(r.did).toEqual([])
    expect(r.clock.seen).toBe(0)
  })

  it('waits out a match, then for half a minute of quiet', () => {
    expect(run(3000, (t) => ({ hold: t < 2400 ? 'a League match' : null })).did).toEqual([[2429, 'lead'], [2434, 'black'], [2454, 'end']])
  })

  it('is put off when the call comes after its word, and comes back after it', () => {
    const did = run(1500, (t) => ({ hold: t >= 1203 && t < 1300 ? 'a call' : null })).did
    expect(did.slice(0, 3)).toEqual([[1200, 'lead'], [1203, 'cancel'], [1329, 'lead']])
  })
})

describe('the eye break: what starts the 20 minutes over', () => {
  const first = (see: (t: number) => See, sec = 2600) => run(sec, see).did[0]
  it('20 seconds of rest or of a locked screen does; five give five minutes back', () => {
    expect(first((t) => (t >= 600 && t < 605 ? { counts: false, rests: true } : {}))).toEqual([1505, 'lead'])
    expect(first((t) => (t >= 600 && t < 630 ? { counts: false, rests: true } : {}))).toEqual([630 + 1200, 'lead'])
  })
  it('a pause of two minutes keeps the count, one of four does not', () => {
    expect(first((t) => (t >= 600 && t < 720 ? { counts: false } : {}))).toEqual([1320, 'lead'])
    expect(first((t) => (t >= 600 && t < 840 ? { counts: false } : {}))).toEqual([840 + 1200, 'lead'])
  })
  it('so does a sleep, and nothing comes the moment it wakes', () => {
    const { clock } = run(1190)
    const [next, did] = eyeStep(clock, { now: 1190_000 + EYE.gapMs + 1, ...calm })
    expect([next.seen, did]).toEqual([0, null])
  })
  it('a clock set back leaves the count where it was', () => {
    const [next, did] = eyeStep({ ...eyeClock(3_600_000), seen: 5 * MIN }, { now: 0, ...calm })
    expect([next.seen, did]).toEqual([5 * MIN, null])
  })
})

describe('the eye break: while the screen is black', () => {
  const black = () => run(1210).clock
  const look = (c: EyeClock, see: See, now = 1211_000) => eyeStep(c, { now, ...calm, ...see })

  it('goes at once for a game, a call, a lock, or the setting turned off', () => {
    expect(black().phase).toBe('black')
    expect(look(black(), { hold: 'a call' })[1]).toBe('cancel')
    expect(look(black(), { rests: true, counts: false })[1]).toBe('cancel')
    expect(look(black(), { on: false })[1]).toBe('cancel')
  })
  it('is not cut short by typing or a block about to end', () => {
    expect(look(black(), { idleMs: 0 })[1]).toBeNull()
    expect(look(black(), { soon: true })[1]).toBeNull()
  })
  it('never outlasts its 20 seconds, even with the clock set back', () => {
    expect(look(black(), {}, 0)[0].until).toBe(EYE.restMs)
  })
  it('one you asked for runs its 20 seconds whatever is held or off, once', () => {
    const r = run(25, () => ({ on: false, counts: false, rests: true, hold: 'Mayorly is open' }), eyeNow(eyeClock(0), 0))
    expect(r.did).toEqual([[20, 'end']])
    expect(r.clock).toMatchObject({ phase: 'count', seen: 0 })
    expect(r.clock.asked).toBeUndefined()
  })
})

it('whatever is seen, a break is 20 seconds at most, as far from the last as that one gave back, never under a hold, in typing, or with the setting off', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  let starts = 0
  for (let g = 0; g < 60; g++) {
    let c = eyeClock(0)
    let see: EyeLook = { now: 0, ...calm, idleMs: 0 }
    let up = -1
    let last = -Infinity
    let got = 1
    for (let t = 1; t < 4 * 3600; t++) {
      if (rnd() < 0.004) {
        const r = rnd()
        see = { ...see, counts: r < 0.8, rests: r > 0.9, on: rnd() > 0.03, hold: rnd() < 0.25 ? 'x' : null, soon: rnd() < 0.1 }
      }
      see = { ...see, now: t * 1000, idleMs: rnd() < 0.3 ? 0 : see.idleMs + 1000 }
      const [next, did] = eyeStep(c, see)
      if (did === 'black') {
        starts++
        const fair = !see.hold && !see.soon && see.on && see.counts && see.idleMs >= EYE.pauseMs && t - last >= 1200 * got - 1
        if (!fair) expect({ g, t, see, since: t - last }).toBe('a fair start')
        up = t
      }
      if (did === 'end' || (did === 'cancel' && c.phase === 'black')) {
        last = t
        got = Math.min(1, (t - up) / 20)
        up = -1
      }
      if ((next.phase === 'black' && see.hold) || (up >= 0 && t - up > 20)) expect({ g, t, see }).toBe('gone by now')
      c = next
    }
  }
  expect(starts).toBeGreaterThan(50)
})

describe('the eye as a meter', () => {
  const work = { counts: true, rests: false, hold: null, soon: false, idleMs: 3000 }
  const rest = { ...work, counts: false, rests: true }
  const full = (c: EyeClock, l: Parameters<typeof eyeRing>[1] = work) => Number(eyeRing(c, l).full.toFixed(3))

  it('drains over 20 minutes and is empty as the break is due', () => {
    expect([0, 300, 600, 1190].map((s) => full(run(s).clock))).toEqual([1, 0.75, 0.5, 0.008])
    expect(eyeRing(run(1202).clock, work)).toEqual({ at: 1202_000, full: 0, rate: -1 / EYE.everyMs, waits: 'Eye break due at your next pause.' })
  })
  it('fills from wherever it stood, in a rest as on the black screen, all of it in 20 seconds', () => {
    const rests = (sec: number) => run(sec, () => ({ counts: false, rests: true }), run(900).clock).clock
    expect([1, 6, 16, 40].map((s) => full(rests(s), rest))).toEqual([0.249, 0.499, 0.999, 1])
    // Past due it is empty and no emptier: the same 20 seconds.
    const late = run(3000, () => ({ hold: 'a call' })).clock
    expect([1, 11, 21].map((s) => full(run(s, () => ({ counts: false, rests: true }), late).clock, rest))).toEqual([0, 0.5, 1])
    const black = run(1205).clock
    expect([0, 10, 20].map((s) => ringAt(eyeRing(black), 1205_000 + s * 1000))).toEqual([0, 0.5, 1])
  })
  it('stands still in a pause and on the couch, and is full after three minutes of it', () => {
    const off = (sec: number) => eyeRing(run(sec, () => ({ counts: false }), run(600).clock).clock, { ...work, counts: false })
    expect(off(170)).toEqual({ at: 770_000, full: 1 - 601 / 1200, rate: 0 })
    expect(off(181).full).toBe(1)
  })
  it('a break cut short by a call keeps what it got; one you skip counts in full, or in part if you say so', () => {
    const black = run(1210).clock
    const [cut, did] = eyeStep(black, { now: 1210_000, ...calm, hold: 'a call' })
    expect([did, full(cut)]).toEqual(['cancel', 0.25])
    // The quarter of an hour that is missing comes back once the call is over, and half a minute of quiet.
    expect(run(2000, (t) => ({ hold: t < 1500 ? 'a call' : null }), cut).did[0]).toEqual([1529, 'lead'])
    expect(run(2000, () => ({}), eyeSkipped(black, 1210_000, 'part')).did[0]).toEqual([1210 + 300, 'lead'])
    expect(run(2000, () => ({}), eyeSkipped(black, 1210_000, 'full')).did[0]).toEqual([1210 + 1200, 'lead'])
  })
  it('one you asked for is shown filling from empty, and skipped it never leaves less than there was', () => {
    const asked = eyeNow(run(480).clock, 480_000)
    expect(eyeFrom(asked)).toBe(0)
    expect([480, 490, 500].map((s) => Number(ringAt(eyeRing(asked), s * 1000).toFixed(2)))).toEqual([0.6, 0.8, 1])
    expect(full(eyeSkipped(asked, 481_000, 'part'))).toBe(0.62)
    expect(eyeFrom(run(1205).clock)).toBe(0)
  })
  it('says why a due break does not come', () => {
    const due = run(1300, () => ({ hold: 'a call (us.zoom.xos is listening)' })).clock
    const says = (l: See) => eyeRing(due, { ...work, ...l }).waits
    expect(says({ hold: 'a call (us.zoom.xos is listening)' })).toBe('Eye break due, and waiting: a call.')
    expect(says({ soon: true })).toBe('Eye break due, but this block is about to end.')
    expect(says({ counts: false })).toBe('Eye break due once you are back at the desk.')
    expect(says({ hold: 'checking' })).toBe('Eye break due at your next pause.')
    expect(says({ counts: false, rests: true })).toBeUndefined()
  })
  it('is told of only when its course changes: the page works out the rest', () => {
    let clock = eyeClock(0)
    let told: EyeRing | null = null
    const said: number[] = []
    for (let t = 1; t <= 3600; t++) {
      const x = t % 1800
      const look = { now: t * 1000, ...calm, ...(x < 1500 ? { soon: 1500 - x < 120 } : { counts: false, rests: true }) }
      clock = eyeStep(clock, look)[0]
      const r = eyeRing(clock, look)
      if (sameRing(told, r)) continue
      told = r
      said.push(t)
    }
    // Two pomodoros: the start, empty, black, over, the rest, focus again.
    expect(said).toEqual([1, 1200, 1205, 1225, 1500, 1800, 3000, 3005, 3025, 3300, 3600])
  })
  it('never steps back, whenever a rest begins or ends: the time up to a look goes by what the one before it saw', () => {
    // The desk changes between two looks, as desks do; the page goes on by what it was told until the next.
    for (const [from, to] of [[840.1, 846.2], [840.9, 845.3], [840.5, 850.5]]) {
      let clock = eyeClock(0)
      let told: EyeRing | null = null
      let shown = 1
      for (let t = 1; t <= 900; t++) {
        const look = { now: t * 1000, ...calm, ...(t > from && t <= to ? { counts: false, rests: true } : {}) }
        clock = eyeStep(clock, look)[0]
        const r = eyeRing(clock, look)
        const before: number = told ? ringAt(told, t * 1000) : 1
        if (!sameRing(told, r)) told = r
        expect(Math.abs(ringAt(told!, t * 1000) - before)).toBeLessThan(0.005)
        shown = before
      }
      expect(shown).toBeGreaterThan(0.5)
    }
  })
  it('with nobody there it stands full, and the page hears of it once and not every few seconds', () => {
    let clock = eyeClock(0)
    let told: EyeRing | null = null
    const said: [number, number, number][] = []
    for (let t = 1; t <= 3600; t++) {
      const look = { now: t * 1000, ...calm, idleMs: t < 600 ? 3000 : (t - 600) * 1000 }
      clock = eyeStep(clock, look)[0]
      const r = eyeRing(clock, look)
      if (!sameRing(told, r)) said.push([t, (told = r).full, r.rate])
    }
    expect(said).toEqual([[1, expect.closeTo(1, 2), -1 / EYE.everyMs], [780, 1, 0]])
  })
  it('a phone, which works it out from the desk alone, has the same ring', () => {
    const f = (start: number, end: number | null): Stretch => ({ kind: 'focus', start: start * MIN, end: end === null ? null : end * MIN })
    const r = (start: number, end: number): Stretch => ({ ...f(start, end), kind: 'rest' })
    const at = (list: Stretch[], min: number, last: number | null = null) => {
      const x = eyeRingOf(list, last === null ? null : last * MIN, min * MIN)
      return [Number(x.full.toFixed(3)), x.rate > 0 ? 'fills' : x.rate < 0 ? 'drains' : 'stands']
    }
    const day = [f(0, 25), r(25, 30), f(30, 80)]
    expect([0, 10, 19.9].map((t) => at(day, t))).toEqual([[1, 'drains'], [0.5, 'drains'], [0.005, 'drains']])
    // Its 20 seconds, then the five minutes the block has left, then the rest.
    expect([20, 20 + 1 / 6, 22, 25, 25.1, 27].map((t) => at(day, t))).toEqual([[0, 'fills'], [0.5, 'fills'], [0.9, 'drains'], [0.75, 'fills'], [1, 'fills'], [1, 'fills']])
    expect(at(day, 55)).toEqual([0.75, 'drains'])
    // Due in a block's last two minutes it waits, empty, for the next.
    expect(at([f(0, 21), f(21, 42)], 20.5)).toEqual([0, 'drains'])
    expect(at([f(0, 21), f(21, 42)], 21.2)).toEqual([0.6, 'fills'])
    // A pause, and nothing at all.
    expect([12, 16].map((t) => at([f(0, 10)], t))).toEqual([[0.5, 'stands'], [1, 'stands']])
    expect(at([], 5)).toEqual([1, 'stands'])
    // The break before is known.
    expect(at([f(0, null)], 27, 21)).toEqual([0.7, 'drains'])
  })
})

it('the shell looks for a call only when a break is near, up or due', () => {
  expect(eyeNear(run(600).clock)).toBe(false)
  expect(eyeNear(run(1160).clock)).toBe(true)
  expect(eyeNear(run(1210).clock)).toBe(true)
  // The quiet it wants first fits in the time it looks.
  expect(EYE.probeMs).toBeGreaterThan(EYE.freeMs + 10_000)
})

/** A desk on the real reducer. */
function desk(patch: object = {}, device = 'here') {
  let n = 0
  const newId = () => `id${++n}`
  let s: MayorlyState = sampleState(0, newId)
  const act = (a: Action, now: number) => (s = reduce(s, a, { now, newId, random: () => 0.5, device }).state)
  act({ type: 'settings/update', patch: { autoStartFocus: true, autoStartRest: true, focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, ...patch } as never }, 0)
  act({ type: 'desk/claim', name: 'Here' }, 0)
  act({ type: 'entry/capture', text: 'LGL a long read', start: true }, 0)
  return { act, get s() { return s } }
}

describe('the eye break and the desk', () => {
  it('counts focus blocks this device runs; a rest is a rest; a block in its last two minutes brings none', () => {
    const d = desk()
    expect(eyeDesk(d.s, MIN, 'here')).toEqual({ counts: true, rests: false, soon: false })
    expect(eyeDesk(d.s, MIN, 'another')).toEqual({ counts: false, rests: false, soon: false })
    expect(eyeDesk(d.s, 24 * MIN, 'here').soon).toBe(true)
    d.act({ type: 'desk/pause' }, 5 * MIN)
    expect(eyeDesk(d.s, 6 * MIN, 'here').counts).toBe(false)
    d.act({ type: 'desk/resume' }, 7 * MIN)
    d.act({ type: 'desk/tick' }, 27 * MIN)
    expect(d.s.desk.block?.kind).toBe('rest')
    expect(eyeDesk(d.s, 28 * MIN, 'here')).toMatchObject({ counts: false, rests: true })
  })

  it('"whenever I am here" counts an idle or paused desk too, never a rest', () => {
    const d = desk({ eyes: { on: true, when: 'always', everyScreen: true } })
    d.act({ type: 'desk/pause' }, 5 * MIN)
    expect(eyeDesk(d.s, 6 * MIN, 'here').counts).toBe(true)
    d.act({ type: 'desk/resume' }, 6 * MIN)
    d.act({ type: 'desk/tick' }, 26 * MIN)
    expect(eyeDesk(d.s, 27 * MIN, 'here')).toMatchObject({ counts: false, rests: true })
  })

  it('is off until asked for, and belongs to this computer', () => {
    const d = desk()
    expect(d.s.settings.eyes).toEqual({ on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: true })
  })
})

describe('the eye breaks ahead, for a phone that sleeps', () => {
  const f = (start: number, end: number | null): Stretch => ({ kind: 'focus', start: start * MIN, end: end === null ? null : end * MIN })
  const r = (start: number, end: number): Stretch => ({ ...f(start, end), kind: 'rest' })
  const breaks = (run: Stretch[], last: number | null = null, after = 0, until = 300) => eyeBreaks(run, last === null ? null : last * MIN, after * MIN, until * MIN).map((x) => x / MIN)

  it('come every 20 minutes of focus; a rest starts them over, a shorter one gives back a part', () => {
    expect(breaks([f(0, 25), r(25, 30), f(30, 55), r(55, 60), f(60, 125)])).toEqual([20, 50, 80, 100, 120])
    expect(breaks([f(0, 12), r(12, 12.1), f(12.1, 50)])).toEqual([26.1, 46.1])
  })
  it('go on from one block to the next, over a short pause and the couch, not over a long one', () => {
    expect(breaks([f(0, 12), f(12, 24), f(24, 36), f(36, null)], null, 0, 70)).toEqual([20, 40, 60])
    expect(breaks([f(0, 15), f(17, 60)])).toEqual([22, 42])
    expect(breaks([f(0, 15), { ...f(15, 17), kind: 'leisure' }, f(17, 60)])).toEqual([22, 42])
    expect(breaks([f(0, 15), f(18, 60)])).toEqual([38, 58])
  })
  it('one due in the last two minutes of a block comes with the next, and not at all when a rest does', () => {
    expect(breaks([f(0, 21), f(21, 42), f(42, 63), f(63, 84)])).toEqual([21, 42, 63])
    expect(breaks([f(0, 21), r(21, 26), f(26, 47)])).toEqual([])
  })
  it('go on from the one before, which stays while it may still wait for a sheet', () => {
    expect(breaks([f(0, null)], 21, 25, 70)).toEqual([41, 61])
    expect(breaks([f(0, null)], 21, 20, 50)).toEqual([21, 41])
    // One before the last rest says nothing of this block.
    expect(breaks([f(50, null)], 21, 50, 95)).toEqual([70, 90])
  })
  it('a block with no end has them up to the time asked for', () => {
    expect(breaks([f(0, null)], null, 100, 145)).toEqual([120, 140])
  })
})

describe('the desk as the 20 minutes see it', () => {
  it('is the focus since the last rest or long pause, a switch no seam, then what is to come', () => {
    const d = desk()
    d.act({ type: 'desk/tick' }, 25 * MIN)
    d.act({ type: 'desk/skipRest' }, 27 * MIN)
    d.act({ type: 'entry/capture', text: 'LGL another', start: true }, 30 * MIN)
    d.act({ type: 'desk/pause' }, 33 * MIN)
    d.act({ type: 'desk/resume' }, 34 * MIN)
    expect(eyeRun(d.s, [{ kind: 'focus', start: 34 * MIN, end: 53 * MIN }, { kind: 'rest', start: 53 * MIN, end: 58 * MIN }])).toEqual([
      { kind: 'focus', start: 27 * MIN, end: 33 * MIN },
      { kind: 'focus', start: 34 * MIN, end: 53 * MIN },
      { kind: 'rest', start: 53 * MIN, end: 58 * MIN },
    ])
    d.act({ type: 'desk/pause' }, 36 * MIN)
    d.act({ type: 'desk/resume' }, 40 * MIN)
    expect(eyeRun(d.s, [{ kind: 'focus', start: 40 * MIN, end: 57 * MIN }])).toEqual([{ kind: 'focus', start: 40 * MIN, end: 57 * MIN }])
  })
})

it('says how it is when its key turns it on or off', () => {
  expect([eyeTold({ on: true, force: false, tell: false }), eyeTold({ on: true, force: true, tell: false }), eyeTold({ on: false, force: true, tell: false })]).toEqual([
    'Eye break on: look away for 20 seconds, every 20 minutes.',
    'Eye break on, in force mode: black every 20 minutes, whatever you do.',
    'Eye break off.',
  ])
})

describe('one that only tells', () => {
  const clocked = (idleMs: (t: number) => number = () => 3000, gone: (t: number) => boolean = () => false) => (t: number): See => ({ ...eyeForced(t * 1000, true, gone(t)), tell: true, idleMs: idleMs(t) })

  it('says so every 20 minutes at the screen, and counts the 20 seconds with nothing black', () => {
    expect(run(2500, clocked()).did).toEqual([[1200, 'lead'], [1205, 'away'], [1225, 'end'], [2425, 'lead'], [2430, 'away'], [2450, 'end']])
  })

  it('leaves time to pause a game: it waits for the hands to rest, and a minute at most', () => {
    expect(run(1300, clocked((t) => (t < 1230 ? 0 : (t - 1230) * 1000))).did).toEqual([[1200, 'lead'], [1232, 'away'], [1252, 'end']])
    expect(run(1300, clocked(() => 0)).did).toEqual([[1200, 'lead'], [1260, 'away'], [1280, 'end']])
  })

  it('comes in a film nobody touches, and never once the screen is locked, which fills the eye itself', () => {
    expect(run(1210, clocked((t) => t * 1000)).did).toEqual([[1200, 'lead'], [1205, 'away']])
    const { did, clock } = run(1220, clocked(undefined, (t) => t >= 1210))
    expect(did).toEqual([[1200, 'lead'], [1205, 'away'], [1210, 'cancel']])
    expect(clock.seen).toBeLessThan(EYE.everyMs / 2)
  })

  it('has the page say it, with the seconds left, and without its chimes in a call', () => {
    const at = (sec: number, more: See = {}) => {
      const see = (t: number): See => ({ ...clocked()(t), ...more })
      return eyeRing(run(sec, see).clock, { ...calm, ...see(sec) })
    }
    expect([at(1199).tells, at(1202).tells, at(1202, { quiet: true }).tells]).toEqual([undefined, { until: null }, { until: null, quiet: true }])
    const on = at(1206)
    expect([on.tells, on.rate]).toEqual([{ until: 1225_000 }, 1 / EYE.restMs])
    expect([eyeTells(at(1202).tells!, 0), eyeTells(on.tells!, 1206_000), eyeTells(on.tells!, 1224_900)]).toEqual(['Eye break: pause, then look away for 20 seconds', 'Look far away: 19', 'Look far away: 1'])
    expect([sameRing(at(1199), at(1202)), sameRing(at(1202), at(1203)), sameRing(at(1203), on)]).toEqual([false, true, false])
  })

  it('in focus blocks alone it counts those, and a rest is one', () => {
    const did = run(3600, (t) => (t % 1800 < 1500 ? { tell: true } : { tell: true, counts: false, rests: true })).did
    expect(did).toEqual([[1200, 'lead'], [1205, 'away'], [1225, 'end'], [3000, 'lead'], [3005, 'away'], [3025, 'end']])
  })

  it('one you asked for is told as any, whatever is off', () => {
    const { did } = run(40, () => ({ on: false, counts: false, tell: true }), eyeNow(run(300).clock, 300_000, true))
    expect(did).toEqual([[305, 'away'], [325, 'end']])
  })
})

describe('force mode', () => {
  const forced = (gone: (t: number) => boolean = () => false) => (t: number) => eyeForced(t * 1000, true, gone(t))

  it('is every 20 minutes for a whole day at the screen, each 20 seconds long', () => {
    const { did } = run(8 * 3600, forced())
    expect(did.slice(0, 6)).toEqual([[1200, 'lead'], [1205, 'black'], [1225, 'end'], [2425, 'lead'], [2430, 'black'], [2450, 'end']])
    expect(did.filter(([, d]) => d === 'black')).toHaveLength(23)
    expect(did.every(([, d]) => d !== 'cancel')).toBe(true)
  })

  it('a screen nobody can be looking at fills the eye, and a computer that slept starts over', () => {
    // Locked for ten seconds: half of it is back.
    const half = run(620, forced((t) => t > 600 && t <= 610)).clock
    expect(half.seen).toBe(10_000)
    const slept = eyeStep(run(900, forced()).clock, eyeForced(4_000_000, true, false))[0]
    expect(slept.seen).toBe(0)
  })

  it('the ring drains by it, and says what is coming when it is empty', () => {
    const { clock } = run(600, forced())
    expect(eyeRing(clock, eyeForced(600_000, true, false))).toEqual({ at: 600_000, full: 0.5, rate: -1 / EYE.everyMs })
    const due = run(1202, forced()).clock
    expect(eyeRing(due, eyeForced(1202_000, true, false)).waits).toBe('Eye break in a moment.')
  })
})
