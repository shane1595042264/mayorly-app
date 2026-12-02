import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onDeskId, reduce, sampleState, type Action, type Id, type MayorlyState } from '@core/index'
import type { Engine } from './engine'

// The stream rule's shell (streamwatch.ts) against a stand-in engine that runs the real reducer:
// an ad on the stream being watched moves the desk off it, however the break and the desk met.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))
vi.mock('./leaguewatch', () => ({ ownLeagueMatch: async () => false, ownLeagueMatchNow: () => false }))

const { streamRule } = await import('./streamwatch')

const T0 = Date.UTC(2026, 11, 2, 17, 0, 0)

/** The founder's desk: alpha (a task), Stream watch (a couch item whose rule watches a stream), coins to spend. */
function setup() {
  let n = 0
  const newId = () => `id${++n}`
  const ctx = () => ({ now: Date.now(), newId, random: () => 0.5, device: 'here' })
  let s: MayorlyState = sampleState(Date.now(), newId)
  s = { ...s, tokens: [...s.tokens, { id: 'seed', at: Date.now(), amount: 40, reason: 'tomato', sittingId: null } as never] }
  const step = (a: Action) => (s = reduce(s, a, ctx()).state)
  step({ type: 'entry/capture', text: 'legal: alpha', start: true })
  step({ type: 'leisure/add', title: 'Stream watch' })
  const stream = s.leisure.find((l) => l.title === 'Stream watch')!.id
  step({ type: 'entry/cue-add', id: stream, text: 'catilyn dies' })
  const alpha = s.entries.find((e) => e.title === 'alpha')!.id

  const onState = new Set<(st: MayorlyState) => void>()
  const onAct = new Set<(a: Action, changed: boolean) => void>()
  const run = (actions: Action[], action: Action) => {
    const before = engine.state
    for (const a of actions) engine.state = reduce(engine.state, a, ctx()).state
    for (const fn of onState) fn(engine.state)
    for (const fn of onAct) fn(action, engine.state !== before)
  }
  const engine = {
    state: s,
    deviceId: 'here',
    on: (fn: (st: MayorlyState) => void) => (onState.add(fn), () => onState.delete(fn)),
    onAction: (fn: (a: Action, changed: boolean) => void) => (onAct.add(fn), () => onAct.delete(fn)),
    dispatch: (a: Action) => run([a], a),
    act: (a: Action) => run([{ type: 'desk/claim', name: 'here' }, a], a),
  }
  const title = (id: Id | null) => engine.state.entries.find((e) => e.id === id)?.title ?? engine.state.leisure.find((l) => l.id === id)?.title ?? 'nothing'
  const notices: string[] = []
  const rule = streamRule({
    engine: engine as unknown as Engine,
    say: (x) => notices.push(x.text),
    send: () => {},
    statusChannel: 'status',
    title,
    auto: { at: 0 },
    traceFile: null,
    leagueHeld: () => false,
  })
  rule.start()
  /** One post from the eye on Thebausffs' Twitch tab. */
  const post = (o: Record<string, unknown> = {}) =>
    rule.onStream({ v: 1, eye: 2, eyeId: 'e1', kind: 'hello', tab: '7:0', site: 'twitch', title: 'Thebausffs - Twitch', category: 'League of Legends', visible: true, active: true, area: 50_000, live: true, focusAt: null, ad: false, ...o })
  /** Posts every `every` ms for `ms`, returning the replies. */
  const posts = (ms: number, o: Record<string, unknown> = {}, every = 1000) => {
    const out = []
    for (let t = 0; t < ms; t += every) {
      vi.advanceTimersByTime(every)
      out.push(post(o))
    }
    return out
  }
  const on = () => title(onDeskId(engine.state))
  return { engine, rule, post, posts, on, notices, stream, alpha, pick: (a: Action) => engine.act(a) }
}

const ad = { ad: true, adBy: 'label' }

describe('an ad on the stream being watched', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: T0 })
    said.log.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('moves you off Stream watch when you pick it while a break is already on (2026-12-02, Thebausffs)', () => {
    const d = setup()
    // The break began while the desk was on another task: nothing to move, and the log says why.
    d.posts(8000, ad)
    expect(d.on()).toBe('alpha')
    expect(said.log.some((l) => /ad on twitch \(label\): not switched, /.test(l))).toBe(true)
    // You pick Stream watch with the ad still on: off it again, muted.
    vi.advanceTimersByTime(3000)
    d.pick({ type: 'desk/select', leisureId: d.stream })
    expect(d.on()).toBe('Stream watch')
    const replies = d.posts(3000, ad)
    expect(d.on()).toBe('alpha')
    expect(said.log).toContain('[stream] ad on twitch (label): switched')
    expect(d.notices).toContain('Twitch ad: on alpha')
    expect(replies.some((r) => r.mute === true)).toBe(true)
    // Back on it yourself, in the same break: yours, and it stays.
    vi.advanceTimersByTime(3000)
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.posts(10_000, ad)
    expect(d.on()).toBe('Stream watch')
  })

  it('moves you off it on a pre-roll too', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    vi.advanceTimersByTime(3000)
    // A new load of the page: no video yet, then its pre-roll.
    d.post({ eyeId: 'e2', area: 0 })
    d.posts(3000, { eyeId: 'e2', ...ad })
    expect(d.on()).toBe('alpha')
  })

  it('waits an ad out where you are when you bring the stream to the front mid-ad, then goes onto Stream watch', () => {
    const d = setup()
    d.posts(5000)
    const first = d.post({ ...ad, focusAt: Date.now() })
    expect(d.on()).toBe('alpha')
    expect(d.notices).toContain('Twitch ad: staying on alpha')
    expect(first.mute).toBe(true)
    d.posts(20_000, ad)
    expect(d.on()).toBe('alpha')
    // The ad over, the stream still in front: onto its task, and heard again.
    const after = d.posts(5000)
    expect(d.on()).toBe('Stream watch')
    expect(d.notices).toContain('Twitch ad over: on Stream watch')
    expect(after.some((r) => r.mute === false)).toBe(true)
  })

  it('drops that wait when you pick a task yourself meanwhile', () => {
    const d = setup()
    d.posts(5000)
    d.post({ ...ad, focusAt: Date.now() })
    vi.advanceTimersByTime(3000)
    d.pick({ type: 'entry/capture', text: 'legal: beta', start: true })
    d.posts(20_000, ad)
    d.posts(5000)
    expect(d.on()).toBe('beta')
  })

  it('still switches once on a break that starts while you watch, and says when it is over', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.posts(10_000)
    d.posts(15_000, ad)
    expect(d.on()).toBe('alpha')
    expect(said.log.filter((l) => l === '[stream] ad on twitch (label): switched')).toHaveLength(1)
    d.posts(5000)
    expect(said.log).toContain('[stream] ad over on twitch')
    expect(d.notices).toContain('Twitch: the ad break is over')
  })
})
