import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onDeskId, reduce, sampleState, type Action, type Id, type MayorlyState } from '@core/index'
import type { Engine } from './engine'

// The stream rule's shell (streamwatch.ts) against a stand-in engine that runs the real reducer:
// an ad on the stream being watched moves the desk off it, however the break and the desk met.

const said = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./log', () => ({ log: { info: (...a: unknown[]) => said.log.push(a.join(' ')), warn: (...a: unknown[]) => said.log.push(a.join(' ')) } }))
vi.mock('./leaguewatch', () => ({ ownLeagueMatch: async () => false, ownLeagueMatchNow: () => false }))

const { streamRule } = await import('./streamwatch')
const { bellLine } = await import('./bellline')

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
  /** When a rule of the shell's last moved the desk by itself, as index.ts keeps it. */
  const auto = { at: 0 }
  const rule = streamRule({
    engine: engine as unknown as Engine,
    say: (x) => notices.push(x.text),
    send: () => {},
    statusChannel: 'status',
    title,
    auto,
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
  return { engine, rule, post, posts, on, notices, stream, alpha, auto, pick: (a: Action) => engine.act(a) }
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

  /** An act on the server's copy of this computer's desk, taken here by the next sync. */
  const synced = (d: ReturnType<typeof setup>, action: Action, asked: boolean, device = 'here') => {
    let n = 0
    const at = { now: Date.now(), newId: () => `far${++n}`, random: () => 0.5, device }
    const doc = [{ type: 'desk/claim', name: device, ...(asked ? { asked } : {}) }, { type: 'desk/tick' }, action].reduce((s, a) => reduce(s, a as Action, at).state, d.engine.state)
    d.engine.dispatch({ type: 'sync/merge', state: JSON.parse(JSON.stringify(doc)), syncedAt: T0, base: null, agent: asked ? 'Claude' : undefined, computer: true } as Action)
  }

  it('lets you back mid-break when you ask an AI agent for it, as when you pick it yourself', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.posts(10_000)
    d.posts(6000, ad)
    expect(d.on()).toBe('alpha')
    synced(d, { type: 'desk/select', leisureId: d.stream }, true)
    expect(d.on()).toBe('Stream watch')
    d.posts(8000, ad)
    expect(d.on()).toBe('Stream watch')
  })

  it('and sends you off again when only a prompt had brought it back', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.posts(10_000)
    d.posts(6000, ad)
    d.auto.at = Date.now()
    d.engine.dispatch({ type: 'desk/switch', prompt: 'claude' })
    expect(d.on()).toBe('Stream watch')
    d.posts(3000, ad)
    expect(d.on()).toBe('alpha')
  })
})

describe('YouTube TV', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T0 }))
  afterEach(() => void vi.useRealTimers())
  const TV = { site: 'youtubetv', title: 'Home - YouTube TV', category: null, live: false }

  it('goes quiet as the desk leaves the couch for a task, whatever the couch item is called, and is heard again back on it', () => {
    const d = setup()
    d.pick({ type: 'leisure/add', title: 'Football' })
    const football = d.engine.state.leisure.find((l) => l.title === 'Football')!.id
    d.pick({ type: 'desk/select', leisureId: football } as Action)
    expect(d.on()).toBe('Football')
    expect(d.posts(5000, TV).every((r) => !r.armed && r.mute === undefined)).toBe(true)
    d.pick({ type: 'desk/select', entryId: d.alpha } as Action)
    expect(d.posts(3000, TV).map((r) => r.mute)).toEqual([true, undefined, undefined])
    d.pick({ type: 'desk/select', leisureId: football } as Action)
    expect([...d.posts(1000, { ...TV, held: true }), ...d.posts(2000, TV)].map((r) => r.mute)).toEqual([false, undefined, undefined])
  })

  it('is no stream: nothing of it switches the desk, not even an ad, and a Twitch tab is not muted for it', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream } as Action)
    d.posts(4000, { ...TV, ad: true, adBy: 'player', focusAt: Date.now() })
    expect(d.on()).toBe('Stream watch')
    d.pick({ type: 'leisure/add', title: 'Football' })
    d.pick({ type: 'desk/select', leisureId: d.engine.state.leisure.find((l) => l.title === 'Football')!.id } as Action)
    d.posts(3000)
    d.pick({ type: 'desk/select', entryId: d.alpha } as Action)
    expect(d.posts(3000).some((r) => r.mute === true)).toBe(false)
  })
})

describe('sound replies after a delayed page or restart', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T0 }))
  afterEach(() => void (vi.clearAllTimers(), vi.useRealTimers()))
  const plain = { category: 'Just Chatting', eye: 3, since: T0 - 1000, plays: T0 - 1000 }
  /** As the store's 1.18.0 says it, which does not tell since when something plays. */
  const before = { category: 'Just Chatting', eye: 3, since: T0 - 1000 }

  it.each([[3, 2000], [2, 30_000]])('keeps a pending mute long enough for eye %i delayed by %i ms', (eye, wait) => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post({ ...plain, eye })
    d.pick({ type: 'desk/select', entryId: d.alpha })
    vi.advanceTimersByTime(wait)
    expect(d.post({ ...plain, eye }).mute).toBe(true)
  })

  it('recovers a pending mute after a thirty second restart', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    vi.advanceTimersByTime(2000)
    d.pick({ type: 'desk/select', entryId: d.alpha })
    d.rule.stop()
    vi.advanceTimersByTime(30_000)
    d.rule.start()
    expect(d.post(plain).mute).toBe(true)
  })

  it('respects a sound change after departure on a page first heard later', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    vi.advanceTimersByTime(2000)
    d.pick({ type: 'desk/select', entryId: d.alpha })
    const left = Date.now()
    vi.advanceTimersByTime(1000)
    expect(d.post({ ...plain, soundAt: left + 100 }).mute).toBeUndefined()
    expect(d.post({ ...plain, tab: 'earlier', soundAt: left - 100 }).mute).toBe(true)
  })

  it('restores television ownership from before a restart on a couch item, but not beside the stream', () => {
    const d = setup()
    d.pick({ type: 'leisure/add', title: 'Football' })
    const tv = { ...plain, site: 'youtubetv', live: false, held: true, silent: true }
    d.pick({ type: 'desk/select', leisureId: d.stream })
    expect(d.post(tv).mute).toBeUndefined()
    d.pick({ type: 'desk/select', leisureId: d.engine.state.leisure.find((l) => l.title === 'Football')!.id })
    expect(d.post(tv).mute).toBe(false)
  })

  it('tells the 1.18.0 of the store a second after the switch, and every other page at once', () => {
    // That one took a key pressed in its page just before, as Option+Q is, for the person's hand on its sound, and then kept
    // the stream silent as they came back.
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post(before)
    d.post({ ...plain, tab: 'new' })
    d.pick({ type: 'desk/select', entryId: d.alpha })
    expect([d.post(before).mute, d.post({ ...plain, tab: 'new' }).mute]).toEqual([undefined, true])
    vi.advanceTimersByTime(1000)
    expect(d.post(before).mute).toBeUndefined()
    vi.advanceTimersByTime(200)
    expect(d.post(before).mute).toBe(true)
  })

  it('has a page older than the bell go quiet again where it was loaded anew, and not one whose sound was given back by hand', () => {
    const d = setup()
    const old = { category: 'Just Chatting', eye: 2 }
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post(old)
    d.pick({ type: 'desk/select', entryId: d.alpha })
    expect(d.post(old).mute).toBe(true)
    d.post({ ...old, held: true })
    expect(d.post({ ...old, eyeId: 'e2' }).mute).toBe(true)
    d.post({ ...old, eyeId: 'e2', held: true })
    // Given its sound by hand: it says that it holds no mute any more, and then it is loaded anew.
    d.post({ ...old, eyeId: 'e2' })
    expect(d.post({ ...old, eyeId: 'e3' }).mute).toBeUndefined()
    // Another site in the same tab is no page loaded anew.
    d.post({ ...old, eyeId: 'e3', held: true })
    expect(d.post({ ...old, eyeId: 'e4', site: 'youtube', live: false }).mute).toBeUndefined()
  })

  it('restores every unknown held page after a restart, including a hidden secondary stream', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    expect(d.post({ ...plain, held: true, silent: true }).mute).toBe(false)
    expect(d.post({ ...plain, tab: 'second', visible: false, active: false, held: true, silent: true }).mute).toBe(false)
  })

  it('gives sound back when muting is turned off while the desk remains away', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post(plain)
    d.pick({ type: 'desk/select', entryId: d.alpha })
    expect(d.post(plain).mute).toBe(true)
    d.pick({ type: 'settings/update', patch: { autoSwitch: { ...d.engine.state.settings.autoSwitch, streamMute: false } } })
    expect(d.post({ ...plain, held: true, silent: true }).mute).toBe(false)
  })

  it('remembers the exact task for every muted page even when another page wins selection', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post(plain)
    d.post({ ...plain, tab: 'second', visible: false, active: false })
    d.pick({ type: 'desk/select', entryId: d.alpha })
    expect(d.post(plain).mute).toBe(true)
    expect(d.post({ ...plain, tab: 'second', visible: false, active: false }).mute).toBe(true)
    d.pick({ type: 'desk/select', leisureId: d.stream })
    expect(d.post({ ...plain, tab: 'second', visible: false, active: false, held: true, silent: true }).mute).toBe(false)
  })

  it('cancels a mute still waiting when the desk returns before the next post', () => {
    const d = setup()
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.post(plain)
    d.pick({ type: 'desk/select', entryId: d.alpha })
    d.pick({ type: 'desk/select', leisureId: d.stream })
    expect(d.post(plain).mute).not.toBe(true)
  })

  it('keeps an ad quiet when an automatic return chooses another watched task', () => {
    const d = setup()
    d.pick({ type: 'leisure/add', title: 'Evening stream' })
    const other = d.engine.state.leisure.find((l) => l.title === 'Evening stream')!.id
    d.pick({ type: 'entry/watch', id: other, watch: true })
    d.pick({ type: 'desk/select', leisureId: d.stream })
    d.posts(5000, plain)
    expect(d.post({ ...plain, ...ad }).mute).toBe(true)
    d.post({ ...plain, ...ad, held: true, silent: true })
    d.auto.at = Date.now()
    d.engine.dispatch({ type: 'desk/select', leisureId: other })
    // The ad player reset its video while the automatic return was taking place.
    expect(d.post({ ...plain, ...ad, held: true, silent: false }).mute).toBe(true)
  })
})

describe('the bell held for stream pages', () => {
  beforeEach(() => void vi.useFakeTimers({ now: T0 }))
  afterEach(() => void (vi.clearAllTimers(), vi.useRealTimers()))

  it('keeps later questions waiting when an earlier one times out', () => {
    const bell = bellLine(1000, 4)
    const first = vi.fn()
    const second = vi.fn()
    bell.ask(4, first)
    vi.advanceTimersByTime(500)
    bell.ask(4, second)
    vi.advanceTimersByTime(500)
    expect(first).toHaveBeenCalledExactlyOnceWith({ n: 4 })
    expect(second).not.toHaveBeenCalled()
    bell.ring()
    expect(second).toHaveBeenCalledExactlyOnceWith({ n: 5 })
    vi.advanceTimersByTime(1000)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('drops disconnected questions without replying later', () => {
    const bell = bellLine(1000, 4)
    const answer = vi.fn()
    bell.ask(4, answer)()
    bell.ring()
    vi.advanceTimersByTime(2000)
    expect(answer).not.toHaveBeenCalled()
  })

  it('releases a quiet question at the agreed timeout', () => {
    const bell = bellLine(1000, 4)
    const answer = vi.fn()
    bell.ask(4, answer)
    vi.advanceTimersByTime(999)
    expect(answer).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(answer).toHaveBeenCalledExactlyOnceWith({ n: 4 })
  })

  it('answers an old count immediately after the app has restarted', () => {
    let known = 0
    bellLine().ask(null, (r) => (known = r.n))
    vi.advanceTimersByTime(1000)
    const answer = vi.fn()
    bellLine().ask(known, answer)
    expect(answer).toHaveBeenCalledExactlyOnceWith({ n: Date.now() })
  })
})
