import { describe, expect, it } from 'vitest'
import { awaySince, reduce, sampleState, type Action, type MayorlyState, type Settings } from '../core/index'
import { actOnPhone, awayLine, endedIn, endedSince } from './away'

const T0 = Date.parse('2026-12-22T15:00:00Z')
const MIN = 60_000
let n = 0
const step = (s: MayorlyState, a: Action, now: number) => reduce(s, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' })
const clock = (at: number) => `+${Math.round((at - T0) / MIN)}`

/** What somebody reads on opening the computer `opened` minutes after a block began, having closed it `shut` minutes in. */
function told(start: (s: MayorlyState) => Action, o: { shut: number; opened: number; settings?: Partial<Settings>; coins?: number; endless?: boolean }) {
  let s: MayorlyState = { ...sampleState(T0, () => `s${++n}`), entries: [], leisure: [], tokens: [], segments: [], sittings: [], supersets: [] }
  s = step(s, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartFocus: true, autoStartRest: true, runWhenClosed: true, ...o.settings } }, T0).state
  s = step(s, { type: 'entry/capture', text: 'legal: Report ~10' }, T0).state
  s = step(s, { type: 'leisure/add', title: 'Hades' }, T0).state
  s = { ...s, tokens: [{ id: 'gift', at: T0, amount: o.coins ?? 3, reason: 'harvest', tomatoes: 3, sittingId: 'old' }] }
  s = step(s, start(s), T0).state
  // A block of an older app, which counts up.
  if (o.endless) s.desk.block!.durationMs = null
  s = step(s, { type: 'desk/leave', at: T0 + o.shut * MIN }, T0 + o.shut * MIN).state
  const { state, events } = step(s, { type: 'desk/back' }, T0 + o.opened * MIN)
  return awayLine(endedIn(s, events, state), state, clock)
}
const report = (s: MayorlyState): Action => ({ type: 'desk/select', entryId: s.entries[0].id })

describe('the line for somebody coming back', () => {
  it('says nothing when the block still runs', () => {
    expect(told(report, { shut: 10, opened: 20 })).toBeNull()
  })
  it('says what ended, when, and what waits', () => {
    expect(told(report, { shut: 10, opened: 300 })).toBe('Focus ended at +25, the rest at +30. The next block is waiting.')
    expect(told(report, { shut: 10, opened: 27 })).toBe('Focus ended at +25. Resting now.')
    expect(told(report, { shut: 10, opened: 300, settings: { autoStartRest: false } })).toBe('Focus ended at +25. Your rest is waiting.')
  })
  it('a rest that was on as it closed', () => {
    let s: MayorlyState | null = null
    const line = told((x) => { s = x; return report(x) }, { shut: 26, opened: 300 })
    expect(s).not.toBeNull()
    // Closed a minute after the focus ended: that end was heard, or came with the first look at the clock.
    expect(line).toMatch(/at \+30\. The next block is waiting\.$/)
  })
  it('the flow, a block with no end, the couch, and coins that ran out', () => {
    const flow = (s: MayorlyState) => ({ type: 'desk/deploy', mode: 'blitz', entryId: s.entries[0].id }) as Action
    expect(told(flow, { shut: 4, opened: 300 })).toBe('Focus ended at +25, the rest at +30. The next block is waiting.')
    expect(told(flow, { shut: 4, opened: 300, endless: true })).toBe('Paused at +25.')
    expect(told((s) => ({ type: 'desk/select', leisureId: s.leisure[0].id }), { shut: 4, opened: 300 })).toBe('Couch time ended at +25, the rest at +30. The next block is waiting.')
    expect(told((s) => ({ type: 'desk/select', leisureId: s.leisure[0].id }), { shut: 4, opened: 300, coins: 1 })).toBe('The sitting ended at +30.')
  })
  it('a sitting that came to its end is one thing', () => {
    expect(awayLine([{ at: T0 + 25 * MIN, what: 'focus' }, { at: T0 + 25 * MIN, what: 'sitting' }], sampleState(T0, () => 'x'), clock)).toBe('The sitting ended at +25.')
    // With the one parked before it back on the desk, paused: no block of this sitting waits.
    let s = step({ ...sampleState(T0, () => `s${++n}`), segments: [], sittings: [] }, { type: 'entry/capture', text: 'legal: Report' }, T0).state
    s = step(step(s, report(s), T0).state, { type: 'desk/pause' }, T0 + MIN).state
    expect(awayLine([{ at: T0 + 25 * MIN, what: 'sitting' }], s, clock)).toBe('The sitting ended at +25.')
  })
  it('a sitting an agent began meanwhile and that ended too is the last word', () => {
    const missed = [{ at: T0 + 25 * MIN, what: 'focus' }, { at: T0 + 30 * MIN, what: 'rest' }, { at: T0 + 90 * MIN, what: 'sitting' }] as const
    expect(awayLine([...missed], sampleState(T0, () => 'x'), clock)).toBe('The sitting ended at +90.')
  })
  it('a desk that stood as it closed ended nothing', () => {
    let s = step({ ...sampleState(T0, () => `s${++n}`), segments: [], sittings: [] }, { type: 'entry/capture', text: 'legal: Report' }, T0).state
    s = step(step(s, report(s), T0).state, { type: 'desk/pause' }, T0 + MIN).state
    expect(s.desk.status).toBe('paused')
    expect(endedIn(s, [], s)).toEqual([])
  })
  it('is the same read off the log, after a launch that did not see it happen', () => {
    const both = (start: (s: MayorlyState) => Action, o: { shut: number; settings?: Partial<Settings>; coins?: number; endless?: boolean }) => {
      let s: MayorlyState | null = null
      const line = told((x) => { s = x; return start(x) }, { ...o, opened: 300 })
      let doc = step(s!, start(s!), T0).state
      if (o.endless) doc.desk.block!.durationMs = null
      doc = step(doc, { type: 'desk/leave', at: T0 + o.shut * MIN }, T0 + o.shut * MIN).state
      doc = step(doc, { type: 'desk/tick' }, T0 + 300 * MIN).state
      expect(awaySince(doc.desk)).not.toBeNull()
      expect(awayLine(endedSince(doc), doc, clock)).toBe(line)
      return line
    }
    expect(both(report, { shut: 10 })).toContain('Focus ended at +25, the rest at +30')
    expect(both(report, { shut: 10, settings: { autoStartRest: false } })).toContain('Focus ended')
    expect(both((s) => ({ type: 'desk/deploy', mode: 'blitz', entryId: s.entries[0].id } as Action), { shut: 4, endless: true })).toBe('Paused at +25.')
    expect(both((s) => ({ type: 'desk/select', leisureId: s.leisure[0].id }), { shut: 4, coins: 1 })).toBe('The sitting ended at +30.')
  })
  it('and has nothing of a desk nobody left, or whose block still runs', () => {
    let s = step({ ...sampleState(T0, () => `s${++n}`), segments: [], sittings: [] }, { type: 'entry/capture', text: 'legal: Report' }, T0).state
    s = step(s, report(s), T0).state
    expect(endedSince(s)).toEqual([])
    expect(endedSince(step(s, { type: 'desk/leave', at: T0 + MIN, on: true }, T0 + MIN).state)).toEqual([])
  })
  it('uses no em dash', () => {
    for (const what of ['focus', 'rest', 'leisure', 'sitting', 'paused'] as const) expect(awayLine([{ at: T0, what }], sampleState(T0, () => 'x'), clock)).not.toContain('—')
  })
})

describe('a phone used while the computer is closed with its timer left going', () => {
  const HOUR = 60 * MIN
  const phone = (now: number) => ({ now, newId: () => `p${++n}`, random: () => 0.5, device: 'phone-1' })
  /** The phone's copy of a Mac closed ten minutes into Report, or into the couch with thirty coins, heard of two minutes later. */
  function pocketed(o: { couch?: boolean; on?: boolean } = {}) {
    let s: MayorlyState = { ...sampleState(T0, () => `s${++n}`), entries: [], leisure: [], segments: [], sittings: [], supersets: [], tokens: [{ id: 'gift', at: T0, amount: 30, reason: 'harvest', tomatoes: 30, sittingId: 'old' }] }
    const mac = (a: Action, min: number) => (s = step(s, a, T0 + min * MIN).state)
    mac({ type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartFocus: true, autoStartRest: true, runWhenClosed: o.on ?? true } }, 0)
    for (const text of ['legal: Report', 'legal: Dishes']) mac({ type: 'entry/capture', text }, 0)
    mac({ type: 'leisure/add', title: 'Hades' }, 0)
    mac({ type: 'desk/claim', name: 'mac' }, 0)
    mac(o.couch ? { type: 'desk/select', leisureId: s.leisure[0].id } : { type: 'desk/select', entryId: s.entries[0].id }, 0)
    mac({ type: 'desk/leave', at: T0 + 10 * MIN }, 10)
    return reduce({ ...sampleState(T0, () => `s${++n}`), segments: [], sittings: [] }, { type: 'sync/replace', state: JSON.parse(JSON.stringify(s)) }, phone(T0 + 12 * MIN)).state
  }
  const act = (s: MayorlyState, a: Action, min: number) => actOnPhone(s, a, 'iPhone', phone(T0 + min * MIN)).state
  const later = (s: MayorlyState, min: number) => reduce(s, { type: 'desk/tick' }, phone(T0 + min * MIN)).state
  const on = (s: MayorlyState, now: number) => Math.round(s.segments.filter((x) => x.kind !== 'rest').reduce((ms, x) => ms + (x.end ?? now) - x.start, 0) / MIN)
  const night = 9 * 60

  it('a line captured there starts no night of blocks: the next one still waits for somebody', () => {
    const lines: Action[] = [
      { type: 'entry/capture', text: 'Milk' },
      { type: 'leisure/add', title: 'A film' },
      { type: 'market/add', title: 'Shoes', price: 4 } as Action,
    ]
    for (const a of lines) for (const at of [14, 27]) {
      const s = later(act(pocketed(), a, at), night)
      expect(on(s, T0 + night * MIN), `${a.type} at ${at}`).toBe(25)
      expect(s.desk).toMatchObject({ status: 'ready', device: { id: 'phone-1' } })
    }
    // Nor does another one an hour later, nor a note on the very task.
    let s = act(pocketed(), lines[0], 14)
    s = act(s, { type: 'entry/note', id: s.entries.find((e) => e.title === 'Report')!.id, text: 'Ask about page 4' }, 20)
    s = act(s, { type: 'entry/capture', text: 'Bread' }, 74)
    expect(on(later(s, night), T0 + night * MIN)).toBe(25)
  })

  it('and the couch costs its one coin', () => {
    const s = later(act(pocketed({ couch: true }), { type: 'entry/capture', text: 'Milk' }, 14), night)
    expect(s.tokens.reduce((sum, t) => sum + t.amount, 0)).toBe(29)
  })

  it('but whoever does something with the desk there has it: started, cleared, taken over', () => {
    const s = pocketed()
    const id = (title: string) => s.entries.find((e) => e.title === title)!.id
    for (const a of [
      { type: 'desk/tick' }, { type: 'desk/select', entryId: id('Dishes') }, { type: 'entry/capture', text: 'legal: Call', start: true }, { type: 'entry/complete', id: id('Report') },
    ] as Action[]) {
      const then = act(s, a, 14)
      expect(then.desk.away, a.type).toBeUndefined()
      expect(later(then, 60).desk.status, a.type).toBe('running')
      expect(on(later(then, 90), T0 + 90 * MIN), a.type).toBeGreaterThan(60)
    }
  })

  it('and a desk that computer paused stays paused', () => {
    const s = act(pocketed({ on: false }), { type: 'entry/capture', text: 'Milk' }, 14)
    expect(s.desk).toMatchObject({ status: 'paused' })
    expect(on(later(s, night), T0 + HOUR)).toBe(10)
  })
})
