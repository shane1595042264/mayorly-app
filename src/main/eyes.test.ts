import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import type { Engine } from './engine'

// The eye break's shell (eyes.ts) against the real reducer: when it starts the reader, when the screens
// go black, and what happens where nobody can say whether you are in a call.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))

const { eyeRule } = await import('./eyes')
const MIN = 60_000

function setup(eyes: object = { on: true }, focusMin = 50) {
  let n = 0
  const newId = () => `id${++n}`
  let state: MayorlyState = sampleState(Date.now(), newId)
  const act = (a: Action) => (state = reduce(state, a, { now: Date.now(), newId, random: () => 0.5, device: 'here' }).state)
  act({ type: 'settings/update', patch: { focusMin, eyes: { when: 'focus', everyScreen: true, on: false, skipped: 'full', ...eyes } } })
  act({ type: 'desk/claim', name: 'Here' })
  act({ type: 'entry/capture', text: 'LGL a long read', start: true })
  const at0 = Date.now()
  const at = () => Math.round((Date.now() - at0) / 1000)
  const shell = { open: false, hold: null as string | null, why: null as string | null, blind: false, idle: 3000, wanted: false }
  const screens: [number, string][] = []
  const notices: string[] = []
  const rings: [number, number, string][] = []
  const rule = eyeRule({
    engine: { get state() { return state } } as unknown as Engine,
    device: 'here',
    say: (x) => notices.push(x.text),
    hold: () => shell.hold,
    open: () => shell.open,
    idle: () => shell.idle,
    busy: { want: (on) => (shell.wanted = !!on), why: () => shell.why, calls: () => [], ask: async () => [], blind: () => shell.blind, stop: () => (shell.wanted = false) },
    ring: (r) => rings.push([at(), r ? Math.round(r.full * 100) : -1, !r ? 'off' : r.rate > 0 ? 'fills' : r.rate < 0 ? 'drains' : 'stands']),
    covers: {
      warm: () => screens.push([at(), 'warm']),
      show: (e, every) => screens.push([at(), `black ${Math.round((e.until - Date.now()) / 1000)}s${every ? ' everywhere' : ''}${e.sound ? ' with sound' : ''}`]),
      hide: (done) => screens.push([at(), done ? 'over' : 'gone']),
      escape: () => {},
      close: () => screens.push([at(), 'closed']),
    },
  })
  rule.start()
  return { rule, act, shell, screens, notices, rings, at }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.UTC(2026, 11, 22, 15))
  said.log.length = 0
})
afterEach(() => vi.useRealTimers())

describe('the eye break on a computer', () => {
  it('says so, goes black at the pause, and comes back 20 seconds later', () => {
    const w = setup()
    vi.advanceTimersByTime(19 * MIN)
    expect(w.shell.wanted).toBe(false)
    vi.advanceTimersByTime(30_000)
    expect(w.shell.wanted).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(w.notices).toEqual(['Eye break at your next pause'])
    expect(w.screens).toEqual([[1200, 'warm'], [1205, 'black 20s everywhere with sound'], [1225, 'over']])
    expect(w.rule.up()).toBe(false)
    expect(w.shell.wanted).toBe(false)
  })

  it('does nothing at all while it is off', () => {
    const w = setup({ on: false })
    vi.advanceTimersByTime(45 * MIN)
    expect([w.screens, w.notices, w.shell.wanted]).toEqual([[], [], false])
  })

  it('waits while you are in a call, and while the reader has not said yet', () => {
    const w = setup()
    w.shell.why = 'checking'
    vi.advanceTimersByTime(22 * MIN)
    w.shell.why = 'a call'
    vi.advanceTimersByTime(8 * MIN)
    expect(w.screens).toEqual([])
    w.shell.why = null
    vi.advanceTimersByTime(MIN)
    expect(w.screens.map(([, d]) => d)).toEqual(['warm', 'black 20s everywhere with sound', 'over'])
  })

  it('never blacks out the screen where nothing can say whether you are in a call: the pet says it is time', () => {
    const w = setup()
    w.shell.why = 'checking'
    w.shell.blind = true
    vi.advanceTimersByTime(41 * MIN)
    expect(w.screens).toEqual([])
    expect(w.notices).toEqual(['Eye break: look far away for 20 seconds', 'Eye break: look far away for 20 seconds'])
  })

  it('there the ring fills while you look away, and with a hold on it stays empty and nothing is said', () => {
    const w = setup()
    w.shell.why = 'checking'
    w.shell.blind = true
    const full = () => Math.round(w.rule.ring()!.full * 100)
    vi.advanceTimersByTime(20 * MIN)
    const seen = [full()]
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(5000)
      seen.push(full())
    }
    expect([seen, w.notices.length]).toEqual([[0, 25, 50, 75, 100], 1])
    // The next is 20 minutes from there, but in gaming mode.
    w.shell.hold = 'gaming mode'
    vi.advanceTimersByTime(25 * MIN)
    expect([full(), w.notices.length]).toEqual([0, 1])
    w.shell.hold = null
    vi.advanceTimersByTime(10_000)
    expect([full(), w.notices.length, w.screens]).toEqual([50, 2, []])
  })

  it('Skip ends it, and the next is 20 minutes from there', () => {
    const w = setup()
    vi.advanceTimersByTime(1210_000)
    expect(w.rule.up()).toBe(true)
    w.rule.skip()
    expect(w.rule.up()).toBe(false)
    expect(w.screens.at(-1)).toEqual([1210, 'gone'])
    vi.advanceTimersByTime(19 * MIN)
    expect(w.screens).toHaveLength(3)
    vi.advanceTimersByTime(2 * MIN)
    expect(w.screens.slice(3).map(([, d]) => d)).toEqual(['warm', 'black 20s everywhere with sound', 'over'])
  })

  it('skipped may count in part: the next comes as much sooner as it was short', () => {
    const w = setup({ on: true, skipped: 'part' })
    vi.advanceTimersByTime(1210_000)
    w.rule.skip()
    expect(w.rings.at(-1)).toEqual([1210, 25, 'drains'])
    vi.advanceTimersByTime(5 * MIN + 6000)
    expect(w.screens.at(-1)).toEqual([1210 + 305, 'black 20s everywhere with sound'])
  })

  it('tells the ring round the tomato as its course changes, and takes it away with the setting', () => {
    const w = setup()
    vi.advanceTimersByTime(21 * MIN)
    w.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(4 * MIN)
    w.act({ type: 'desk/resume' })
    vi.advanceTimersByTime(MIN)
    expect(w.rings).toEqual([[1, 100, 'drains'], [1200, 0, 'drains'], [1205, 0, 'fills'], [1225, 100, 'drains'], [1261, 97, 'stands'], [1440, 100, 'stands'], [1501, 100, 'drains']])
    w.act({ type: 'settings/update', patch: { eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full' } } })
    vi.advanceTimersByTime(1000)
    expect([w.rings.at(-1)?.[2], w.rule.ring()]).toEqual(['off', null])
  })

  it('Try shows one with the setting off and the deck open, and only one', () => {
    const w = setup({ on: false, everyScreen: false })
    w.shell.open = true
    w.rule.now()
    w.rule.now()
    expect(w.rule.up()).toBe(true)
    vi.advanceTimersByTime(25_000)
    expect(w.screens).toEqual([[0, 'black 20s with sound'], [20, 'over']])
  })

  it('a lock ends it and starts the 20 minutes over; quitting takes the black with it', () => {
    const w = setup()
    vi.advanceTimersByTime(1210_000)
    w.rule.locked(true)
    vi.advanceTimersByTime(1000)
    expect(w.screens.at(-1)).toEqual([1211, 'gone'])
    w.rule.locked(false)
    w.rule.now()
    w.rule.stop()
    expect(w.screens.at(-1)?.[1]).toBe('closed')
    vi.advanceTimersByTime(30 * MIN)
    expect(w.screens.at(-1)?.[1]).toBe('closed')
  })

  it('says how it stands, and what a due break waits for', () => {
    const w = setup()
    vi.advanceTimersByTime(7 * MIN + 5000)
    expect(w.rule.says()).toBe('7 of 20 minutes.')
    w.shell.open = true
    vi.advanceTimersByTime(14 * MIN)
    expect(w.rule.says()).toBe('Due, and waiting: Mayorly is open.')
    w.shell.why = 'a call (us.zoom.xos is listening)'
    vi.advanceTimersByTime(1000)
    expect(w.rule.says()).toBe('Due, and waiting: a call (us.zoom.xos is listening).')
    w.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(1000)
    expect(w.rule.says()).toBe('20 of 20 minutes. Not counting now: no focus block is running here.')
    w.act({ type: 'settings/update', patch: { eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full' } } })
    expect(w.rule.says()).toBe('')
    expect(w.screens).toEqual([])
  })

  it('the sound follows Sound cues', () => {
    const w = setup()
    w.act({ type: 'settings/update', patch: { sound: false } })
    vi.advanceTimersByTime(1206_000)
    expect(w.screens.at(-1)?.[1]).toBe('black 20s everywhere')
  })
})
