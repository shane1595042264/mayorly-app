import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountCopy, ASKERS, reduce, sampleState, unheld, type Action, type MayorlyState, type VoiceSettings } from '@core/index'
import type { VoiceBoard, VoiceLight, VoiceStatus } from '../../shared/bridge'
import { CROWDED, forUs, LIKELY, LINE } from '../../shared/gate'
import { stepsOf, type Room as Told, type Step } from '../../shared/meaning'
import { Engine } from '../engine'
import type { Piece } from '../speak'
import type { Store } from '../store'
import { voiceService, type VoiceDeps } from './service'
import type { Learned } from './floor'
import { likeness, voiceprint, type Voiceprint } from './speaker'
import type { FromEar, FromMic, Heard, MicWant, ToEar, ToMic } from './wire'
import { withNames } from '../../shared/ai/round'

// Voice on a computer, with stand-ins for the microphone, the models and the system: when it listens and when it
// does not, whose words count, and what is shown for them.

const T0 = Date.parse('2026-12-23T15:00:00Z')
const SEC = 1000
const MIN = 60 * SEC
let n = 0
const stops: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
})

/** One person's voice, as the speaker model gives it. */
const person = (seed: number) => Array.from({ length: 32 }, (_, i) => Math.sin(seed * 100 + i * (seed + 1)))
const ME = person(1)
const TV = person(2)

function room(o: { linux?: boolean; voice?: Partial<VoiceSettings>; access?: 'granted' | 'unasked' | 'refused'; have?: boolean; unable?: string; print?: Voiceprint; knows?: Record<string, Learned>; asleep?: boolean; id?: string; from?: MayorlyState; clerk?: number; callsStart?: number; seed?: (run: (a: Action, device?: string) => void) => void } = {}) {
  let s: MayorlyState = o.from ?? { ...sampleState(T0 - 60 * MIN, () => `s${++n}`), entries: [], leisure: [], segments: [], sittings: [], supersets: [] }
  const run = (a: Action, device = o.id ?? 'mac') => (s = reduce(s, a, { now: T0 - 60 * MIN, newId: () => `n${++n}`, random: () => 0.5, device }).state)
  if (!o.from) for (const text of ['legal: Report', 'legal: Dishes', "legal: Baldur's Gate 3", "legal: Baldur's Gate stream"]) run({ type: 'entry/capture', text })
  o.seed?.(run)
  // Without a sound, as most of this is about what it hears.
  run({ type: 'settings/update', patch: { voice: { ...s.settings.voice, on: true, talk: false, ...o.voice } } })
  s = { ...s, settings: { ...s.settings, voice: { ...s.settings.voice, on: o.voice?.on ?? true } } }
  const store = { load: () => ({ state: s, lastBeat: null }), save: () => {}, flush: () => true, backup: () => {} } as unknown as Store
  const engine = new Engine(store, { id: o.id ?? 'mac', name: 'MacBook' })
  const w = {
    engine,
    access: o.access ?? 'granted', answer: true, asks: 0, opens: 0,
    have: o.have ?? true, fetches: 0, wrong: 0, land: null as null | ((err?: Error) => void), progress: null as null | ((p: number) => void),
    posted: [] as ToEar[], wanted: [] as MicWant[], runs: 0, stopped: 0,
    ear: null as null | ((m: FromEar | { type: 'gone'; why: string }) => void), mic: null as null | ((m: FromMic) => void),
    idle: 0, battery: false, calls: [] as string[] | null, callsWanted: false as boolean | 'asked' | 'closely', plays: [] as string[] | null, callsFrom: Date.now() + (o.callsStart ?? 0), awake: false, online: true,
    said: [] as string[], boards: [] as (VoiceBoard | null)[], lights: [] as VoiceLight[], captured: [] as string[],
    talk: [] as ToMic[], made: [] as string[], speaks: null as { name: string; plain: boolean } | null, readied: [] as boolean[], sound: async (_t: string): Promise<Piece | null> => ({ rate: 16_000, sound: new Int16Array(16_000) }), free: true,
    pick: async (): Promise<number | null> => null, none: false,
    reader: null as string | null, limited: false, rooms: [] as Told[], read: async (_r: Told): Promise<{ steps: Step[]; model: string; ms: number } | null> => null,
    /** What an AI answers to a longer request, and what it was asked; words for its makers, and why they did not go. */
    longer: async (_prompt: string): Promise<string | null> => null, prompts: [] as string[], letters: [] as string[], letter: null as string | null, post: 0,
    /** Ask AI, and shortcuts of their own. */
    asked89: [] as [string, string | null][], names: false, to: [] as (string | undefined)[], window: null as number | null, does: [] as string[], reads: [] as boolean[], pressed: [] as string[][], cannot: null as string | null,
    moments: [] as string[], big: false, logged: [] as string[], learned: [] as [string, number][], kept: undefined as Voiceprint | null | undefined, status: null as VoiceStatus | null, dropped: 0, grace: null as string | null, flushes: 0, pokes: 0, slept: [] as boolean[], sent: () => {}, asked: () => {},
  }
  const deps: VoiceDeps = {
    linux: o.linux,
    engine,
    moment: (m) => (w.moments.push(m), w.big),
    ears: {
      start: (on) => void (w.runs++, (w.ear = on)),
      post: (m) => {
        w.posted.push(m)
        // Nobody is speaking: it may.
        if (m.type === 'turn' && w.free) w.ear?.({ type: 'turn' })
      },
      talk: (m) => void w.talk.push(m),
      open: (want, on) => {
        w.wanted.push(want)
        w.mic = on
        if (w.none) setTimeout(() => on({ type: 'failed', name: 'NotFoundError', why: '' }), 5)
      },
      stop: () => void (w.stopped++, (w.ear = w.mic = null)),
    },
    unable: () => o.unable ?? null,
    access: { now: () => w.access, ask: async () => (w.asks++, (w.access = w.answer ? 'granted' : 'refused'), w.answer), open: () => void w.opens++ },
    models: {
      have: () => w.have,
      some: () => w.have || w.fetches > 0,
      fetch: (progress, signal) => new Promise((yes, no) => {
        w.fetches++
        w.progress = progress
        w.land = (err) => (err ? no(err) : ((w.have = true), yes()))
        signal.addEventListener('abort', () => no(signal.reason))
      }),
      check: async () => (w.wrong && (w.have = false), w.wrong),
      drop: () => void w.dropped++,
    },
    print: { load: () => o.print ?? null, save: (p) => void (w.kept = p) },
    rooms: { load: (mic, out) => o.knows?.[`${mic} > ${out}`] ?? null, save: (mic, out, l) => void w.learned.push([`${mic} > ${out}`, l.left.windows]) },
    asleep: { load: () => !!o.asleep, save: (on) => void w.slept.push(on) },
    idle: () => w.idle, battery: () => w.battery,
    calls: {
      want: (on) => void (w.callsWanted = on), why: () => null, calls: () => w.calls, blind: () => false, stop: () => {},
      // Once it is there it answers at once.
      ask: async (within = 500) => {
        const wait = w.callsFrom - Date.now()
        if (wait > 0) await new Promise((done) => setTimeout(done, Math.min(wait, within)))
        return wait > within ? null : w.calls
      },
      hears: async () => w.plays,
    },
    awake: (on) => void (w.awake = on),
    capture: (line, landed) => {
      w.captured.push(line)
      const lands = () => {
        engine.act({ type: 'entry/capture', text: line })
        landed([{ type: 'entry/delete', id: engine.state.entries.at(-1)!.id }])
      }
      if (o.clerk) setTimeout(lands, o.clerk)
      else lands()
    },
    pickTask: () => w.pick(),
    readers: () => ({ names: w.reader ? [w.reader] : [], limited: w.limited }), presses: () => true, understand: async (r) => (w.rooms.push(r), w.read(r)),
    more: async (q, read) => {
      w.prompts.push(q.prompt)
      const at = Date.now()
      const text = await w.longer(q.prompt)
      const answer = text === null ? null : read(text)
      return answer === null ? null : { answer, model: 'claude-haiku-5-5', ms: Date.now() - at }
    },
    answers: { ask: (x, or, to) => void (w.asked89.push([x, or]), w.to.push(to), (w.window = Date.now())), at: () => w.window, does: (what) => (w.does.push(what), what === 'close' ? ((w.window = null), null) : what === 'copy' ? 'Copied the answer' : service.read(['About 8 minutes.', 'It varies.'])), said: (on) => void (w.reads.push(on), (w.window &&= Date.now())) },
    words: (own) => (w.names ? withNames(own, ASKERS, (id) => id !== 'gemini') : [...own]),
    press: async (t, x) => (w.pressed.push([t.keys, x]), w.cannot),
    tellMakers: async (text) => {
      if (w.post) await new Promise((done) => setTimeout(done, w.post))
      return w.letter ?? (w.letters.push(text), null)
    },
    grace: () => w.grace, online: () => w.online, flush: () => (w.flushes++, w.sent()), poke: () => (w.pokes++, w.asked()),
    ownSoundFree: false,
    speaker: { ready: (on) => void w.readied.push(on), say: (t) => (w.made.push(t), w.sound(t)), voice: () => w.speaks },
    say: (t) => void w.said.push(t), board: (b) => void w.boards.push(b), light: (l) => void w.lights.push(l), status: (x) => void (w.status = x),
    log: { info: (...a) => void w.logged.push(a.join(' ')), warn: (...a) => void w.logged.push(a.join(' ')) },
  }
  const service = voiceService(deps)
  engine.start()
  service.start()
  stops.push(() => (service.stop(), engine.stop()))
  const title = () => engine.state.entries.find((e) => e.id === engine.state.desk.block?.entryId)?.title ?? null
  const set = (patch: Partial<VoiceSettings>) => engine.dispatch({ type: 'settings/update', patch: { voice: { ...engine.state.settings.voice, ...patch } } })
  return {
    ...w, w, service, title, set, engine,
    /** Its models loaded and its microphone open. */
    up() {
      w.ear?.({ type: 'ready', ms: 900 })
      w.mic?.({ type: 'open', mic: 'MacBook Pro Microphone', out: 'MacBook Pro Speakers' })
    },
    /** Its page: the piece that begins, and that it is over. */
    says: (i: number) => w.mic?.({ type: 'says', id: w.talk.at(-1)!.id, i }),
    async done(cut = false) {
      w.mic?.({ type: 'said', id: w.talk.at(-1)!.id, cut })
      await vi.advanceTimersByTimeAsync(0)
    },
    /** Somebody speaks into it, so many ms after it began. */
    async cuts(ms = 900) {
      w.ear?.({ type: 'over', ms })
      w.mic?.({ type: 'said', id: w.talk.at(-1)!.id, cut: true })
      await vi.advanceTimersByTimeAsync(0)
    },
    /** What it says out loud from its last beginning on, and which of the pieces that were to be said. */
    aloud: () => {
      const from = w.talk.findLastIndex((m) => m.type === 'talk')
      const now = w.talk.slice(Math.max(0, from))
      return { pieces: now.flatMap((m) => (m.type === 'piece' ? [m.i] : [])), all: now.some((m) => m.type === 'last'), hushed: now.some((m) => m.type === 'hush'), times: w.talk.filter((m) => m.type === 'talk').length }
    },
    async hear(text: string, more: Partial<Heard> = {}) {
      w.ear?.({ type: 'heard', text, plain: text, sure: 0.95, strain: 0, bent: 0, loud: -40, ms: 900, quiet: 4000, who: ME, lag: 340, ...more })
      await vi.advanceTimersByTimeAsync(0)
    },
  }
}
type Room = ReturnType<typeof room>
const listening = (o: Parameters<typeof room>[0] = {}) => {
  const r = room(o)
  r.up()
  expect(r.service.status().phase).toBe('on')
  return r
}
const start = (r: Room, title: string) => r.engine.act({ type: 'desk/select', entryId: r.engine.state.entries.find((e) => e.title === title)!.id, ledgerId: null })
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('when it listens', () => {
  it('off, it starts nothing and asks nothing', async () => {
    const r = room({ voice: { on: false }, access: 'unasked', have: false })
    await pass(MIN)
    expect([r.w.runs, r.w.asks, r.w.fetches, r.service.status().phase]).toEqual([0, 0, 0, 'off'])
  })

  it('turned on by somebody here: the system is asked, the models come, it listens and says so', async () => {
    const r = room({ voice: { on: false }, access: 'unasked', have: false })
    r.set({ on: true })
    await pass(0)
    expect(r.w.asks).toBe(1)
    expect(r.service.status().phase).toBe('fetching')
    r.w.progress!(0.4)
    expect(r.w.status).toMatchObject({ phase: 'fetching', part: 0.4 })
    r.w.land!()
    await pass(0)
    expect(r.service.status().phase).toBe('starting')
    r.up()
    expect(r.service.status()).toMatchObject({ phase: 'on', mic: 'MacBook Pro Microphone' })
    expect(r.w.said).toEqual(['Voice listens: say switch, or switch to a task'])
  })

  it('found on at launch it never asks the system by itself, and says in Settings what it waits for', async () => {
    const r = room({ access: 'unasked' })
    await pass(10 * MIN)
    expect([r.w.asks, r.w.runs, r.service.status().phase]).toEqual([0, 0, 'unasked'])
    r.service.retry()
    await pass(0)
    expect([r.w.asks, r.w.runs]).toEqual([1, 1])
  })

  it('refused, it opens the system\'s own page, and starts once it is allowed there', async () => {
    const r = room({ voice: { on: false }, access: 'unasked' })
    r.w.answer = false
    r.set({ on: true })
    await pass(0)
    expect(r.service.status().phase).toBe('refused')
    expect(r.service.light().deaf).toContain('microphone')
    r.service.retry()
    expect([r.w.opens, r.w.asks]).toEqual([1, 1])
    r.w.access = 'granted'
    r.service.watch(true)
    expect(r.w.runs).toBe(1)
  })

  it('stopped as Mayorly goes down, it is not started again by whatever still changes', async () => {
    const r = listening()
    const runs = r.w.runs
    expect(runs).toBeGreaterThan(0)
    r.service.stop()
    r.set({ gaming: true })
    r.service.look()
    await pass(3 * MIN)
    expect([r.w.runs, r.service.status().phase]).toEqual([runs, 'off'])
  })

  it('locked, on its battery, in a call or in a game it stops, each only if it is to, and goes on after', async () => {
    const r = listening({ voice: { offOnBattery: true, offInCalls: true, gaming: false } })
    const rests = async (on: () => void, off: () => void, why: RegExp) => {
      on()
      await pass(6 * SEC)
      expect(r.service.status()).toMatchObject({ phase: 'resting', why: expect.stringMatching(why) })
      expect(r.w.ear).toBeNull()
      off()
      await pass(6 * SEC)
      expect(r.service.status().phase).toBe('starting')
      r.up()
      expect(r.service.status().phase).toBe('on')
    }
    await rests(() => (r.w.battery = true), () => (r.w.battery = false), /battery/)
    await rests(() => (r.w.calls = ['us.zoom.xos']), () => (r.w.calls = []), /call/)
    await rests(() => r.engine.dispatch({ type: 'settings/update', patch: { gaming: true } }), () => r.engine.dispatch({ type: 'settings/update', patch: { gaming: false } }), /gaming/)
    await rests(() => r.engine.leave('locked'), () => r.engine.back('locked'), /locked/)
    // Not one of them by itself, as it comes: the most eager.
    const eager = listening()
    eager.w.battery = true
    eager.w.calls = ['us.zoom.xos']
    eager.engine.dispatch({ type: 'settings/update', patch: { gaming: true } })
    await pass(6 * SEC)
    expect(eager.service.status().phase).toBe('on')
    // It is looked at who plays something, and no more once that is nothing to it.
    expect(eager.w.callsWanted).toBe('closely')
    eager.set({ playing: 'listen' })
    await pass(6 * SEC)
    expect(eager.w.callsWanted).toBe(false)
  })

  it('a microphone that never opens is given up, one that fails is tried again, and so is a process that fell over', async () => {
    const r = room()
    r.w.ear!({ type: 'ready', ms: 900 })
    await pass(16 * SEC)
    expect(r.service.status()).toMatchObject({ phase: 'failed', why: 'the microphone did not open' })
    await pass(66 * SEC)
    expect(r.w.runs).toBe(2)
    r.w.ear!({ type: 'ready', ms: 900 })
    r.w.mic!({ type: 'failed', name: 'NotFoundError', why: '' })
    expect(r.service.status()).toMatchObject({ phase: 'failed', why: 'there is no microphone' })
    // Asked again every so often, with nothing loaded anew, and at once by its own page when one is plugged in.
    const asked = r.w.wanted.length
    await pass(36 * SEC)
    expect([r.w.runs, r.w.wanted.length]).toEqual([2, asked + 1])
    r.w.mic!({ type: 'open', mic: 'Desk mic', out: '' })
    expect(r.service.status()).toMatchObject({ phase: 'on', mic: 'Desk mic' })
    for (let i = 0; i < 3; i++) {
      r.w.ear!({ type: 'gone', why: 'code 9' })
      await pass(7 * SEC)
      r.up()
      expect(r.service.status().phase).toBe('on')
    }
    r.w.ear!({ type: 'gone', why: 'code 9' })
    const runs = r.w.runs
    await pass(10 * MIN)
    expect(r.w.runs).toBe(runs)
    r.service.retry()
    await pass(0)
    expect(r.w.runs).toBe(runs + 1)
  })

  it('hours with no microphone load its models once, and it hears the moment there is one', async () => {
    const r = room()
    r.w.none = true
    r.w.ear!({ type: 'ready', ms: 900 })
    await pass(5 * 60 * MIN)
    expect(r.w.runs).toBe(1)
    expect(r.w.logged.filter((x) => x.includes('no microphone'))).toHaveLength(1)
    r.w.none = false
    expect(r.service.light().deaf).toBe('Voice is not listening: there is no microphone')
    // Another one is picked in Settings meanwhile, which counts at once.
    const asked = r.w.wanted.length
    r.set({ mic: 'Desk mic' })
    expect(r.w.wanted.slice(asked)).toEqual([{ mic: 'Desk mic', ownSound: false }])
    r.w.mic!({ type: 'open', mic: 'Desk mic', out: '' })
    await r.hear('switch to the dishes')
    expect(r.title()).toBe('Dishes')
    expect(r.service.light().deaf).toBeNull()
  })

  it('one unplugged and never followed by another, or models that never load, are given up and said so', async () => {
    const r = listening()
    r.w.mic!({ type: 'lost' })
    expect(r.service.status()).toMatchObject({ phase: 'on', mic: null })
    await pass(16 * SEC)
    expect(r.service.light().deaf).toBe('Voice is not listening: the microphone did not open')
    const slow = room()
    await pass(119 * SEC)
    expect(slow.service.status().phase).toBe('starting')
    await pass(2 * SEC)
    expect(slow.service.light().deaf).toBe('Voice is not listening: its models did not load in two minutes')
  })

  it('tries again the moment somebody is back, and says what is in the way now, not what was', async () => {
    const r = room()
    r.w.ear!({ type: 'broken', why: 'no memory' })
    expect(r.service.status().phase).toBe('failed')
    r.engine.leave('locked')
    await pass(6 * SEC)
    expect(r.service.status()).toMatchObject({ phase: 'resting', why: 'the screen is locked' })
    r.engine.back('locked')
    await pass(0)
    expect(r.service.status().phase).toBe('starting')
    r.w.ear!({ type: 'broken', why: 'no memory' })
    expect(r.service.light().deaf).toContain('its models did not load')
  })

  it('a download that broke off goes on after a quarter of a minute, then a minute, then every five', async () => {
    const r = room({ have: false })
    expect(r.w.fetches).toBe(1)
    const breaks = async () => {
      r.w.land!(new Error('fetch failed'))
      await pass(0)
      expect(r.service.status()).toMatchObject({ phase: 'failed', why: 'its models did not come down (fetch failed)' })
    }
    for (const [n, wait] of [[2, 15 * SEC], [3, MIN], [4, 5 * MIN], [5, 5 * MIN]]) {
      await breaks()
      await pass(wait - 6 * SEC)
      expect(r.w.fetches).toBe(n - 1)
      await pass(12 * SEC)
      expect([r.w.fetches, r.service.status().phase]).toEqual([n, 'fetching'])
    }
    r.w.land!()
    await pass(0)
    expect(r.service.status().phase).toBe('starting')
  })

  it('models damaged on the disk are fetched again at once, with no word of the engine shown', async () => {
    const r = room()
    r.w.wrong = 1
    r.w.ear!({ type: 'broken', why: 'Errors in config! { model: "/Users/somebody/voice/encoder.int8.onnx" }' })
    expect(r.service.status()).toMatchObject({ phase: 'failed', why: 'its models did not load' })
    await pass(0)
    expect([r.service.status().phase, r.w.fetches]).toEqual(['fetching', 1])
    r.w.land!()
    await pass(0)
    r.up()
    expect(r.service.status().phase).toBe('on')
    // Nothing wrong with them: it waits, as for any other failure.
    const s = room()
    s.w.ear!({ type: 'broken', why: 'no memory' })
    await pass(MIN)
    expect([s.service.status().phase, s.w.fetches]).toEqual(['failed', 0])
  })

  it('goes on with what it has loaded when a file of it is gone, and still stops when it is turned off', async () => {
    const r = listening()
    r.w.have = false
    await pass(MIN)
    expect([r.service.status().phase, r.w.fetches, r.w.stopped]).toEqual(['on', 0, 0])
    r.set({ on: false })
    expect([r.service.status().phase, r.w.stopped]).toEqual(['off', 1])
  })

  it('stays asleep over a restart', async () => {
    const r = listening()
    await r.hear('go to sleep')
    expect(r.w.slept).toEqual([true])
    const next = listening({ asleep: true })
    start(next, 'Dishes')
    start(next, 'Report')
    await next.hear('switch')
    expect([next.title(), next.service.status().asleep]).toEqual(['Report', true])
    await next.hear('wake up')
    expect([next.service.status().asleep, next.w.slept]).toEqual([false, [false]])
    // One that was turned off has nothing to be woken from.
    expect(room({ asleep: true, voice: { on: false } }).service.status().asleep).toBe(false)
  })

  it('its key says how it stands, asks the system where nobody has, and never says it gets ready when it cannot', async () => {
    const r = room({ access: 'unasked' })
    await pass(MIN)
    expect(r.service.light().deaf).toBe('Voice is not listening: macOS has not been asked for the microphone')
    r.service.toggle()
    expect(r.service.light().deaf).toBeNull()
    await pass(0)
    expect([r.w.asks, r.w.said, r.service.status().phase]).toEqual([1, [], 'starting'])
    r.service.toggle()
    expect(r.w.said).toEqual(['Voice is getting ready'])
    const no = room({ unable: 'the App Store does not let it' })
    no.service.toggle()
    expect(no.w.said).toEqual(['Voice cannot listen here: the App Store does not let it'])
  })

  it('another microphone is opened when one is picked, and turning it off stops everything, a download too', async () => {
    const r = listening()
    r.set({ mic: 'Desk mic' })
    expect(r.w.wanted.at(-1)).toEqual({ mic: 'Desk mic', ownSound: false })
    expect(r.w.runs).toBe(1)
    r.set({ on: false })
    expect([r.service.status().phase, r.w.ear, r.w.status?.mic]).toEqual(['off', null, null])
    const d = room({ have: false })
    expect(d.w.fetches).toBe(1)
    d.set({ on: false })
    await pass(0)
    expect(d.service.status().phase).toBe('off')
    d.set({ on: true })
    await pass(0)
    expect(d.w.fetches).toBe(2)
  })

  it('models that come through damaged are fetched once more, and not every five minutes for ever', async () => {
    const r = room({ have: false })
    // Damaged once it may have been the line.
    r.w.land!(new Error('encoder.int8.onnx came through damaged'))
    await pass(MIN)
    expect(r.w.fetches).toBe(2)
    r.w.land!(new Error('encoder.int8.onnx came through damaged'))
    await pass(5 * 60 * MIN)
    expect(r.w.fetches).toBe(2)
    r.service.retry()
    await pass(0)
    expect(r.w.fetches).toBe(3)
  })

  it('keeps the screen on while somebody was about, with nothing on the desk too, never on its battery', async () => {
    const r = listening()
    await pass(6 * SEC)
    expect(r.w.awake).toBe(true)
    r.w.battery = true
    await pass(6 * SEC)
    expect(r.w.awake).toBe(false)
    r.w.battery = false
    r.w.idle = 61 * MIN
    await pass(6 * SEC)
    expect(r.w.awake).toBe(false)
    await r.hear('pause')
    await pass(6 * SEC)
    expect(r.w.awake).toBe(true)
  })
})

describe('what it does with what it hears', () => {
  it('acts, hops and says so; talk does nothing at all, and neither is ever written in the log', async () => {
    const r = listening()
    start(r, 'Report')
    await r.hear('switch to the dishes')
    expect(r.title()).toBe('Dishes')
    expect(r.w.said).toEqual(['On Dishes'])
    expect(r.w.lights.at(-1)!.heardAt).toBe(Date.now())
    await pass(1000)
    await r.hear('and then we switched to the other thing')
    expect(r.w.lights.at(-1)!.heardAt).toBe(Date.now() - 1000)
    expect(r.w.boards.filter(Boolean)).toEqual([])
    expect(r.w.logged.join('\n')).not.toMatch(/dishes|other thing/i)
    expect(r.w.logged.join('\n')).toMatch(/desk\/select: 900 ms said at -40 dB, 340 ms ago, sure 0\.95, strain 0\.00/)
  })
  it('says in the log which command something nearly was, and never the words', async () => {
    const r = listening()
    start(r, 'Report')
    await r.hear('Switch.', { plain: 'It is.', strain: 1.39, sure: 0.12 })
    await r.hear('Switch to that thing', { plain: 'which of that thing', strain: 0.4 })
    expect(r.title()).toBe('Report')
    const letGo = r.w.logged.filter((x) => x.includes('let go'))
    expect(letGo[0]).toMatch(/let go, nearly (desk\/|say)[^:]*: 900 ms said at -40 dB, 340 ms ago, sure 0\.12, strain 1\.39/)
    expect(letGo.join('\n')).not.toMatch(/it is|that thing/i)
  })

  it('several of one name come up numbered; the second one is it, and they go by themselves', async () => {
    const r = listening()
    await r.hear("switch to Baldur's Gate")
    const b = r.w.boards.at(-1)!
    expect(b).toMatchObject({ kind: 'choose', ms: 8000, until: Date.now() + 8000 })
    expect(b.options.map((x) => x.title).sort()).toEqual(["Baldur's Gate 3", "Baldur's Gate stream"])
    expect(r.w.posted.at(-1)).toMatchObject({ type: 'expect', choosing: true })
    await pass(2000)
    await r.hear('the second one')
    expect(r.title()).toBe(b.options[1].title)
    expect(r.w.boards.at(-1)).toBeNull()
    await r.hear("switch to Baldur's Gate")
    await r.hear("switch to Baldur's Gate")
    await pass(9000)
    expect(r.w.posted.at(-1)).toMatchObject({ type: 'expect', choosing: false })
    const on = r.title()
    await r.hear('the first one')
    expect(r.title()).toBe(on)
  })

  it('asks before it clears if it is to, takes a line down, and takes either back', async () => {
    const r = listening({ voice: { askBeforeClear: true } })
    start(r, 'Report')
    await r.hear('done')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'confirm', says: 'Clear Report?' })
    await r.hear('yes')
    expect(r.engine.state.entries.find((e) => e.title === 'Report')!.doneAt).not.toBeNull()
    await r.hear('undo')
    expect(r.engine.state.entries.find((e) => e.title === 'Report')!.doneAt).toBeNull()
    await r.hear('add buy eggs')
    expect(r.w.captured).toEqual(['buy eggs'])
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'line', says: 'Added: buy eggs' })
    await r.hear('undo')
    expect(r.engine.state.entries.some((e) => e.title === 'buy eggs')).toBe(false)
  })

  it('takes its question off the screen where half a switch is said in place of an answer, but keeps the choices', async () => {
    const r = listening({ voice: { askBeforeClear: true } })
    start(r, 'Report')
    await r.hear('done')
    await r.hear('switch to the')
    expect(r.w.boards.at(-1)).toBeNull()
    await r.hear('dishes')
    expect(r.title()).toBe('Dishes')
    await r.hear("switch to Baldur's Gate")
    await r.hear('switch to the')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'choose' })
    await r.hear('second one')
    expect(r.title()).toBe("Baldur's Gate stream")
  })

  it('in a game only choices come up big', async () => {
    const r = listening()
    r.engine.dispatch({ type: 'settings/update', patch: { gaming: true } })
    await r.hear("what's on")
    expect(r.w.boards.filter(Boolean)).toEqual([])
    expect(r.w.said).toEqual(['Nothing on the desk'])
    await r.hear("switch to Baldur's Gate")
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'choose' })
  })

  it('the moment is shown when somebody puts it to sleep or wakes it, never for what it does by itself', async () => {
    const r = listening({})
    expect(r.w.moments).toEqual([])
    await r.hear('go to sleep')
    await r.hear('go to sleep')
    await r.hear('wake up')
    r.service.toggle()
    r.service.toggle()
    expect(r.w.moments).toEqual(['asleep', 'awake', 'asleep', 'awake'])
    // It rests while a stream plays, and listens as that is over: nothing was said to it.
    const rests = async () => {
      for (let i = 0; i < 2; i++) (r.service.room(['Aside']), await pass(1000))
    }
    await rests()
    for (let i = 0; i < 5; i++) (r.service.room([]), await pass(1000))
    expect([r.service.status().asleep, r.w.moments.length]).toEqual([false, 4])
    // Woken from that, or sent to sleep out of it.
    await rests()
    await r.hear('wake up')
    expect(r.w.moments.slice(4)).toEqual(['awake'])
    r.service.toggle()
    expect(r.w.moments.slice(5)).toEqual(['asleep'])
    // Turned off in Settings while it sleeps, and on again.
    r.set({ on: false })
    r.set({ on: true })
    expect(r.w.moments).toHaveLength(6)
  })

  it('nothing of its own stands over the big words of that moment, and what it says goes beside the pet', async () => {
    const r = listening({})
    r.w.big = true
    await r.hear('go to sleep')
    expect([r.w.boards.at(-1) ?? null, r.w.said.at(-1)]).toEqual([null, 'Asleep: say wake up'])
    await r.hear('wake up')
    expect([r.w.boards.at(-1) ?? null, r.w.said.at(-1)]).toEqual([null, 'Listening'])
    // In a game, or with the style off, its own board says it.
    r.w.big = false
    const n = r.w.said.length
    await r.hear('go to sleep')
    expect([r.w.boards.at(-1)?.says, r.w.said.length]).toEqual(['Asleep: say wake up', n])
  })

  it('go to sleep, then only wake up; its key does the same', async () => {
    const r = listening()
    start(r, 'Report')
    await r.hear('go to sleep')
    expect(r.service.status().asleep).toBe(true)
    expect(r.service.light().deaf).toContain('wake up')
    expect(r.engine.state.ears!.mac.on).toBe(false)
    await r.hear('switch to the dishes')
    expect(r.title()).toBe('Report')
    await r.hear('wake up')
    expect(r.service.light().deaf).toBeNull()
    r.service.toggle()
    expect(r.service.status().asleep).toBe(true)
    r.service.toggle()
    expect(r.service.status().asleep).toBe(false)
  })

  it('a switch a rule made a moment ago is not made again', async () => {
    const r = listening()
    start(r, 'Report')
    start(r, 'Dishes')
    r.w.grace = 'Switched already: an ad break'
    await r.hear('switch')
    expect(r.title()).toBe('Dishes')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'line', says: 'Switched already: an ad break' })
  })

  it('hears the name after a "switch to the" that stopped there, whoever may say it', async () => {
    const r = listening({ print: voiceprint(Array.from({ length: 6 }, () => ME)) })
    start(r, 'Report')
    await r.hear('Switch to the')
    // The voice behind the next words is wanted too, though they look like nothing.
    expect(r.w.posted.at(-1)).toMatchObject({ type: 'expect', choosing: true })
    await pass(SEC)
    await r.hear('dishes')
    expect(r.title()).toBe('Dishes')
    expect(r.w.posted.at(-1)).toMatchObject({ type: 'expect', choosing: false })
    await r.hear('Switch to the')
    await pass(7 * SEC)
    await r.hear('report')
    expect(r.title()).toBe('Dishes')
  })

  it('hears what is said while the clerk looks for a name, which ends the search', async () => {
    const r = listening()
    for (const title of ['Dishes', 'Report']) start(r, title)
    let found: (i: number) => void = () => {}
    r.w.pick = () => new Promise((yes) => (found = yes))
    await r.hear('switch to the wizard thing')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'line', says: 'Looking for the wizard thing' })
    await pass(2 * SEC)
    await r.hear('switch')
    expect(r.title()).toBe('Dishes')
    expect(r.w.boards.at(-1)).toBeNull()
    await pass(12 * SEC)
    found(0)
    await pass(0)
    expect(r.title()).toBe('Dishes')
    await r.hear('switch to the wizard thing')
    await r.hear('never mind')
    found(0)
    await pass(0)
    expect([r.title(), r.w.said.at(-1)]).toEqual(['Dishes', 'On Dishes'])
    await r.hear('switch to the wizard thing')
    found(0)
    await pass(0)
    expect(r.title()).not.toBe('Dishes')
  })

  it('shows Settings what it heard while it asks, and forgets it after', async () => {
    const r = listening()
    await r.hear('a secret')
    r.service.watch(true)
    expect(r.service.status().recent).toEqual([])
    await r.hear('what a day')
    await r.hear("what's on")
    expect(r.service.status().recent.map((x) => [x.heard, x.did])).toEqual([["what's on", 'Nothing on the desk'], ['what a day', 'No command']])
    r.service.watch(false)
    expect(r.service.status().recent).toEqual([])
  })
})

const TRIGGERS = [
  { id: 'ask', words: 'ask AI', does: 'ask' as const, keys: '', enter: true },
  { id: 'm', words: 'mute me', does: 'keys' as const, keys: 'Command+Shift+A', enter: true },
  { id: 'n', words: 'take a note', does: 'type' as const, keys: 'Alt+N', enter: true },
]

describe('words of their own', () => {
  it('with the window opened by its shortcut, the next thing said is the question, and once they write it is not', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    r.service.asked(true)
    await r.hear('how tall is that tower')
    expect(r.w.asked89).toEqual([['how tall is that tower', null]])
    r.service.asked(true)
    r.service.asked(false)
    await r.hear('how tall is that tower')
    expect(r.w.asked89).toHaveLength(1)
  })
  it('"ask AI" and a question goes to the window with its answer, which shows by itself', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    await r.hear('Hey, ask AI, how far is the sun from Earth?')
    expect(r.w.asked89).toEqual([['how far is the sun from Earth?', null]])
    // Nothing on the board, nor beside the pet: the window is there. And nothing of it is written down.
    expect([r.w.boards.filter(Boolean), r.w.said]).toEqual([[], []])
    expect(r.w.logged.join('\n')).toMatch(/words of their own, ask: 900 ms/)
    expect(r.w.logged.join('\n')).not.toMatch(/sun|earth/i)
    // With an answer up, what is said of it counts, and is what is expected next.
    expect(r.w.posted.filter((m) => m.type === 'expect').at(-1)).toMatchObject({ own: TRIGGERS, answer: true, phrases: expect.arrayContaining(['ask AI', 'mute me', 'close it', 'read it out loud']) })
    await r.hear('read it out loud')
    await r.hear('copy that')
    expect(r.w.said.at(-1)).toBe('Copied the answer')
    await r.hear('close it')
    expect(r.w.does).toEqual(['read', 'copy', 'close'])
    expect(r.w.posted.filter((m) => m.type === 'expect').at(-1)).toMatchObject({ answer: false })
    await r.hear('close it')
    expect(r.w.does).toHaveLength(3)
  })

  // Beside "ask AI", each of the AIs by its name (shared/ai/round.ts).
  it('"ask Skydive" and a question goes to that one, and is what the ear leans toward too', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    r.w.names = true
    await r.hear('Ask Skydive, how far is the sun?')
    await r.hear('ask ChatGPT why cats purr')
    await r.hear('ask AI, how far is the moon?')
    expect([r.w.asked89.map(([x]) => x), r.w.to]).toEqual([['how far is the sun?', 'why cats purr', 'how far is the moon?'], ['skydive', 'chatgpt', undefined]])
    const told = r.w.posted.filter((m) => m.type === 'expect').at(-1)!
    expect(told).toMatchObject({ phrases: expect.arrayContaining(['ask AI', 'ask Skydive', 'ask Claude']) })
    expect((told as unknown as { own: { words: string }[] }).own.map((t) => t.words)).toEqual(['ask AI', 'mute me', 'take a note', 'ask ChatGPT', 'ask Claude', 'ask Skydive'])
    // Said about one of them, it asks nothing; one that is not here is no word at all.
    await r.hear('just ask Claude about it')
    await r.hear('ask Gemini how far the sun is')
    expect(r.w.asked89).toHaveLength(3)
  })

  it('"ask AI" alone asks what, and takes the next thing said', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    await r.hear('ask AI')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'ask', says: 'What do you want to ask?', ms: 15_000 })
    expect(r.w.posted.filter((m) => m.type === 'expect').at(-1)).toMatchObject({ open: true })
    await pass(6_000)
    // It is not asked yet: the board waits as long again.
    const until = r.w.boards.at(-1)!.until
    await r.hear('hold on')
    expect(r.w.boards.at(-1)!.until).toBe(until + 6_000)
    await r.hear('why do cats purr')
    expect([r.w.asked89, r.w.boards.at(-1)]).toEqual([[['why do cats purr', null]], null])
    await r.hear('ask AI')
    await r.hear('never mind')
    await r.hear('ask AI')
    await r.hear('switch to the dishes')
    expect([r.w.asked89.length, r.title()]).toEqual([1, 'Dishes'])
  })

  it('waits for the rest of a question that stops in the middle, and sends what there is when nobody goes on', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    r.w.speaks = { name: 'Samantha', plain: true }
    await r.hear('ask AI, how far is')
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'ask', says: 'How far is…', ms: 6_000 })
    // It says nothing into that.
    expect(r.w.made).toEqual([])
    await pass(3_000)
    await r.hear('the moon from here?')
    expect(r.w.asked89).toEqual([['how far is the moon from here?', null]])
    await r.hear('ask AI, who can')
    await pass(20_000)
    expect(r.w.asked89.at(-1)).toEqual(['who can', null])
    await r.hear('ask AI, who can')
    await r.hear('forget it')
    await pass(20_000)
    expect(r.w.asked89).toHaveLength(2)
  })

  it('presses a shortcut, types what was said after it, and says why where it cannot', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    await r.hear('mute me')
    await r.hear('take a note, the sink drips again')
    expect(r.w.pressed).toEqual([['Command+Shift+A', ''], ['Alt+N', 'the sink drips again']])
    // What it heard says what became of each, also of what is only known later.
    r.service.watch(true)
    await r.hear('mute me')
    r.w.cannot = 'macOS does not let Mayorly press keys yet: Settings, Voice'
    await r.hear('mute me')
    await r.hear('ask AI how far is the moon')
    await r.hear('copy it')
    await r.hear('close it')
    expect(r.service.status().recent.map((x) => x.did)).toEqual(['Closed the answer', 'Copied the answer', 'Asked your AI', r.w.cannot, 'Pressed its shortcut'])
    expect(r.w.said).toContain('macOS does not let Mayorly press keys yet: Settings, Voice')
    expect(r.w.logged.join('\n')).not.toMatch(/sink/)
  })

  it('reads an answer out loud, and is quiet when somebody speaks or it is closed', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    // No voice yet, or nothing in it for one: why, for the pet to say.
    expect(r.service.read(['One.'])).toBe('No voice is ready to read it with')
    r.w.speaks = { name: 'Samantha', plain: true }
    expect(r.service.read([])).toBe('Nothing in it to read out loud')
    expect(r.service.read(['About 150 million km.', 'Light takes 8 minutes.'])).toBeNull()
    await pass(50)
    expect([r.aloud().pieces, r.w.reads]).toEqual([[0, 1], [true]])
    // Settings that change meanwhile leave it alone, though nothing else is said out loud here.
    r.service.look()
    expect(r.aloud().hushed).toBe(false)
    await r.done()
    expect(r.w.reads).toEqual([true, false])
    r.service.read(['One.'])
    await pass(50)
    await r.hear('shut up')
    expect([r.aloud().hushed, r.w.reads]).toEqual([true, [true, false, true, false]])
    r.service.read(['One.'])
    await pass(50)
    r.service.read(null)
    expect([r.aloud().hushed, r.w.reads.at(-1)]).toEqual([true, false])
    r.service.read(['One.'])
    await pass(50)
    await r.hear('ask AI how far is the moon')
    expect([r.aloud().hushed, r.w.reads.at(-1), r.w.asked89]).toEqual([true, false, [['how far is the moon', null]]])
    // Put to sleep in the middle of it.
    r.service.read(['One.'])
    await pass(50)
    r.service.toggle()
    expect([r.aloud().hushed, r.w.reads.at(-1)]).toEqual([true, false])
  })

  it('has a voice ready and knows of calls as an answer comes up, though it says nothing else out loud', async () => {
    const r = listening({ voice: { triggers: TRIGGERS, talk: false, any: false, playing: 'listen' } })
    expect([r.w.readied.at(-1), r.w.callsWanted]).toEqual([false, false])
    await r.hear('ask AI how far is the moon')
    r.service.look()
    expect([r.w.readied.at(-1), r.w.callsWanted]).toEqual([true, 'asked'])
    r.w.speaks = { name: 'Samantha', plain: true }
    await r.hear('read it out loud')
    await pass(50)
    expect(r.aloud().pieces).toEqual([0, 1])
    // It goes on being said to it, by a short word that hardly came through as well.
    await r.hear('stop', { perhaps: true, own: 0 })
    expect([r.aloud().hushed, r.w.window === null]).toEqual([true, false])
    await r.hear('close it')
    r.service.look()
    expect([r.w.readied.at(-1), r.w.callsWanted]).toEqual([false, false])
  })

  it('stops reading when it is told never to talk, and a question it was asking gets its time', async () => {
    const r = listening({ voice: { triggers: TRIGGERS, talk: true } })
    r.w.speaks = { name: 'Samantha', plain: true }
    r.service.read(['About 150 million km.'])
    await pass(50)
    r.service.talks()
    expect([r.aloud().hushed, r.w.reads.at(-1)]).toEqual([true, false])
    r.service.talks()
    await r.hear('switch to the report or the dishes')
    await r.hear('ask AI')
    await pass(50)
    expect(r.w.boards.at(-1)!.until - Date.now()).toBeGreaterThan(60_000)
    r.service.read(['About 150 million km.'])
    expect(r.w.boards.at(-1)!.until - Date.now()).toBe(15_000)
  })
})

describe('whose voice it is', () => {
  const print = voiceprint(Array.from({ length: 6 }, () => ME))

  it('once it knows you, a TV gives no commands, unless it may', async () => {
    const r = listening({ print })
    start(r, 'Report')
    await r.hear('switch to the dishes', { who: TV })
    await r.hear('switch to the dishes', { who: null })
    expect(r.title()).toBe('Report')
    await r.hear('switch to the dishes')
    expect(r.title()).toBe('Dishes')
    r.set({ mine: false })
    await r.hear('switch to the report', { who: TV })
    expect(r.title()).toBe('Report')
  })

  it('learns it from a few phrases, near and from across the room; another voice in between is not taken', async () => {
    const r = listening()
    r.service.teach(true)
    expect(r.w.posted).toContainEqual({ type: 'teach', on: true })
    const was = r.title()
    let far = false
    for (let i = 0; i < 20 && r.service.status().teaching; i++) {
      const t = r.service.status().teaching!
      far ||= t.far
      if (i === 3) {
        await r.hear(t.phrase, { who: TV })
        expect(r.service.status().teaching).toMatchObject({ step: t.step, heard: t.phrase })
      }
      if (i === 4) {
        await r.hear('something else altogether')
        expect(r.service.status().teaching!.step).toBe(t.step)
      }
      await r.hear(t.phrase)
    }
    expect(far).toBe(true)
    expect(r.title()).toBe(was)
    expect(r.service.status()).toMatchObject({ teaching: null, knows: 8 })
    expect(r.w.kept!.n).toBe(8)
    await r.hear('switch to the dishes', { who: TV })
    expect(r.title()).toBe(was)
    r.service.forget('voice')
    expect([r.w.kept, r.service.status().knows]).toEqual([null, 0])
  })

  /** Says the next `n` phrases of a lesson. */
  const read = async (r: Room, n: number) => {
    for (let i = 0; i < n; i++) await r.hear(r.service.status().teaching!.phrase)
  }

  it('left halfway, or with too little said, it keeps what it knew and says so', async () => {
    const r = listening({ print })
    r.service.watch(true)
    r.service.teach(true)
    await read(r, 5)
    r.service.teach(false)
    expect(r.service.status()).toMatchObject({ teaching: null, knows: 6, taught: 'The lesson was broken off: voice knows you as before' })
    r.service.teach(true)
    expect(r.service.status().taught).toBeNull()
    await read(r, 1)
    for (let i = 0; i < 7; i++) r.service.skip()
    expect(r.service.status()).toMatchObject({ teaching: null, knows: 6, taught: 'Too little to know your voice by: once more, a bit louder' })
    expect(r.w.kept).toBeUndefined()
  })

  it('broken off near its end, by a closed deck or by a rest, it keeps what is enough to know a voice by', async () => {
    for (const end of [(r: Room) => r.service.watch(false), (r: Room) => r.engine.dispatch({ type: 'settings/update', patch: { gaming: true } })]) {
      const r = listening({ voice: { gaming: false } })
      r.service.watch(true)
      r.service.teach(true)
      await read(r, 7)
      end(r)
      expect(r.service.status()).toMatchObject({ teaching: null, knows: 7 })
      expect(r.w.kept!.n).toBe(7)
      expect(r.w.said.at(-1)).toBe('Voice knows you now')
      const few = listening({ voice: { gaming: false } })
      few.service.teach(true)
      await read(few, 3)
      end(few)
      expect([few.service.status().knows, few.w.said.at(-1)]).toEqual([0, 'The lesson was broken off before voice knew you'])
    }
  })
})

/** A line the filter finds so likely to be meant for Mayorly: which one that is goes with what it was last taught. */
const lineOf = (from: number, to: number) => {
  const lines = ['so what were we on', 'let me see where I was with that', 'I think that is about it for the day', 'maybe we go back to the first one', 'and the other thing is what we were at', 'the other one was better I think', 'that is the end of that one', 'okay so back to what I was saying', 'right, where were we', 'take me back to whatever I had going before this']
  const found = lines.find((l) => forUs(l) >= from && forUs(l) < to)
  if (!found) throw new Error(`none of the lines is between ${from} and ${to}: ${lines.map((l) => forUs(l).toFixed(3)).join(' ')}`)
  return found
}

describe('any wording, read by an AI of theirs', () => {
  const ASKS = 'okay so footwork is over, now the report please'
  /** A room where an AI is there to ask: it takes `ms` and answers what it is told, a task by its name in braces. */
  function minded(o: Parameters<typeof room>[0] = {}, ms = 600) {
    const r = listening(o)
    const at = { answer: 'go {Dishes}' as string | null }
    r.w.reader = 'Claude'
    r.w.read = async (told) => {
      await new Promise((done) => setTimeout(done, ms))
      if (at.answer === null) return null
      const text = at.answer.replace(/\{([^}]+)\}/g, (_, t) => String(told.tasks.findIndex((x) => x.title === t) + 1))
      return { steps: stepsOf(text, told)!, model: 'claude-haiku', ms }
    }
    r.service.look()
    start(r, 'Report')
    return { ...r, at }
  }

  it('does what it meant, thinks where it can be seen, and writes no word of it in the log', async () => {
    const r = minded()
    await r.hear("I'm gonna go do the dishes now")
    expect(r.w.rooms).toHaveLength(1)
    expect(r.w.rooms[0].tasks.map((t) => t.title)).toContain('Dishes')
    expect(r.service.light().thinking).toBe(true)
    expect(r.title()).toBe('Report')
    await pass(600)
    expect([r.title(), r.service.light().thinking]).toEqual(['Dishes', false])
    expect(r.w.logged.at(-1)).toMatch(/^\[voice\] desk\/s\w+: 900 ms said at -40 dB, .*, read by claude-haiku in 600 ms$/)
    expect(r.w.logged.join('\n')).not.toMatch(/dishes|Dishes|gonna/)
  })

  it('is begun on while it waits whether more comes, and asked once', async () => {
    const r = minded()
    const words = { text: "I'm gonna go do the dishes now", plain: "I'm gonna go do the dishes now", sure: 0.9, strain: 0, bent: 0, who: ME, ms: 900 }
    r.w.ear!({ type: 'soon', ...words })
    await pass(350)
    expect([r.w.rooms.length, r.service.light().thinking]).toEqual([1, true])
    await r.hear(words.text)
    expect(r.title()).toBe('Report')
    await pass(250)
    expect([r.w.rooms.length, r.title()]).toEqual([1, 'Dishes'])
  })

  it('more words after a breath are another question: the first answer is nobody\'s', async () => {
    const r = minded()
    r.w.ear!({ type: 'soon', text: 'I need to do the dishes', plain: 'I need to do the dishes', sure: 0.9, strain: 0, bent: 0, who: ME, ms: 900 })
    await pass(300)
    r.at.answer = 'none'
    await r.hear('I need to do the dishes, my mother always says')
    await pass(MIN)
    expect([r.w.rooms.length, r.title()]).toEqual([2, 'Report'])
  })

  it('never reads what is said in a call, what another voice says, or anything with it off or no key', async () => {
    const line = "I'm gonna go do the dishes now"
    const call = minded()
    call.w.calls = ['zoom.us']
    await call.hear(line)
    call.w.calls = []
    const taught = minded({ print: voiceprint([ME, ME, ME, ME]) })
    await taught.hear(line, { who: TV })
    taught.w.ear!({ type: 'soon', text: line, plain: line, sure: 0.9, strain: 0, bent: 0, who: TV, ms: 900 })
    const off = minded({ voice: { any: false } })
    await off.hear(line)
    const keyless = minded()
    keyless.w.reader = null
    keyless.service.look()
    await keyless.hear(line)
    await pass(MIN)
    for (const r of [call, taught, off, keyless]) expect([r.w.rooms.length, r.title()]).toEqual([0, 'Report'])
    // Yours it reads, and out of the call.
    await taught.hear(line)
    await call.hear(line)
    await pass(MIN)
    expect([taught.title(), call.title()]).toEqual(['Dishes', 'Dishes'])
    // To know of a call it asks for a look just before something is sent, and looks by itself only to stop in one; else it does neither.
    const stops = minded({ voice: { offInCalls: true } })
    for (const r of [call, off, stops]) r.set({ playing: 'listen' })
    await pass(6 * SEC)
    expect([call.w.callsWanted, off.w.callsWanted, stops.w.callsWanted]).toEqual(['asked', false, true])
  })

  it('sends nothing where the computer cannot tell of a call, says so in Settings, and still knows a name it is told by the book', async () => {
    const r = minded()
    await pass(0)
    r.w.calls = null
    r.service.watch(true)
    await pass(0)
    expect(r.service.status().blindToCalls).toBe(true)
    await r.hear("I'm gonna go do the dishes now")
    r.w.ear!({ type: 'soon', text: "I'm gonna go do the dishes now", plain: "I'm gonna go do the dishes now", sure: 0.9, strain: 0, bent: 0, who: ME, ms: 900 })
    await pass(SEC)
    expect([r.w.rooms.length, r.title(), r.service.light().thinking, r.service.status().recent[0].did]).toEqual([0, 'Report', false, 'Said in a call'])
    // Nor does the clerk, which is an AI too, look for a name the book cannot find.
    let looked = 0
    r.w.pick = async () => (looked++, null)
    await r.hear('switch to the soapy water thing')
    await pass(SEC)
    expect([r.w.rooms.length, looked]).toEqual([0, 0])
    // A switch by the book is a switch in a call as well, and a name nothing has is answered.
    await r.hear('switch to the wizard thing')
    await pass(SEC)
    expect([r.w.rooms.length, r.w.boards.at(-1)]).toEqual([0, expect.objectContaining({ says: 'No task like "the wizard thing"' })])
    await r.hear("switch to Baldur's Gate")
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'choose' })
    // Told to read in calls too, it need not know.
    r.set({ anyInCalls: true })
    await pass(MIN)
    await r.hear("I'm gonna go do the dishes now")
    await pass(SEC)
    expect([r.title(), r.service.status().blindToCalls]).toEqual(['Dishes', false])
  })

  it('looks for a name with an AI only while one may be asked: not with it turned off, nor in a call', async () => {
    const r = minded()
    const looked: string[] = []
    r.w.pick = async () => (looked.push(r.w.calls?.join() || 'here'), 1)
    // No key reads just now, so the clerk is asked, as it is for a line to file.
    r.w.reader = null
    r.service.look()
    r.w.calls = ['zoom.us']
    await r.hear('switch to the soapy water thing')
    await pass(SEC)
    r.w.calls = []
    r.set({ any: false })
    await r.hear('switch to the soapy water thing')
    await pass(SEC)
    expect([looked, r.title()]).toEqual([[], 'Report'])
    r.set({ any: true })
    await r.hear('switch to the soapy water thing')
    await pass(SEC)
    expect(looked).toEqual(['here'])
  })

  it('gives what knows of a call the seconds Windows takes to start it, and says nothing of it meanwhile', async () => {
    const r = minded({ callsStart: 4 * SEC })
    expect([r.service.status().phase, r.service.status().blindToCalls]).toEqual(['on', false])
    await pass(3 * SEC)
    expect(r.service.status().blindToCalls).toBe(false)
    await pass(2 * SEC)
    await r.hear("I'm gonna go do the dishes now")
    await pass(SEC)
    expect([r.w.rooms.length, r.title(), r.service.status().blindToCalls]).toEqual([1, 'Dishes', false])
    // One that never comes: Settings says so in the end, and nothing is sent.
    const none = minded({ callsStart: 60 * MIN })
    await pass(20 * SEC)
    expect(none.service.status().blindToCalls).toBe(true)
  })

  it('knows of a call that began a moment ago', async () => {
    const r = minded()
    await pass(MIN)
    r.w.calls = ['us.zoom.xos']
    await r.hear("I'm gonna go do the dishes now")
    await pass(SEC)
    expect([r.w.rooms.length, r.title()]).toEqual([0, 'Report'])
  })

  it('never reads what plainly is talk: it goes nowhere', async () => {
    const r = minded()
    for (const line of ['did you see the game last night', 'she said the rent went up again', 'mom says hi by the way', 'where did you put the scissors']) await r.hear(line)
    await pass(MIN)
    expect([r.w.rooms, r.w.boards.length, r.title()]).toEqual([[], 0, 'Report'])
  })

  it('wants more of a line while people talk, and always reads what surely is for it', async () => {
    const r = minded()
    r.at.answer = 'none'
    const PERHAPS = lineOf(LINE, CROWDED)
    await r.hear(PERHAPS)
    await pass(SEC)
    expect(r.w.rooms).toHaveLength(1)
    for (const line of ['did you see the game last night', 'mom says hi by the way', 'where did you put the scissors']) (await r.hear(line), await pass(2 * SEC))
    await r.hear(PERHAPS)
    await pass(SEC)
    expect(r.w.rooms).toHaveLength(1)
    r.at.answer = 'go {Dishes}'
    await r.hear("I'm gonna go do the dishes now")
    await pass(SEC)
    expect(r.title()).toBe('Dishes')
    // Half a minute of quiet, and it is one voice in a room again.
    await pass(31 * SEC)
    r.at.answer = 'none'
    await r.hear(PERHAPS)
    await pass(SEC)
    expect(r.w.rooms).toHaveLength(3)
  })

  it('tells the voice process that people are talking, and until when', async () => {
    const r = minded()
    const told = () => r.w.posted.filter((m) => m.type === 'crowd')
    for (const line of ['did you see the game last night', 'mom says hi by the way', 'where did you put the scissors']) (await r.hear(line), await pass(2 * SEC))
    expect(told()).toEqual([])
    const first = Date.now() - 6 * SEC
    await r.hear('she said the rent went up again')
    expect(told()).toEqual([{ type: 'crowd', until: first + 30 * SEC }])
  })

  it('reads only so much of what most likely is talk in an hour, and in a day', async () => {
    const r = minded()
    r.at.answer = 'none'
    r.service.watch(true)
    const PERHAPS = lineOf(LINE, LIKELY)
    for (let i = 0; i < 200; i++) (await r.hear(PERHAPS), await pass(12 * SEC))
    expect(r.w.rooms).toHaveLength(150)
    expect(r.service.status().recent[0].did).toBe('Talk, by the look of it')
    r.at.answer = 'go {Dishes}'
    await r.hear("I'm gonna go do the dishes now")
    await pass(SEC)
    expect(r.title()).toBe('Dishes')
    // The rest of a day of it: four hundred in all.
    r.at.answer = 'none'
    for (let hour = 0; hour < 3; hour++) {
      vi.setSystemTime(Date.now() + 61 * MIN)
      for (let i = 0; i < 155; i++) (await r.hear(PERHAPS), await pass(700), vi.setSystemTime(Date.now() + 12 * SEC))
    }
    expect(r.w.rooms).toHaveLength(401)
    vi.setSystemTime(Date.now() + 24 * 60 * MIN)
    await r.hear(PERHAPS)
    await pass(SEC)
    expect(r.w.rooms).toHaveLength(402)
  })

  it('goes by the book while every key is at its limit, and says so', async () => {
    const r = minded()
    r.w.reader = null
    r.w.limited = true
    await pass(6 * SEC)
    expect(r.service.status()).toMatchObject({ readers: [], limited: true })
    await r.hear("I'm gonna go do the dishes now")
    await r.hear('switch to the dishes')
    await pass(SEC)
    expect([r.w.rooms.length, r.title()]).toEqual([0, 'Dishes'])
  })

  it('asks anew when the list changed while the pause after the words went on: a number is another task by then', async () => {
    const r = minded()
    const words = { text: "okay time to play baldur's gate", plain: "okay time to play baldur's gate", sure: 0.9, strain: 0, bent: 0, who: ME, ms: 1400 }
    r.at.answer = "go {Baldur's Gate 3}"
    r.w.ear!({ type: 'soon', ...words })
    await pass(200)
    r.engine.dispatch({ type: 'entry/complete', id: r.engine.state.entries.find((e) => e.title === 'Dishes')!.id })
    await r.hear(words.text, { ms: 1400 })
    await pass(SEC)
    expect([r.w.rooms.length, r.title()]).toEqual([2, "Baldur's Gate 3"])
  })

  it('hears an answer that was begun while the choices were up', async () => {
    const r = minded()
    await r.hear("switch to Baldur's Gate")
    await pass(8 * SEC + 700)
    await r.hear('number two', { ms: 1200, lag: 400 })
    expect(r.title()).toMatch(/^Baldur's Gate/)
    const late = minded()
    await late.hear("switch to Baldur's Gate")
    await pass(12 * SEC)
    late.at.answer = 'none'
    await late.hear('number two', { ms: 700, lag: 400 })
    await pass(SEC)
    expect(late.title()).toBe('Report')
  })

  it('writes down that an AI found nothing, or did not answer, with no word of what was said', async () => {
    const r = minded()
    r.at.answer = 'none'
    await r.hear(ASKS)
    await pass(SEC)
    r.at.answer = null
    await r.hear(ASKS)
    await pass(SEC)
    const lines = r.w.logged.filter((l) => /AI|nothing/.test(l))
    expect(lines).toEqual([expect.stringMatching(/^\[voice\] nothing for Mayorly: 900 ms said at -40 dB, .*, likely [01]\.\d\d, read by claude-haiku in 600 ms$/), expect.stringMatching(/^\[voice\] the AI did not answer: 900 ms said at -40 dB/)])
    expect(r.w.logged.join('\n')).not.toMatch(/footwork|report/i)
  })

  it('hears what is said while it thinks, which counts', async () => {
    const r = minded({}, 2_000)
    await r.hear("I'm gonna go do the dishes now")
    await pass(500)
    await r.hear('pause')
    expect(r.engine.state.desk.status).toBe('paused')
    await pass(3_000)
    expect([r.title(), r.engine.state.desk.status]).toEqual(['Report', 'paused'])
  })

  it('it stops asking once what was said is for Siri, or half a command, also where nobody was noticed to speak', async () => {
    for (const words of ['hey Siri what is the weather', 'switch to the']) {
      const r = minded({ voice: { talk: true } })
      start(r, 'Report')
      await r.hear("switch to Baldur's Gate")
      r.says(0)
      expect(r.aloud().hushed).toBe(false)
      await r.hear(words, { own: 0.1 })
      expect(r.aloud(), words).toMatchObject({ times: 1, hushed: true })
      expect(r.w.boards.at(-1)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
      if (words === 'switch to the') {
        await r.hear('dishes', { own: 0.1 })
        expect(r.title()).toBe('Dishes')
      }
    }
  })

  it('told to be quiet while an AI reads the answer: that is still the answer', async () => {
    const r = minded({ voice: { talk: true } }, 1_000)
    start(r, 'Report')
    await r.hear("switch to Baldur's Gate")
    r.says(1)
    await r.cuts()
    r.at.answer = 'pick 2'
    await r.hear('the thing with the video', { own: 0.1 })
    await pass(300)
    await r.hear('shut up', { own: 0.1 })
    await pass(2_000)
    expect(r.title()).toBe("Baldur's Gate stream")
  })

  it('"stop" while an AI reads a request puts an end to that, though it talks meanwhile', async () => {
    const r = minded({ voice: { talk: true } }, 1_000)
    start(r, 'Report')
    await r.hear("switch to Baldur's Gate")
    r.says(0)
    r.at.answer = 'go {Dishes}'
    await r.hear('okay time for the kitchen stuff', { own: 0.1 })
    await pass(300)
    await r.hear('stop', { own: 0.1 })
    await pass(2_000)
    expect(r.title()).toBe('Report')
  })

  it('a lesson begun while an AI reads: what that makes of it is none of the lesson', async () => {
    const r = minded({ voice: { talk: true } }, 2_000)
    r.service.watch(true)
    r.at.answer = 'go 1 2'
    await r.hear(ASKS)
    r.service.teach(true)
    const [boards, talks] = [r.w.boards.length, r.w.talk.length]
    await pass(4_000)
    expect([r.w.boards.length, r.w.talk.length]).toEqual([boards, talks])
  })

  it('shows Settings what became of it', async () => {
    const r = minded()
    r.service.watch(true)
    expect(r.service.status()).toMatchObject({ readers: ['Claude'], limited: false, blindToCalls: false })
    r.at.answer = 'none'
    await r.hear(ASKS)
    await pass(MIN)
    r.at.answer = null
    await r.hear(ASKS)
    await pass(MIN)
    expect(r.service.status().recent.map((x) => x.did)).toEqual(['The AI did not answer', 'Not for Mayorly'])
  })
})

describe('a longer request', () => {
  const VOICED = { any: true, anyInCalls: false } as const
  /** The first reading says that it is one, the second what it comes to, each after a moment. */
  const reads = (r: Room, then: object | null, o: { first?: string; ms?: number } = {}) => {
    r.w.reader = 'claude-haiku-5-5 (Anthropic Claude)'
    r.w.read = async (q) => ({ steps: stepsOf(o.first ?? `more ${q.words}`, q)!, model: 'claude-haiku-5-5', ms: 600 })
    r.w.longer = async () => {
      if (o.ms) await new Promise((done) => setTimeout(done, o.ms))
      return then && JSON.stringify(then)
    }
  }
  const board = (r: Room) => r.w.boards.at(-1) ?? null
  const due = { do: [{ op: 'edit', id: 'e1', due: '2026-12-25' }] }

  it('is worked on where it can be seen, done, shown in the middle, and written in the log with no word of it', async () => {
    const r = listening({ voice: VOICED })
    reads(r, due, { ms: 2500 })
    await r.hear('the report has to be done by Friday')
    await pass(300)
    expect(r.service.light().thinking).toBe(true)
    expect(board(r)).toBeNull()
    await pass(700)
    expect(board(r)).toMatchObject({ kind: 'line', says: 'Working on it' })
    await pass(2000)
    expect(board(r)).toMatchObject({ kind: 'line', says: 'Report: due Fri' })
    // One after the other, with nothing in between.
    expect(r.w.boards.filter((b) => b === null).length).toBeLessThan(2)
    expect(r.service.light().thinking).toBe(false)
    const line = r.w.logged.at(-1)!
    expect(line).toMatch(/^\[voice\] edit e: .*read by claude-haiku-5-5 in 600 ms, then in 2500 ms$/)
    expect(r.w.logged.join(' ')).not.toMatch(/report|Friday|Report/)
  })

  it('a quick answer needs no word that it is at it, and one that is nothing for Mayorly leaves nothing', async () => {
    const r = listening({ voice: VOICED })
    reads(r, { say: 'You have no coins yet.' }, { ms: 500 })
    await r.hear('how many coins do I have')
    await pass(600)
    expect(r.w.boards.map((b) => b?.says)).toEqual(['You have no coins yet.'])
    reads(r, {}, { ms: 2000 })
    await r.hear('how many coins does she have')
    await pass(3000)
    expect(board(r)).toBeNull()
    expect(r.w.logged.at(-1)).toMatch(/^\[voice\] let go: /)
    expect(r.service.light().thinking).toBe(false)
  })

  it('in a game it is beside the pet, but for a question', async () => {
    const r = listening({ voice: VOICED })
    r.engine.dispatch({ type: 'settings/update', patch: { gaming: true } })
    reads(r, due, { ms: 2000 })
    await r.hear('the report has to be done by Friday')
    await pass(2500)
    expect([r.w.said, r.w.boards.filter(Boolean)]).toEqual([['Working on it', 'Report: due Fri'], []])
    reads(r, { ask: 'Which day?' })
    await r.hear('the report has a new day')
    await pass(0)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'Which day?', ms: 15 * SEC })
  })

  it('asks back, out loud too, waits for the whole of the answer, and takes it in any words', async () => {
    const r = listening({ voice: { ...VOICED, talk: true } })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear('put lunch with Mike on Friday')
    await pass(0)
    expect(r.w.made).toEqual(['What time on Friday?'])
    expect(board(r)).toMatchObject({ kind: 'ask', saying: -1 })
    await r.done()
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', ms: 15 * SEC, until: Date.now() + 15 * SEC })
    expect(r.w.posted.filter((m) => m.type === 'expect').at(-1)).toMatchObject({ choosing: true, open: true, waits: true })
    await pass(13 * SEC)
    const asked = r.w.rooms.length
    reads(r, { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] }, { ms: 3000 })
    r.w.ear!({ type: 'soon', text: 'oh around noon', plain: 'oh around noon', sure: 0.9, strain: 0, bent: 0, who: ME, ms: 900 })
    await r.hear('oh, around noon')
    // Its time is up while an AI reads the answer, and somebody else says something: it is still the answer.
    await pass(2500)
    r.w.reader = null
    await r.hear('where did I put the keys')
    await pass(1000)
    expect(r.w.rooms.length).toBe(asked)
    expect(board(r)).toMatchObject({ kind: 'line', says: 'On the calendar: Lunch with Mike, Fri, 12 PM to 1 PM' })
    expect(r.w.posted.filter((m) => m.type === 'expect').at(-1)).toMatchObject({ choosing: false, open: false })
  })

  it('nothing of it is sent in a call, nor with any wording turned off', async () => {
    const r = listening({ voice: VOICED })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear('put lunch with Mike on Friday')
    r.w.calls = ['Zoom']
    const n = r.w.prompts.length
    await r.hear('around noon')
    expect(r.w.prompts.length).toBe(n)
    r.w.calls = []
    r.set({ any: false })
    await pass(20 * SEC)
    await r.hear('put lunch with Mike on Friday')
    expect([r.w.prompts.length, r.w.rooms.length]).toEqual([n, 1])
  })

  it('never mind and undo stop it; turned off or into a lesson, it comes to nothing', async () => {
    for (const how of ['never mind', 'undo', 'off', 'lesson'] as const) {
      const r = listening({ voice: VOICED })
      reads(r, due, { ms: 3000 })
      await r.hear('the report has to be done by Friday')
      await pass(1000)
      if (how === 'off') r.set({ on: false })
      else if (how === 'lesson') r.service.teach(true)
      else await r.hear(how)
      await pass(5000)
      expect(r.engine.state.entries.find((e) => e.title === 'Report')!.due ?? null, how).toBeNull()
      expect(r.service.light().thinking, how).toBe(false)
      expect(r.w.boards.map((b) => b?.says).filter(Boolean), how).toEqual(how === 'off' || how === 'lesson' ? ['Working on it'] : ['Working on it', 'Never mind'])
    }
  })

  it('sends words to its makers once they said yes to them, and says whether they went', async () => {
    const r = listening({ voice: VOICED })
    reads(r, { do: [{ op: 'feedback', text: 'The eye is too small.' }] })
    await r.hear('tell the people who make you that the eye is too small')
    expect(board(r)).toMatchObject({ kind: 'confirm', says: 'Send this to Mayorly\'s makers: "The eye is too small."?' })
    // A "yes" that was begun before the question was there was said to somebody else.
    await r.hear('yes')
    await pass(0)
    expect(r.w.letters).toEqual([])
    await pass(1500)
    await r.hear('yes')
    await pass(0)
    expect([r.w.letters, board(r)?.says]).toEqual([['The eye is too small.'], 'Sent. Thank you'])
    expect(r.w.logged.join(' ')).not.toMatch(/eye/)
    r.w.letter = 'the server answered 500'
    await r.hear('tell the people who make you that the eye is too small')
    await pass(1500)
    await r.hear('yes')
    await pass(0)
    expect(board(r)?.says).toBe('Not sent: the server answered 500')
  })

  it('adds a line as it was said when nobody answers what is asked about it, but not over an answer that was begun in time', async () => {
    const line = 'lunch with Mike on Friday'
    const r = listening({ voice: VOICED })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear(`add ${line}`)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?' })
    await pass(15 * SEC + 200)
    // It is off the screen, and an answer may still be on its way.
    expect(r.w.captured).toEqual([])
    await pass(5 * SEC)
    expect(r.w.captured).toEqual([line])
    expect(board(r)?.says).toBe(`Added: ${line}`)
    const late = listening({ voice: VOICED })
    reads(late, { ask: 'What time on Friday?' })
    await late.hear(`add ${line}`)
    await pass(17 * SEC)
    reads(late, { do: [{ op: 'add_event', title: 'Lunch with Mike', start: '2026-12-25T12:00', minutes: 60 }] })
    await late.hear('oh, around noon', { ms: 2200, lag: 400 })
    await pass(20 * SEC)
    expect([late.w.captured, late.engine.state.calendar.events.map((e) => e.title)]).toEqual([[], ['Lunch with Mike']])
  })

  it('the question says that it is at the answer, its time waiting, and goes on asking where that was none', async () => {
    const r = listening({ voice: VOICED })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear('put lunch with Mike on Friday')
    await pass(3 * SEC)
    const until = board(r)!.until
    reads(r, {}, { ms: 4000 })
    await r.hear('who left the door open')
    await pass(500)
    expect(board(r)).not.toHaveProperty('busy', true)
    await pass(500)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', busy: true })
    expect(board(r)!.until).toBeGreaterThan(Date.now() + 10 * SEC)
    await pass(3500)
    // The four seconds that took are not taken from the person.
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', until: until + 4 * SEC })
    expect(board(r)!.busy).toBeUndefined()
    // Said as its time ends.
    await pass(board(r)!.until - Date.now() - 500)
    reads(r, {}, { ms: 5000 })
    await r.hear('is that the phone')
    await pass(4 * SEC)
    expect(board(r)).toMatchObject({ kind: 'ask', busy: true })
    // Nor is there no time left to say it again.
    await pass(1100)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?' })
    expect(board(r)!.until - Date.now()).toBeGreaterThan(2500)
    // A room that talks on keeps it up for twenty seconds more, and not for good.
    const from = Date.now()
    while ((board(r)?.until ?? 0) > Date.now() && Date.now() - from < 60 * SEC) {
      await r.hear('and then she said that it was fine')
      await pass(2500)
    }
    expect(Date.now() - from).toBeLessThan(25 * SEC)
    expect(r.w.boards.filter((b) => b?.kind === 'line')).toEqual([])
  })

  it('stays on the screen for as long as it can be answered, also where that was read before anybody was told', async () => {
    const r = listening({ voice: VOICED })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear('put lunch with Mike on Friday')
    await pass(3 * SEC)
    const until = board(r)!.until
    reads(r, {}, { ms: 600 })
    await r.hear('who left the door open')
    await pass(1000)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', until: until + 600 })
    expect(r.w.boards.some((b) => b?.busy)).toBe(false)
  })

  it('is asked to its end out loud while an AI reads what was said before it began, and waits after that', async () => {
    const r = listening({ voice: { ...VOICED, talk: true } })
    reads(r, { ask: 'What time on Friday?' })
    await r.hear('put lunch with Mike on Friday')
    await pass(0)
    reads(r, {}, { ms: 4000 })
    await r.hear('is that the phone')
    await pass(1000)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', saying: -1 })
    expect(r.aloud()).toMatchObject({ hushed: false, times: 1 })
    await r.done()
    expect(board(r)).toMatchObject({ kind: 'ask', busy: true })
    await pass(4 * SEC)
    expect(board(r)).toMatchObject({ kind: 'ask', says: 'What time on Friday?', ms: 15 * SEC })
    expect(board(r)!.busy).toBeUndefined()
    expect(board(r)!.until - Date.now()).toBeGreaterThan(13 * SEC)
  })

  it("a stranger's no is no answer of theirs, and ends nothing it is at", async () => {
    const r = listening({ voice: { ...VOICED, mine: true }, print: { mean: ME, n: 8 } })
    reads(r, due, { ms: 3000 })
    await r.hear('the report has to be done by Friday')
    await pass(500)
    for (const words of ['no', 'never mind', 'cancel that', 'undo']) await r.hear(words, { who: TV })
    await pass(4000)
    expect(r.engine.state.entries.find((e) => e.title === 'Report')!.due).not.toBeNull()
  })

  it('goes on listening while a message goes out', async () => {
    const r = listening({ voice: VOICED })
    start(r, 'Report')
    reads(r, { do: [{ op: 'feedback', text: 'The eye is too small.' }] })
    await r.hear('tell the people who make you that the eye is too small')
    r.w.post = 6000
    await pass(1500)
    await r.hear('yes')
    await pass(1000)
    expect(r.service.light().thinking).toBe(true)
    await r.hear('switch to the dishes')
    expect(r.title()).toBe('Dishes')
    await pass(6000)
    expect([r.w.letters, board(r)?.says ?? r.w.said.at(-1)]).toEqual([['The eye is too small.'], 'Sent. Thank you'])
  })

  it('leaves a question up that came while it was at something, and says the rest beside the pet', async () => {
    const r = listening({ voice: VOICED })
    reads(r, due, { ms: 4000 })
    await r.hear('the report has to be done by Friday')
    await pass(1000)
    await r.hear("switch to Baldur's Gate")
    expect(board(r)).toMatchObject({ kind: 'choose' })
    await pass(3500)
    expect(board(r)).toMatchObject({ kind: 'choose' })
    expect(r.w.said.at(-1)).toBe('Report: due Fri')
    await r.hear('the second one')
    expect(r.title()).toMatch(/^Baldur's Gate/)
  })

  it('counts as this person at this computer: it takes the desk as anything they do does, but for what is only this one\'s', async () => {
    const r = listening({ voice: VOICED })
    start(r, 'Report')
    const at = r.engine.state.desk.device!.at
    await pass(5000)
    reads(r, { do: [{ op: 'settings', computer: { tips: { on: false } } }] })
    await r.hear('no more tips please, I know the keys')
    expect([r.engine.state.settings.tips.on, r.engine.state.desk.device!.at]).toEqual([false, at])
    reads(r, due)
    await r.hear('the report has to be done by Friday')
    expect(r.engine.state.desk.device!.at).toBeGreaterThan(at)
    await r.hear('undo')
    await r.hear('undo')
    expect(r.engine.state.entries.find((e) => e.title === 'Report')!.due ?? null).toBeNull()
  })
})

describe('out loud', () => {
  const GATE = ['Which one?', "One, Baldur's Gate 3.", "Two, Baldur's Gate stream."]
  const asking = async (o: Parameters<typeof room>[0] = {}) => {
    const r = listening({ ...o, voice: { talk: true, ...o.voice } })
    start(r, 'Report')
    await r.hear("switch to Baldur's Gate")
    return r
  }
  const board = (r: Room) => r.w.boards.at(-1)

  it('asks, and reads the choices: the one being said stands out, and the time to answer begins when it is done', async () => {
    const r = await asking()
    expect(r.w.made.slice(-3)).toEqual(GATE)
    expect(r.aloud()).toEqual({ pieces: [0, 1, 2], all: true, hushed: false, times: 1 })
    expect(board(r)).toMatchObject({ kind: 'choose', saying: -1 })
    r.says(0)
    r.says(1)
    expect(board(r)).toMatchObject({ saying: 0 })
    r.says(2)
    expect(board(r)).toMatchObject({ saying: 1 })
    // It takes longer over it than there would be to answer: the question is still open.
    await pass(8500)
    expect(board(r)).toMatchObject({ kind: 'choose', saying: 1 })
    await r.done()
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000, ms: 8000 })
    expect(board(r)).not.toHaveProperty('saying')
    await pass(7000)
    await r.hear('the second one')
    expect(r.title()).toBe("Baldur's Gate stream")
  })

  it('nobody answers: it closes eight seconds after the last word', async () => {
    const r = await asking()
    r.says(2)
    await r.done()
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
    // Begun in time counts, however long it takes.
    await pass(10 * SEC)
    await r.hear('the second one')
    expect(r.title()).toBe('Report')
  })

  it('answered in the middle of it: it is silent, and does as it was told', async () => {
    const r = await asking()
    r.says(0)
    r.says(1)
    await r.cuts()
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
    await r.hear('the second one', { own: 0.1 })
    expect(r.title()).toBe("Baldur's Gate stream")
    r.w.ear!({ type: 'after' })
    await pass(3 * SEC)
    expect(r.aloud().times).toBe(1)
  })

  it('another command in the middle of it is done in its place', async () => {
    const r = await asking()
    r.says(1)
    await r.cuts()
    await r.hear('switch to the dishes', { own: 0.1 })
    expect([r.title(), board(r)]).toEqual(['Dishes', null])
    r.w.ear!({ type: 'after' })
    await pass(0)
    expect(r.aloud().times).toBe(1)
  })

  it('nobody knows what was said into it: it asks again and leaves a moment, then what is left; twice, and then the question stays on the screen', async () => {
    const r = await asking()
    r.says(0)
    r.says(1)
    for (const times of [2, 3]) {
      await r.cuts()
      await pass(700)
      r.w.ear!({ type: 'after' })
      await pass(0)
      expect(r.aloud()).toEqual({ pieces: [0, 1, 2], all: true, hushed: false, times })
      expect(r.w.talk.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-3)).toEqual([400, 3000, 400])
      expect(board(r)).toMatchObject({ saying: -1 })
      r.says(1)
    }
    await r.cuts()
    r.w.ear!({ type: 'after' })
    await pass(0)
    expect(r.aloud().times).toBe(3)
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
  })

  it('talk in the middle of it is let go, and it goes on; not while an AI still reads what was said', async () => {
    const r = await asking()
    r.says(1)
    await r.cuts()
    await r.hear('and then she said that it was fine', { own: 0.02 })
    r.w.ear!({ type: 'after' })
    await pass(0)
    // That was plain enough, and for somebody else: from where it was.
    expect(r.aloud()).toMatchObject({ pieces: [1, 2], times: 2 })
    r.says(1)
    // Now with a reader that takes its time.
    r.w.reader = 'Claude'
    r.w.calls = []
    let answer: (x: null) => void = () => {}
    r.w.read = () => new Promise((yes) => (answer = yes))
    await r.cuts()
    void r.hear('could you maybe take me to the other one', { own: 0.05 })
    await pass(10)
    r.w.ear!({ type: 'after' })
    await pass(400)
    expect(r.w.rooms).toHaveLength(1)
    expect(r.aloud().times).toBe(2)
    answer(null)
    await pass(10)
    expect(r.aloud().times).toBe(3)
  })

  it('never into a call, nor where the computer cannot tell: the question shows, and its time runs', async () => {
    for (const calls of [['zoom.us'], null]) {
      const r = listening({ voice: { talk: true } })
      r.w.calls = calls
      await r.hear("switch to Baldur's Gate")
      expect(r.w.talk).toEqual([])
      expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
      await r.hear('the second one')
      expect(r.title()).toBe("Baldur's Gate stream")
    }
  })

  it('in a call that others may read, it still says nothing', async () => {
    const r = listening({ voice: { talk: true, anyInCalls: true } })
    r.w.calls = ['zoom.us']
    await r.hear("switch to Baldur's Gate")
    expect(r.w.talk).toEqual([])
  })

  it('waits for whoever is speaking, for a moment', async () => {
    const r = listening({ voice: { talk: true } })
    r.w.free = false
    await r.hear("switch to Baldur's Gate")
    await pass(500)
    expect(r.w.posted.at(-1)).toEqual({ type: 'turn' })
    expect(r.w.talk).toEqual([])
    r.w.ear!({ type: 'turn' })
    await pass(0)
    expect(r.aloud().pieces).toEqual([0, 1, 2])
  })

  it('a computer with no voice asks as before', async () => {
    const r = listening({ voice: { talk: true } })
    r.w.sound = async () => null
    await r.hear("switch to Baldur's Gate")
    expect(r.w.talk).toEqual([])
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
    // One that takes too long as well.
    const slow = listening({ voice: { talk: true } })
    slow.w.sound = () => new Promise(() => {})
    await slow.hear("switch to Baldur's Gate")
    await pass(3100)
    expect(slow.w.talk).toEqual([])
    expect(board(slow)).toMatchObject({ kind: 'choose', until: Date.now() + 7900 })
  })

  it('a page that never says it is done does not leave the question open for ever', async () => {
    const r = await asking()
    r.says(0)
    await pass(10 * SEC)
    expect(r.aloud().hushed).toBe(true)
    expect(board(r)!.until - Date.now()).toBeLessThan(8000)
    await pass(10 * SEC)
    await r.hear('the second one')
    expect(r.title()).toBe('Report')
  })

  it('shut up: it is silent, the question stays, and at any other time it is said to somebody else', async () => {
    const r = await asking()
    r.says(1)
    await r.cuts()
    await r.hear('shut up', { own: 0.1 })
    r.w.ear!({ type: 'after' })
    await pass(100)
    expect(r.aloud().times).toBe(1)
    expect(board(r)).toMatchObject({ kind: 'choose' })
    expect(r.engine.state.settings.voice.talk).toBe(true)
    await r.hear('the first one')
    expect(r.title()).toBe("Baldur's Gate 3")
    const [title, rooms] = [r.title(), r.w.rooms.length]
    r.w.reader = 'Claude'
    r.w.calls = []
    await pass(MIN)
    await r.hear('shut up')
    expect([r.title(), r.w.rooms.length, r.engine.state.settings.voice.talk]).toEqual([title, rooms, true])
  })

  it('the microphone goes in the middle of its question: it goes on asking with the next one', async () => {
    const r = await asking()
    r.says(0)
    r.says(1)
    r.w.mic!({ type: 'lost' })
    await r.done(true)
    await pass(700)
    expect(r.aloud().times).toBe(1)
    r.w.mic!({ type: 'open', mic: 'Headset', out: 'Headset' })
    await pass(100)
    expect(r.aloud()).toMatchObject({ times: 2, pieces: [1, 2], all: true })
    // One that is opened again later has nothing to go on with.
    await r.done()
    await pass(9_000)
    r.w.mic!({ type: 'open', mic: 'MacBook Pro Microphone', out: 'MacBook Pro Speakers' })
    await pass(100)
    expect(r.aloud().times).toBe(2)
  })

  it('an answer said out loud is no part of a question on the screen: that keeps its own time', async () => {
    const r = await asking({ voice: { talk: true, speak: true } })
    r.says(0)
    await r.done()
    const until = board(r)!.until
    expect(until).toBe(Date.now() + 8000)
    // Something it answers without closing the question: nothing does by itself, but "talk again" would.
    r.set({ talk: false })
    await r.hear('you can talk again', { own: 0.1 })
    expect(r.w.made.at(-1)).toBe('Asks out loud again')
    r.says(0)
    expect(board(r)).toMatchObject({ kind: 'choose', until })
    await r.done()
    expect(board(r)).toMatchObject({ kind: 'choose', until })
    await pass(10 * SEC)
    await r.hear('the second one')
    expect(r.title()).toBe('Report')
  })

  it('looking for a name it says no more of the question before it, and looks for as long as it would', async () => {
    const r = await asking()
    r.w.pick = () => new Promise((yes) => setTimeout(() => yes(0), 9_500))
    await r.hear('switch to the moon landing')
    expect(board(r)).toMatchObject({ kind: 'line', says: 'Looking for the moon landing' })
    expect(r.aloud().hushed).toBe(true)
    await pass(10 * SEC)
    expect(r.title()).not.toBe('Report')
  })

  it('"switch to the", said into it, waits for the name: it reads out nothing meanwhile', async () => {
    const r = await asking()
    r.says(1)
    await r.cuts()
    await r.hear('switch to the', { own: 0.1 })
    r.w.ear!({ type: 'after' })
    await pass(100)
    expect(r.aloud().times).toBe(1)
    await r.hear('dishes', { own: 0.1 })
    expect(r.title()).toBe('Dishes')
  })

  it('an answer it says out loud is stopped as well, also before its first sound', async () => {
    const r = listening({ voice: { talk: true, speak: true } })
    start(r, 'Report')
    await r.hear("what's on")
    expect(r.aloud().times).toBe(1)
    await r.hear('shut up', { own: 0.1 })
    expect(r.aloud().hushed).toBe(true)
    expect(r.engine.state.settings.voice.talk).toBe(true)
  })

  it('told so before its first sound, the question has its eight seconds and closes', async () => {
    for (const line of ['shut up', 'stop', 'shut up forever']) {
      const r = await asking()
      r.service.watch(true)
      await r.hear(line)
      expect(board(r), line).toMatchObject({ kind: 'choose', until: Date.now() + 8000, ms: 8000 })
      if (line !== 'shut up forever') expect(r.w.status!.recent[0]).toMatchObject({ did: 'Quiet for now' })
      // An answer that began in time still counts, so a bit more than that.
      await pass(10 * SEC)
      const title = r.title()
      await r.hear('the second one')
      expect(r.title(), line).toBe(title)
    }
  })

  it('shut up forever: it never asks out loud again, still shows and still listens; talk again brings it back', async () => {
    const r = await asking()
    r.says(1)
    await r.cuts()
    await r.hear('shut up forever', { own: 0.1 })
    expect(r.engine.state.settings.voice.talk).toBe(false)
    expect(board(r)).toMatchObject({ kind: 'choose' })
    r.w.ear!({ type: 'after' })
    await pass(100)
    expect(r.aloud().times).toBe(1)
    await r.hear('the first one')
    expect(r.title()).toBe("Baldur's Gate 3")
    start(r, 'Report')
    await r.hear("switch to Baldur's Gate")
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
    expect(r.aloud().times).toBe(1)
    await r.hear('talk again')
    expect(r.engine.state.settings.voice.talk).toBe(true)
    await r.hear('never mind')
    await r.hear("switch to Baldur's Gate")
    expect(r.aloud().times).toBe(2)
  })

  it('its key turns it off, in the middle of a question too, and on again', async () => {
    const r = await asking()
    r.says(1)
    r.service.talks()
    expect(r.w.said.at(-1)).toBe('Narration off: voice asks without a sound')
    expect(r.aloud().hushed).toBe(true)
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() + 8000 })
    expect(r.w.readied.at(-1)).toBe(false)
    r.service.talks()
    expect(r.w.said.at(-1)).toBe('Narration on: voice asks out loud')
    expect(r.w.readied.at(-1)).toBe(true)
    r.set({ on: false })
    r.service.talks()
    expect(r.w.said.at(-1)).toBe('Voice is off: turn it on in Settings')
    expect(r.engine.state.settings.voice.talk).toBe(true)
  })

  it('its own voice is nobody: somewhat alike, and with the words it was saying just then', async () => {
    const r = await asking()
    r.service.watch(true)
    r.says(1)
    await pass(500)
    await r.cuts()
    // What it was reading out just then, and what it had not come to yet.
    await r.hear("Baldur's Gate 3", { own: 0.45, ms: 400, lag: 50 })
    expect([r.title(), r.service.status().recent[0].did]).toEqual(['Report', 'Its own voice'])
    await r.hear("Baldur's Gate stream", { own: 0.45, ms: 400, lag: 50 })
    expect(r.title()).toBe("Baldur's Gate stream")
  })

  it('somebody who sounds just like it is somebody: by the voice alone nobody can tell, and it may be theirs', async () => {
    const r = await asking()
    r.says(1)
    await pass(1500)
    await r.cuts()
    await r.hear('first one', { own: 0.85 })
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  // The founder's words, on 2026-12-24, into the first of the choices (MAYOR-94).
  it.each(['first one', 'yes, first one', 'hey, first one', 'hey, first one, dude', 'One, the first one', 'Add the first one.'])('"%s" said into the first choice is that one, and it reads no further', async (words) => {
    const r = await asking()
    r.says(0)
    r.says(1)
    await pass(600)
    await r.cuts()
    await r.hear(words, { own: 0.1, ms: 700, lag: 200, sure: 0.45 })
    expect(r.title()).toBe("Baldur's Gate 3")
    r.w.ear!({ type: 'after' })
    await pass(12 * SEC)
    expect(r.aloud().times).toBe(1)
  })

  it('a word short enough to be over before it was sure of anybody counts when it is plainly an answer', async () => {
    const r = await asking()
    r.says(0)
    r.says(1)
    await pass(1200)
    await r.hear('Two.', { own: 0, perhaps: true, ms: 700, lag: 0, sure: 0.6, who: null })
    expect([r.title(), r.aloud().hushed]).toEqual(["Baldur's Gate stream", true])
  })

  it('and not when it was its own just then, nor is anything else guessed at; "one", which "the second one" ends with, is asked about', async () => {
    const r = await asking()
    r.w.reader = 'Claude'
    r.w.calls = []
    const short = { own: 0, perhaps: true, ms: 500, lag: 0, sure: 0.6, who: null }
    for (const i of [0, 1, 2]) {
      r.says(i)
      await pass(i < 2 ? 1400 : 200)
    }
    await r.hear('Two.', short)
    await r.hear('yes', short)
    await r.hear('switch to the dishes', short)
    expect([r.title(), r.aloud()]).toEqual(['Report', { pieces: [0, 1, 2], all: true, hushed: false, times: 1 }])
    await pass(1200)
    await r.hear('One.', short)
    expect([r.title(), r.aloud().hushed, board(r)!.kind]).toEqual(['Report', true, 'choose'])
    await pass(SEC)
    expect(r.aloud()).toMatchObject({ pieces: [0, 2], times: 2 })
    expect(r.w.rooms).toEqual([])
    await r.hear('one')
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  it('a yes too short to be sure of anybody is asked about once, and said again it is the answer; with several to choose from it is said to somebody else', async () => {
    const short = { own: 0, perhaps: true, ms: 400, lag: 0, sure: 0.7, who: null }
    for (const [word, on] of [['yes', 'Dishes'], ['Yeah.', 'Dishes'], ['no', 'Report']] as const) {
      const r = listening({ voice: { talk: true, sure: 'careful' } })
      start(r, 'Report')
      r.w.reader = 'Claude'
      r.w.calls = []
      r.w.read = async (room) => ({ steps: stepsOf(`go ${room.tasks.findIndex((t) => t.title === 'Dishes') + 1}`, room)!, model: 'haiku', ms: 300 })
      await r.hear('i want to do the dishes one now')
      await pass(SEC)
      expect(board(r)).toMatchObject({ says: 'Did you mean Dishes?' })
      r.says(0)
      await pass(600)
      await r.hear(word, short)
      expect([r.title(), r.aloud().hushed, board(r)?.says], word).toEqual(['Report', true, 'Did you mean Dishes?'])
      await pass(1100)
      expect(r.aloud(), word).toMatchObject({ pieces: [0], hushed: false, times: 2 })
      r.says(0)
      await pass(600)
      await r.hear(word, short)
      expect([r.title(), r.aloud().hushed], word).toEqual([on, true])
    }
    const r = await asking()
    r.says(0)
    r.says(1)
    await pass(600)
    await r.hear('yes', short)
    expect([r.title(), r.aloud().hushed]).toEqual(['Report', false])
  })

  it.each([['Stop.', 'Did you mean Dishes?'], ['stop it', 'Did you mean Dishes?'], ['Never mind.', 'Never mind']] as const)('"%s" into a question that takes a yes or a no makes it quiet, and it stays so', async (word, says) => {
    const r = listening({ voice: { talk: true, sure: 'careful' } })
    start(r, 'Report')
    r.w.reader = 'Claude'
    r.w.calls = []
    r.w.read = async (room) => ({ steps: stepsOf(`go ${room.tasks.findIndex((t) => t.title === 'Dishes') + 1}`, room)!, model: 'haiku', ms: 300 })
    await r.hear('i want to do the dishes one now')
    await pass(SEC)
    r.says(0)
    await pass(600)
    await r.hear(word, { own: 0, perhaps: true, ms: 400, lag: 0, sure: 0.7, who: null })
    expect([r.title(), r.aloud().hushed, board(r)?.says]).toEqual(['Report', true, says])
    await pass(1500)
    expect(r.aloud()).toMatchObject({ hushed: true, times: 1 })
  })

  it('"first" alone may be how "first of all" begins: held back it is asked about once as well', async () => {
    const short = { own: 0, perhaps: true, ms: 400, lag: 0, sure: 0.7, who: null }
    const r = await asking()
    r.says(0)
    r.says(1)
    r.says(2)
    await pass(600)
    await r.hear('First,', short)
    expect([r.title(), r.aloud().hushed]).toEqual(['Report', true])
    await pass(1100)
    r.says(0)
    await pass(600)
    await r.hear('First.', short)
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  // What is over when they begin takes nothing away from it (the review of MAYOR-94: "One." was refused for two seconds).
  it.each([['One.', 0], ['One.', 1], ['first', 0], ['the second', 1], ['option two', 1], ["I'll take two", 1]] as const)('"%s" said as the last choice is over, or in the moment it leaves for an answer, is that one', async (words, at) => {
    const wants = /one|first/i.test(words) ? "Baldur's Gate 3" : "Baldur's Gate stream"
    const own = { own: 0.1, ms: 500, lag: 340, sure: 0.45 }
    const r = await asking()
    if (at) {
      // Asked again, with three seconds of room after the question.
      r.says(0)
      r.says(1)
      await pass(500)
      await r.cuts()
      await r.hear('and one', { ...own, lag: 100 })
      r.w.ear!({ type: 'after' })
      await pass(0)
      expect(r.aloud().times).toBe(2)
      r.says(0)
      await pass(2000)
    } else {
      r.says(0)
      r.says(1)
      r.says(2)
      await pass(1000)
      await r.done()
      await pass(1200)
    }
    await r.hear(words, own)
    expect(r.title(), words).toBe(wants)
  })

  it('and what a recognizer makes of the "hey" before it is no line to add, a moment after the list', async () => {
    const r = await asking()
    r.says(0)
    r.says(1)
    r.says(2)
    await pass(1000)
    await r.done()
    await pass(1200)
    const n = r.engine.state.entries.length
    await r.hear('Add the second one.', { own: 0.1, ms: 700, lag: 340, sure: 0.5 })
    expect([r.title(), r.engine.state.entries.length]).toEqual(["Baldur's Gate stream", n])
  })

  it('and what it fell silent for was said into it, though its words are found only from there on', async () => {
    const r = await asking()
    r.says(0)
    await pass(1400)
    r.says(1)
    await pass(600)
    await r.cuts()
    await pass(700)
    // From 200 ms after it was silent: "the second one", of which that much is left.
    await r.hear('one', { own: 0.1, ms: 400, lag: 100, sure: 0.8 })
    expect(r.title()).toBe('Report')
    await pass(200)
    await r.hear('one', { own: 0.1, ms: 400, lag: 100, sure: 0.8 })
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  it('a bare "no" into the choices is asked about once more, and said again it ends them, held back or not', async () => {
    for (const short of [false, true]) for (const plain of ['No.', 'Oh.']) {
      const r = await asking()
      const no = async (piece: number) => {
        r.says(piece)
        await pass(700)
        if (short) await r.hear('No.', { plain, own: 0, perhaps: true, ms: 400, lag: 0, sure: 0.7, who: null })
        else {
          await r.cuts()
          await r.hear('No.', { plain, own: 0.05, ms: 400, lag: 100, sure: 0.7 })
          await pass(600)
          r.w.ear!({ type: 'after' })
        }
        await pass(1300)
      }
      const times = r.aloud().times
      await no(0)
      // Of what was held back nobody knows that it was a word at all, unless both hearings say so.
      const asked = !short || plain === 'No.'
      expect([board(r) !== null && r.aloud().times - times, short, plain]).toEqual([asked ? 1 : 0, short, plain])
      if (!asked) continue
      await no(r.aloud().pieces.at(-1)!)
      expect([board(r)?.says ?? null, short, plain]).toEqual(['Never mind', short, plain])
    }
  })

  it('its own voice is known by its words where they are numbers', async () => {
    for (const [a, b, own] of [['Chapter 13', 'Chapter 14', 'chapter thirteen'], ['Taxes 2025', 'Taxes 2026', 'taxes twenty twenty five'], ['Area 51 tickets', 'Area 52 tickets', 'area fifty-one tickets']]) {
      const r = listening({ seed: (run) => [a, b].forEach((t) => run({ type: 'entry/capture', text: `legal: ${t}` })), voice: { talk: true } })
      start(r, 'Report')
      await r.hear(`switch to ${a.split(' ')[0]}`)
      expect(board(r)!.options.map((o) => o.title)).toEqual([a, b])
      r.says(1)
      await pass(500)
      await r.cuts()
      await r.hear(own, { own: 0.75, ms: 900, lag: 50, sure: 0.6 })
      expect(r.title(), own).toBe('Report')
    }
  })

  it('a name that shares words with the one it is reading is that name, not a number of what is left of it', async () => {
    const IEM = ['IEM 12/8', 'IEM 12/7', 'IEM 12/6', 'IEM 12/5', 'IEM 12/4']
    const seed: NonNullable<Parameters<typeof listening>[0]>['seed'] = (run) => IEM.forEach((t) => run({ type: 'entry/capture', text: `legal: ${t}` }))
    for (const [words, wants] of [['IEM twelve five', 'IEM 12/5'], ['twelve five', 'IEM 12/5'], ['yes, IEM twelve four', 'IEM 12/4'], ['One, first one', 'IEM 12/8'], ['Two, please', 'IEM 12/7']] as const) {
      const r = listening({ seed, voice: { talk: true } })
      start(r, 'Report')
      await r.hear('switch to IEM')
      expect(board(r)!.options.map((o) => o.title)).toEqual(IEM)
      const at = words.startsWith('Two') ? 2 : 1
      for (let i = 0; i <= at; i++) {
        r.says(i)
        await pass(i < at ? 1400 : 900)
      }
      await r.cuts()
      await r.hear(words, { own: 0.1, ms: 800, lag: 100, sure: 0.8 })
      expect(r.title(), words).toBe(wants)
    }
  })

  it('"switch to" and a name barely heard, said into it, moves nothing by a guess: it is asked about', async () => {
    const r = await asking()
    r.w.reader = 'Claude'
    r.w.calls = []
    r.w.pick = async () => 1
    r.w.read = async (room) => ({ steps: stepsOf(`go ${room.tasks.findIndex((t) => t.title === 'Dishes') + 1}`, room)!, model: 'haiku', ms: 300 })
    r.says(0)
    r.says(1)
    await pass(1000)
    await r.cuts()
    await r.hear('switch to the wash up', { own: 0.1, ms: 700, lag: 100, sure: 0.3 })
    await pass(SEC)
    expect([r.title(), board(r)?.says]).toEqual(['Report', 'Did you mean Dishes?'])
  })

  it('no AI is begun on a scrap of what was said into it, and on more than that once, its own words in front or not', async () => {
    const r = await asking()
    r.w.reader = 'Claude'
    r.w.calls = []
    r.w.read = async (room) => ({ steps: stepsOf(`go ${room.tasks.findIndex((t) => /stream/.test(t.title)) + 1}`, room)!, model: 'haiku', ms: 300 })
    r.says(0)
    r.says(1)
    await pass(900)
    await r.cuts()
    const soon = (text: string, sure: number) => r.w.ear!({ type: 'soon', text, plain: text, sure, strain: 0, bent: 0, who: ME, ms: 800 })
    soon("Hey, what's on you?", 0.41)
    await pass(100)
    expect(r.w.rooms).toEqual([])
    const words = 'Baldurs could you take me to the streaming one'
    soon(words, 0.8)
    await pass(100)
    await r.hear(words, { own: 0.1, ms: 900, lag: 100, sure: 0.8, who: ME })
    await pass(SEC)
    expect(r.w.rooms).toHaveLength(1)
    expect(r.title()).toBe("Baldur's Gate stream")
  })

  it('half of something said into it is no answer, and no AI is asked what it might have been', async () => {
    const r = await asking()
    r.w.reader = 'Claude'
    r.w.calls = []
    r.says(0)
    r.says(1)
    await pass(1500)
    await r.cuts()
    for (const [words, sure] of [['and one', 0.57], ['to one', 0.25], ['Number two One.', 0.2], ['no', 0.25], ["Hey, what's on you?", 0.41]] as const) await r.hear(words, { own: 0.1, ms: 500, lag: 100, sure })
    // The two that read it do not agree.
    await r.hear('first one', { plain: 'last one', own: 0.1, ms: 500, lag: 100, sure: 0.4, strain: 0.5 })
    expect([r.title(), r.w.rooms, board(r)!.kind]).toEqual(['Report', [], 'choose'])
    r.w.ear!({ type: 'after' })
    await pass(0)
    expect(r.aloud()).toMatchObject({ pieces: [0, 1, 2], times: 2 })
  })

  it('says in the log how late everything came when its page had fallen behind the microphone, and goes on as it was', async () => {
    const r = await asking()
    r.w.mic!({ type: 'behind', late: 93, lost: 12 })
    expect(r.w.logged.at(-1)).toBe('[voice] everything came 93 ms late by now: caught up with the microphone')
    r.w.mic!({ type: 'behind', late: 132, lost: 1908 })
    expect(r.w.logged.at(-1)).toBe('[voice] everything came 132 ms late by now, and 1908 ms of it were lost: caught up with the microphone')
    expect([r.service.status().phase, board(r)!.kind]).toEqual(['on', 'choose'])
  })

  it('says in the log how its voice came back, in numbers', async () => {
    const r = await asking()
    const back = { type: 'returned', windows: 90, back: -19.6, room: -48.3, least: -14.2, late: 118.4, clean: false, fits: null, slips: 0, doubts: 1, most: 14, near: true } as const
    r.w.ear!(back)
    r.w.ear!({ ...back, fits: 0.9912, slips: 2, near: false })
    r.w.ear!({ ...back, late: null, least: null, doubts: 0, most: 0, near: false })
    r.w.ear!({ ...back, least: null, doubts: 0, most: 0, near: false })
    r.w.ear!({ ...back, clean: true, doubts: 2 })
    expect(r.w.logged.filter((l) => l.includes('its own voice came back')).map((l) => l.replace('[voice] ', ''))).toEqual([
      'its own voice came back at -20 dB in a room of -48 dB, 118 ms late, with -14 dB of it left at best; 1 doubt, 14 at the most, somebody spoke',
      'its own voice came back at -20 dB in a room of -48 dB, 118 ms late, which changed 2 times, as in the room it knew by 0.991, with -14 dB of it left at best; 1 doubt, 14 at the most',
      'its own voice came back at -20 dB in a room of -48 dB, not found in the microphone; 0 doubts, 0 at the most',
      'its own voice came back at -20 dB in a room of -48 dB, 118 ms late; 0 doubts, 0 at the most',
      'its own voice came back at -20 dB in a room of -48 dB, taken out by the browser; 2 doubts, 14 at the most, somebody spoke',
    ])
  })

  it('says in the log that somebody spoke into it where no words came of that, or as it ended', async () => {
    const r = await asking()
    const log = () => r.w.logged.splice(0).map((l) => l.replace('[voice] ', '')).filter((l) => /spoke|no words/.test(l))
    log()
    r.says(1)
    r.w.ear!({ type: 'over', ms: 900 })
    r.w.ear!({ type: 'after' })
    expect(log()).toEqual(['somebody spoke into it after 900 ms', 'no words in what was said into it'])
    await pass(0)
    r.says(1)
    r.w.ear!({ type: 'over', ms: 700 })
    await r.hear('and then she left', { own: 0.1 })
    r.w.ear!({ type: 'after' })
    expect(log()).toEqual(['somebody spoke into it after 700 ms'])
    await pass(500)
    await r.done()
    expect(r.aloud().hushed).toBe(false)
    r.w.ear!({ type: 'over', ms: 2100 })
    r.w.ear!({ type: 'after' })
    r.w.ear!({ type: 'after' })
    expect(log()).toEqual(['somebody spoke as it ended', 'no words in what was said into it'])
  })

  it('what is learned of the room is kept with the microphone and the speakers, and told to the next voice process that opens them', async () => {
    const learned = (windows: number) => ({ room: new Float32Array(2048), left: { same: new Float64Array(12), all: new Float64Array(12), windows } })
    const r = listening({ knows: { 'MacBook Pro Microphone > MacBook Pro Speakers': learned(90), 'MacBook Pro Microphone > Monitor': learned(70) } })
    const rooms = () => r.w.posted.splice(0).flatMap((m) => (m.type === 'room' ? [m.known?.left.windows ?? null] : []))
    expect(rooms()).toEqual([90])
    r.w.ear!({ type: 'room', ...learned(91) })
    expect(r.w.learned.splice(0)).toEqual([['MacBook Pro Microphone > MacBook Pro Speakers', 91]])
    // Other speakers, with the same microphone; then headphones, of which nothing is known.
    r.w.mic!({ type: 'out', out: 'Monitor' })
    expect(rooms()).toEqual([70])
    r.w.ear!({ type: 'room', ...learned(71) })
    r.w.mic!({ type: 'out', out: 'AirPods' })
    expect(rooms()).toEqual([null])
    expect(r.w.learned).toEqual([['MacBook Pro Microphone > Monitor', 71]])
  })

  it('somebody whose voice is like its own is heard once it knows theirs', async () => {
    const r = await asking({ print: voiceprint([ME]) })
    r.says(1)
    await r.cuts()
    await r.hear("Baldur's Gate 3", { own: 0.7 })
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  it('once it knows theirs, an answer into its own voice needs not be as clearly theirs as anything else', async () => {
    // Alike by a quarter, as an answer half drowned is.
    const half = ME.map((x, i) => 0.25 * x + Math.sqrt(1 - 0.25 ** 2) * TV[i])
    const like = (who: number[]) => likeness(voiceprint([ME]), who)
    expect([like(TV) < 0.15, like(half) > 0.2, like(half) < 0.3]).toEqual([true, true, true])
    const r = await asking({ print: voiceprint([ME]) })
    r.says(1)
    await r.cuts()
    for (const [line, who, own] of [['first one', TV, 0.1], ['pause', half, 0.1], ['first one', half, undefined]] as const) {
      await r.hear(line, { who, own })
      expect([line, r.title(), r.engine.state.desk.status]).toEqual([line, 'Report', 'running'])
    }
    await r.hear('first one', { who: half, own: 0.1 })
    expect(r.title()).toBe("Baldur's Gate 3")
  })

  it('at the level Careful it asks about all an AI read, and out loud', async () => {
    const r = listening({ voice: { talk: true, sure: 'careful' } })
    start(r, 'Report')
    r.w.reader = 'Claude'
    r.w.calls = []
    r.w.read = async (room) => ({ steps: stepsOf(`go ${room.tasks.findIndex((t) => t.title === 'Dishes') + 1}`, room)!, model: 'haiku', ms: 500 })
    await r.hear('i want to do the dishes one now')
    await pass(10)
    expect(board(r)).toMatchObject({ says: 'Did you mean Dishes?' })
    expect(r.w.made.at(-1)).toBe('Did you mean Dishes?')
  })

  it('Hey Siri said into its question is hers: it does not go on over her answer', async () => {
    const r = await asking()
    r.says(0)
    await r.cuts()
    await r.hear('hey siri')
    r.w.ear!({ type: 'after' })
    await pass(100)
    expect(r.aloud().times).toBe(1)
  })

  it('what it only guesses at is shown and not said: nobody may have been speaking to it', async () => {
    const r = listening({ voice: { talk: true } })
    start(r, 'Report')
    r.w.reader = 'Claude'
    r.w.calls = []
    r.w.read = async (room) => ({ steps: stepsOf('go 2, 3', room)!, model: 'haiku', ms: 500 })
    await r.hear('switch to something with a gate', { sure: 0.3 })
    await pass(10)
    expect(board(r)).toMatchObject({ kind: 'choose', until: Date.now() - 10 + 8000 })
    expect(r.w.talk).toEqual([])
    await pass(20 * SEC)
    await r.hear('switch to something with a gate')
    await pass(10)
    expect(r.aloud().times).toBe(1)
  })

  it('its answers are said only where that is turned on', async () => {
    const r = listening({ voice: { talk: true } })
    start(r, 'Report')
    await r.hear("what's on")
    expect(r.w.talk).toEqual([])
    const s = listening({ voice: { talk: true, speak: true } })
    start(s, 'Report')
    await s.hear("what's on")
    expect(s.aloud().pieces).toEqual([0])
    // Told to be quiet for good, that goes for its answers as well.
    await s.done()
    await s.hear('shut up forever')
    await s.hear("what's on")
    expect(s.aloud().times).toBe(1)
    await s.hear('talk again')
    await s.done()
    await s.hear("what's on")
    expect(s.aloud().times).toBe(3)
  })

  it('goes silent with the listening, the question and the lesson', async () => {
    for (const ends of [(r: Room) => r.set({ on: false }), (r: Room) => r.service.teach(true), (r: Room) => r.service.toggle()]) {
      const r = await asking()
      r.says(0)
      ends(r)
      await pass(0)
      expect(r.w.talk.some((m) => m.type === 'hush')).toBe(true)
    }
  })

  it('the helper runs while voice listens and may have to say something', async () => {
    const r = listening({ voice: { talk: true } })
    expect(r.w.readied.at(-1)).toBe(true)
    r.set({ talk: false })
    expect(r.w.readied.at(-1)).toBe(false)
    // Its answers are part of its talking.
    r.set({ speak: true })
    expect(r.w.readied.at(-1)).toBe(false)
    r.set({ talk: true })
    expect(r.w.readied.at(-1)).toBe(true)
    r.set({ on: false })
    expect(r.w.readied.at(-1)).toBe(false)
  })
})

describe('two computers in one room', () => {
  type Opts = Parameters<typeof room>[0]
  /** A Mac and a PC on one account, `net` ms from each other: what one sends is taken in by the other. The Mac runs the desk: Dishes, Report before it. */
  async function pair(o: { net?: number; mac?: Opts; pc?: Opts; phone?: boolean } = {}) {
    const mac = room({ id: 'mac', ...o.mac })
    const pc = room({ id: 'pc', ...o.pc, from: mac.engine.state })
    pc.set({ ...o.pc?.voice })
    /** `cut`: nothing gets through; `held`: only what is asked for, as past the tenth news in a minute. */
    const line = { cut: false, held: false }
    const give = (a: Room, b: Room) => {
      const doc = JSON.parse(JSON.stringify(accountCopy(unheld(a.engine.state))))
      setTimeout(() => b.engine.dispatch({ type: 'sync/merge', state: doc, syncedAt: T0 - MIN }), o.net ?? 40)
    }
    const send = (a: Room, b: Room) => () => void (!line.cut && !line.held && give(a, b))
    mac.w.sent = send(mac, pc)
    pc.w.sent = send(pc, mac)
    mac.w.asked = () => void (line.held && give(pc, mac))
    pc.w.asked = () => void (line.held && give(mac, pc))
    for (const title of ['Report', 'Dishes']) {
      start(mac, title)
      await pass(SEC)
    }
    mac.w.sent()
    await pass(SEC)
    mac.up()
    pc.up()
    await pass(SEC)
    if (o.phone) {
      // Somebody took it over on a phone, which listens to nothing.
      const act = (s: MayorlyState, a: Action) => reduce(s, a, { now: Date.now(), newId: () => `ph${++n}`, random: () => 0.5, device: 'phone-1' }).state
      const on = act(act(unheld(mac.engine.state), { type: 'desk/claim', name: 'iPhone' }), { type: 'desk/resume' })
      for (const r of [mac, pc]) r.engine.dispatch({ type: 'sync/merge', state: JSON.parse(JSON.stringify(on)), syncedAt: T0 - MIN })
      expect(mac.engine.state.desk).toMatchObject({ device: { id: 'phone-1' }, heldAt: Date.now() })
    }
    /** Said once, and heard by each this long after it was: the words are the same, the microphones are not. */
    const say = (text: string, after: { mac?: number | null; pc?: number | null; macMore?: Partial<Heard>; pcMore?: Partial<Heard> } = {}) => {
      const to = (r: Room, ms: number | null | undefined, more?: Partial<Heard>) => ms !== null && setTimeout(() => void r.hear(text, { lag: ms ?? 400, ...more }), ms ?? 400)
      to(mac, after.mac, after.macMore)
      to(pc, after.pc, after.pcMore)
    }
    const cleared = (r: Room) => r.engine.state.entries.filter((e) => e.doneAt !== null).map((e) => e.title)
    const both = <T,>(what: (r: Room) => T) => {
      const [a, b] = [what(mac), what(pc)]
      expect(b).toEqual(a)
      return a
    }
    expect(both((r) => r.title())).toBe('Dishes')
    return { mac, pc, say, cleared, both, line, runs: () => both((r) => r.engine.state.desk.device!.id) }
  }

  const OFFSETS = [[400, 400], [1000, 400], [500, 400], [400, 500], [400, 700], [400, 1100], [400, 1900]]
  it.each([20, 80, 300, 700])('one command is done once, whichever hears it first, %i ms from each other', async (net) => {
    for (const [m, p] of OFFSETS) for (const [line, phone] of [['switch', false], ['done', false], ['add buy eggs', false], ['pause', false], ['switch to the report', false], ['switch', true], ['add buy eggs', true]] as const) {
      const at = `${line}, the Mac after ${m}, the PC after ${p}${phone ? ', a phone runs it' : ''}`
      const x = await pair({ net, phone })
      x.say(line, { mac: m, pc: p })
      await pass(8 * SEC)
      expect(x.runs(), at).toBe('mac')
      const added = x.both((r) => r.engine.state.entries.filter((e) => e.title === 'buy eggs').length)
      expect(x.both(x.cleared), at).toEqual(line === 'done' ? ['Dishes'] : [])
      expect(added, at).toBe(line === 'add buy eggs' ? 1 : 0)
      if (line.startsWith('switch')) expect(x.both((r) => r.title()), at).toBe('Report')
      expect(x.mac.engine.state.desk.status, at).toBe(line === 'pause' ? 'paused' : 'running')
      for (const r of [x.mac, x.pc]) (r.service.stop(), r.engine.stop())
    }
  })


  it('"ask AI" is answered on one of them, and what is said to its window is that one\'s alone', async () => {
    const { mac, pc, say } = await pair()
    say('ask AI how far is the sun')
    await pass(4 * SEC)
    expect([mac.w.asked89.length, pc.w.asked89.length]).toEqual([1, 0])
    say('close it')
    await pass(4 * SEC)
    expect([mac.w.does, pc.w.does]).toEqual([['close'], []])
    say('ask AI')
    await pass(4 * SEC)
    say('how far is the moon')
    await pass(4 * SEC)
    expect([mac.w.asked89.map(([x]) => x), pc.w.asked89]).toEqual([['how far is the sun', 'how far is the moon'], []])
  })

  it('also where the clerk takes its time over a line, and two are said in a row', async () => {
    const x = await pair({ mac: { clerk: 3000 }, pc: { clerk: 3000 } })
    x.say('add buy eggs')
    await pass(1500)
    x.say("what's on")
    await pass(700)
    x.say('done')
    await pass(12 * SEC)
    expect([x.mac.w.captured, x.pc.w.captured]).toEqual([['buy eggs'], []])
    expect(x.both(x.cleared)).toEqual(['Dishes'])
    expect(x.pc.w.boards.filter(Boolean)).toEqual([])
  })

  it('also a name the clerk looks for longer than the other waits', async () => {
    const x = await pair()
    const asked: string[] = []
    for (const r of [x.mac, x.pc]) r.w.pick = () => (asked.push(r.engine.deviceId), new Promise((yes) => setTimeout(() => yes(0), 4000)))
    x.say('switch to the wizard thing')
    await pass(12 * SEC)
    expect(asked).toEqual(['mac'])
    // The switch itself goes out with the sync's own push.
    x.mac.w.sent()
    await pass(SEC)
    expect(x.runs()).toBe('mac')
    expect(x.both((r) => r.title())).not.toBe('Dishes')
  })

  /** Both have an AI to ask, each as quick as said, and it answers this. */
  const minds = (x: Awaited<ReturnType<typeof pair>>, answer: string, mac: number, pc: number) => {
    for (const [r, ms] of [[x.mac, mac], [x.pc, pc]] as const) {
      r.w.reader = 'Claude'
      r.w.read = async (told) => (await new Promise((done) => setTimeout(done, ms)), { steps: stepsOf(answer, told)!, model: 'claude-haiku', ms })
      r.service.look()
    }
  }
  // One that surely is for Mayorly, and one that may well be talk: of that one nobody says that it is being read.
  const SURE = lineOf(LIKELY, 1.01)
  const PERHAPS = lineOf(0.06, LIKELY)
  it.each([20, 300])('what an AI has to read is done once too, whichever of the two is told first, %i ms from each other', async (net) => {
    for (const line of [SURE, PERHAPS]) for (const [answer, title] of [['back', 'Report'], ['add buy eggs', 'Dishes'], ['done', null], ['none', 'Dishes']] as const) {
      for (const [m, p] of [[600, 600], [600, 300], [1500, 300], [2000, 300], [300, 2000], [4000, 300]]) {
        const at = `${line} (${answer}), the Mac's AI ${m} ms, the PC's ${p}`
        const x = await pair({ net })
        minds(x, answer, m, p)
        x.say(line)
        await pass(12 * SEC)
        // What was done goes out with the sync's own push.
        for (const r of [x.mac, x.pc]) (r.w.sent(), await pass(SEC))
        expect(x.both(x.cleared), at).toEqual(answer === 'done' ? ['Dishes'] : [])
        expect(x.both((r) => r.engine.state.entries.filter((e) => e.title === 'buy eggs').length), at).toBe(answer === 'add buy eggs' ? 1 : 0)
        if (title) expect(x.both((r) => r.title()), at).toBe(title)
        // What surely was meant for it is done where the desk is, however long its AI takes.
        if (line === SURE) expect(x.runs(), at).toBe('mac')
        for (const r of [x.mac, x.pc]) (r.service.stop(), r.engine.stop())
      }
    }
  })

  it('a line the first of them lets go in silence is no reason to go ahead of it the next time', async () => {
    const x = await pair()
    minds(x, 'none', 600, 600)
    x.pc.w.read = async (told) => (await new Promise((done) => setTimeout(done, 600)), { steps: stepsOf('what', told)!, model: 'claude-haiku', ms: 600 })
    x.say(PERHAPS)
    await pass(10 * SEC)
    x.say('add buy eggs')
    await pass(8 * SEC)
    expect([x.mac.w.captured, x.pc.w.captured]).toEqual([['buy eggs'], []])
  })

  it('an AI slower than the others wait is not asked in vain: once each, also where word has to be asked for', async () => {
    for (const [line, mac, pc, held] of [[SURE, 1000, 2600, true], [PERHAPS, 2300, 600, false], [PERHAPS, 2500, 600, false], [PERHAPS, 2800, 600, false], [PERHAPS, 4500, 600, false]] as const) {
      const x = await pair()
      minds(x, 'add buy eggs', mac, pc)
      x.line.held = held
      x.say(line)
      await pass(12 * SEC)
      expect([...x.mac.w.captured, ...x.pc.w.captured], `${mac} and ${pc}`).toEqual(['buy eggs'])
      for (const r of [x.mac, x.pc]) (r.service.stop(), r.engine.stop())
    }
  })

  it('what the first of them let go without a word, the next asks about before it does it', async () => {
    // The Mac's AI finds nothing in it, or it took it for another's voice; the PC's would clear the task on the desk.
    const x = await pair()
    minds(x, 'none', 600, 600)
    x.pc.w.read = async (told) => (await new Promise((done) => setTimeout(done, 600)), { steps: stepsOf('done', told)!, model: 'claude-haiku', ms: 600 })
    x.say(PERHAPS)
    await pass(8 * SEC)
    for (const r of [x.mac, x.pc]) (r.w.sent(), await pass(SEC))
    expect([x.both(x.cleared), x.pc.w.boards.at(-1)]).toEqual([[], expect.objectContaining({ kind: 'confirm', says: 'Clear Dishes?' })])
    x.say('yes')
    await pass(8 * SEC)
    for (const r of [x.mac, x.pc]) (r.w.sent(), await pass(SEC))
    expect(x.both(x.cleared)).toEqual(['Dishes'])
  })

  it('one looks for a name and says that there is none; the other shows nothing of it', async () => {
    const x = await pair()
    minds(x, 'none', 600, 900)
    x.say('switch to the wizard thing')
    await pass(8 * SEC)
    expect([x.mac.w.boards.filter(Boolean).map((b) => b!.says), x.pc.w.boards.filter(Boolean)]).toEqual([['Looking for the wizard thing', 'No task like "the wizard thing"'], []])
  })

  it('what follows "Hey Siri" is hers, also while something said before it waits for the other computer', async () => {
    const x = await pair()
    minds(x, 'back', 600, 600)
    x.mac.service.stop()
    const words = 'take me back to whatever I had going before this'
    x.say('add buy eggs', { mac: null })
    await pass(900)
    x.say('Hey Siri', { mac: null })
    await pass(900)
    x.pc.w.ear!({ type: 'soon', text: words, plain: words, sure: 0.9, strain: 0, bent: 0, who: ME, ms: 2000 })
    x.say(words, { mac: null })
    await pass(8 * SEC)
    expect(x.pc.w.rooms).toEqual([])
  })

  it('talk that an AI reads and lets go is nobody else\'s to hear of', async () => {
    const x = await pair()
    minds(x, 'none', 600, 600)
    const said = () => [x.mac, x.pc].map((r) => r.w.flushes)
    const before = said()
    x.say(PERHAPS)
    await pass(8 * SEC)
    expect([x.mac.w.rooms.length, x.pc.w.rooms.length, said()]).toEqual([1, 1, before])
  })

  it('one that has no AI to ask leaves it to the other', async () => {
    const x = await pair()
    minds(x, 'back', 600, 600)
    x.mac.w.reader = null
    x.mac.service.look()
    x.say(SURE)
    await pass(8 * SEC)
    x.pc.w.sent()
    await pass(SEC)
    expect([x.both((r) => r.title()), x.runs()]).toEqual(['Report', 'pc'])
  })

  it('also where word of the other comes only when it is asked for', async () => {
    const x = await pair()
    x.line.held = true
    x.say('add buy eggs')
    await pass(8 * SEC)
    expect([x.mac.w.captured, x.pc.w.captured, x.pc.w.pokes]).toEqual([['buy eggs'], [], 1])
    // Not asked where the word was here in time.
    x.line.held = false
    x.say('switch')
    await pass(8 * SEC)
    expect([x.both((r) => r.title()), x.runs(), x.pc.w.pokes]).toEqual(['Report', 'mac', 1])
  })

  it('a desk taken over by hand is told of at once', async () => {
    const x = await pair()
    x.say("what's on")
    await pass(6 * SEC)
    start(x.pc, 'Report')
    await pass(300)
    x.say('done', { mac: 400, pc: 400 })
    await pass(8 * SEC)
    expect([x.both(x.cleared), x.runs()]).toEqual([['Report'], 'pc'])
  })

  it('the one whose turn it is did not hear: the other does it, shows it, and asks nobody the next time', async () => {
    const x = await pair()
    x.say("what's on", { mac: null })
    await pass(2 * SEC)
    expect(x.pc.w.boards.filter(Boolean)).toEqual([])
    await pass(SEC)
    expect(x.pc.w.boards.at(-1)).toMatchObject({ kind: 'line', says: expect.stringContaining('Dishes') })
    // It said nothing that time, so it is not waited for again until it is heard of.
    x.say('switch to the report', { mac: null })
    await pass(500)
    expect(x.pc.title()).toBe('Report')
    await pass(SEC)
    expect(x.runs()).toBe('pc')
    x.say('switch', { pc: null })
    await pass(3 * SEC)
    expect([x.runs(), x.both((r) => r.title())]).toEqual(['mac', 'Dishes'])
  })

  it('cut off from the account, or with the other gone, each does as it is told at once', async () => {
    const x = await pair()
    x.line.cut = true
    x.pc.w.online = false
    x.say('switch', { mac: null })
    await pass(500)
    expect(x.pc.title()).toBe('Report')
    const y = await pair()
    y.mac.service.stop()
    await pass(SEC)
    y.say('switch', { mac: null })
    await pass(500)
    expect(y.pc.title()).toBe('Report')
  })

  it('a question of the one is not answered by the other: a yes it asks for, choices, what is only shown', async () => {
    const x = await pair({ mac: { voice: { askBeforeClear: true } }, pc: { voice: { askBeforeClear: false } } })
    x.say('done')
    await pass(4 * SEC)
    expect(x.mac.w.boards.at(-1)).toMatchObject({ kind: 'confirm', says: 'Clear Dishes?' })
    x.say('no')
    await pass(4 * SEC)
    expect(x.both(x.cleared)).toEqual([])
    // The PC asked, the Mac having heard nothing: its answer is the PC's, at once.
    x.say("switch to Baldur's Gate", { mac: null })
    await pass(3500)
    const { options } = x.pc.w.boards.at(-1)!
    x.say('the second one')
    await pass(500)
    expect(x.pc.title()).toBe(options[1].title)
  })

  it('a voice that one does not know is not obeyed by the one that knows none; one too far to tell leaves it to the one that does', async () => {
    const print = voiceprint(Array.from({ length: 6 }, () => ME))
    const x = await pair({ mac: { print } })
    x.say('done', { macMore: { who: TV }, pcMore: { who: TV } })
    await pass(6 * SEC)
    expect(x.both(x.cleared)).toEqual([])
    const y = await pair({ mac: { print }, pc: { print } })
    y.say('done', { macMore: { who: TV } })
    await pass(2 * SEC)
    expect(y.both(y.cleared)).toEqual(['Dishes'])
  })

  it('what is read out to teach one a voice does nothing on the other, whichever runs the desk', async () => {
    const x = await pair()
    x.pc.service.teach(true)
    await pass(SEC)
    for (let i = 0; i < 12 && x.pc.service.status().teaching; i++) {
      // The Mac is slower to it, so the last one comes when the PC is done already.
      x.say(x.pc.service.status().teaching!.phrase, { mac: 900 })
      await pass(4 * SEC)
    }
    expect(x.pc.service.status()).toMatchObject({ teaching: null, knows: 8 })
    expect(x.both((r) => [r.title(), unheld(r.engine.state).desk.status])).toEqual(['Dishes', 'running'])
    expect(x.runs()).toBe('mac')
    // Done, and the Mac obeys again.
    await pass(SEC)
    x.say('pause')
    await pass(4 * SEC)
    expect(x.both((r) => unheld(r.engine.state).desk.status)).toBe('paused')
  })

  it('what one asks out loud is heard by the other, which leaves it alone, and the answer with it', async () => {
    const x = await pair({ mac: { voice: { talk: true } }, pc: { voice: { talk: true } } })
    x.say("switch to Baldur's Gate")
    await pass(3 * SEC)
    // The one that runs the desk asks, and only that one.
    expect([x.mac.aloud().times, x.pc.aloud().times]).toEqual([1, 0])
    expect(x.pc.engine.state.ears!.mac).toMatchObject({ on: true, as: 'talking' })
    // The PC hears the Mac read its choices, and then the answer to them.
    x.mac.says(1)
    x.say('switch to the report', { mac: null })
    await pass(SEC)
    expect(x.both((r) => r.title())).toBe('Dishes')
    await x.mac.cuts()
    x.say('the first one')
    await pass(4 * SEC)
    expect(x.both((r) => r.title())).toBe("Baldur's Gate 3")
    expect(x.runs()).toBe('mac')
    // It is done with it, and the PC obeys again.
    expect(x.pc.engine.state.ears!.mac.as).toBeUndefined()
    x.say('pause')
    await pass(4 * SEC)
    expect(x.both((r) => unheld(r.engine.state).desk.status)).toBe('paused')
  })

  it('its network gone as its question ends, it does not go on saying that it talks once that is back', async () => {
    const x = await pair({ mac: { voice: { talk: true } } })
    x.say("switch to Baldur's Gate")
    await pass(3 * SEC)
    expect(x.pc.engine.state.ears!.mac.as).toBe('talking')
    x.line.cut = true
    x.mac.w.online = false
    await x.mac.done()
    await pass(5 * MIN)
    expect(x.mac.engine.state.ears!.mac.as).toBeUndefined()
    x.line.cut = false
    x.mac.w.online = true
    x.mac.w.sent()
    await pass(SEC)
    expect(x.pc.engine.state.ears!.mac.as).toBeUndefined()
  })

  it('that it heard something and asks about it goes in one push', async () => {
    const x = await pair({ mac: { voice: { talk: true } } })
    const n = x.mac.w.flushes
    x.say("switch to Baldur's Gate")
    await pass(3 * SEC)
    expect(x.mac.w.flushes - n).toBe(1)
  })

  it('both sleep and wake as they are told, and a switch said right after is one switch', async () => {
    const x = await pair()
    x.say('go to sleep')
    await pass(4 * SEC)
    expect(x.both((r) => r.service.status().asleep)).toBe(true)
    expect(x.both((r) => Object.values(r.engine.state.ears!).map((e) => e.on))).toEqual([false, false])
    x.say('switch')
    await pass(4 * SEC)
    expect(x.both((r) => r.title())).toBe('Dishes')
    x.say('wake up', { pc: 700 })
    await pass(2 * SEC)
    x.say('switch', { pc: 700 })
    await pass(4 * SEC)
    expect(x.both((r) => [r.title(), r.service.status().asleep])).toEqual(['Report', false])
  })

  it('talk does nothing on the one that holds the desk, which looks paused there', async () => {
    const x = await pair()
    for (const line of ['go on', 'continue', 'keep going']) {
      x.say(line)
      await pass(5 * SEC)
    }
    expect(x.runs()).toBe('mac')
    expect(x.pc.w.logged.join('\n')).not.toMatch(/resume/)
  })

  it('alone in the account, it tells nobody what it hears', async () => {
    const r = listening()
    start(r, 'Report')
    const [said, sent] = [r.engine.state.ears, r.w.flushes]
    await r.hear("what's on")
    await r.hear('switch to the dishes')
    expect(r.engine.state.ears).toEqual(said)
    expect(r.w.flushes).toBe(sent)
    expect(said).toEqual({ mac: { at: T0, on: true } })
  })
})

describe('while a stream, a film or music plays in the room', () => {
  const plays = async (r: Room, what: string[], looks = 2) => {
    r.w.plays = what
    for (let i = 0; i < looks; i++) {
      r.service.room(what)
      await pass(1000)
    }
  }
  const dishes = () => listening()

  it('the words of one\'s own are none meanwhile, and are again as it stops', async () => {
    const r = listening({ voice: { triggers: TRIGGERS } })
    r.service.room(['Aside'])
    await pass(1000)
    r.service.room(['Aside'])
    await r.hear('ask AI how far is the moon')
    expect(r.w.asked89).toEqual([])
    for (let i = 0; i < 5; i++) {
      await pass(1000)
      r.service.room([])
    }
    await r.hear('ask AI how far is the moon')
    expect(r.w.asked89).toEqual([['how far is the moon', null]])
  })

  it('it is looked at once a second, and rests as soon as that lasts: nothing said is a command', async () => {
    const r = dishes()
    start(r, 'Report')
    expect(r.w.callsWanted).toBe('closely')
    await plays(r, ['Aside'], 1)
    expect(r.service.light().deaf).toBeNull()
    await plays(r, ['Aside'], 1)
    expect(r.service.light().deaf).toBe('Voice rests while Aside plays: say wake up')
    expect(r.service.status()).toMatchObject({ phase: 'on', asleep: true, rests: 'Aside' })
    expect(r.w.posted.findLast((m) => m.type === 'expect')).toMatchObject({ phrases: ['wake up', 'start listening'], asleep: true })
    await r.hear('switch to dishes')
    await r.hear('switch')
    expect(r.title()).toBe('Report')
    // For Mayorly it is no sleep it was told to: the next launch listens.
    expect(r.w.slept).toEqual([])
  })

  it('the very first words of it are none either, though nobody had looked yet', async () => {
    const r = dishes()
    start(r, 'Report')
    r.w.plays = ['Aside']
    await r.hear('switch to dishes')
    expect(r.title()).toBe('Report')
    expect(r.service.status().rests).toBe('Aside')
  })

  it('nor its last ones, which ended with it', async () => {
    const r = dishes()
    start(r, 'Report')
    r.w.plays = ['Aside']
    r.service.room(['Aside'])
    await pass(500)
    r.w.plays = []
    await r.hear('switch to dishes', { ms: 900, lag: 400 })
    expect(r.title()).toBe('Report')
    // Said after it was over, it counts.
    await pass(2000)
    await r.hear('switch to dishes', { ms: 900, lag: 400 })
    expect(r.title()).toBe('Dishes')
  })

  it('it listens again once it has stopped, by itself', async () => {
    const r = dishes()
    start(r, 'Report')
    await plays(r, ['Aside'])
    await plays(r, [], 5)
    expect(r.service.status()).toMatchObject({ asleep: false, rests: null })
    await r.hear('switch to dishes')
    expect(r.title()).toBe('Dishes')
  })

  it('"wake up" has it listen on while that plays, until it has been quiet for a minute', async () => {
    const r = dishes()
    start(r, 'Report')
    await plays(r, ['Aside'])
    await r.hear('wake up')
    expect(r.service.status()).toMatchObject({ asleep: false, rests: null })
    await plays(r, ['Aside'], 30)
    await r.hear('switch to dishes')
    expect(r.title()).toBe('Dishes')
    // A pause in it is no end.
    await plays(r, [], 20)
    await plays(r, ['Aside'], 5)
    expect(r.service.status().rests).toBeNull()
    await plays(r, [], 70)
    await plays(r, ['Spotify'])
    expect(r.service.status().rests).toBe('Spotify')
  })

  it('its key wakes it as well, and puts it to sleep for good', async () => {
    const r = dishes()
    await plays(r, ['Aside'])
    r.service.toggle()
    expect(r.w.said.at(-1)).toBe('Voice listens')
    await plays(r, ['Aside'], 5)
    expect(r.service.status().asleep).toBe(false)
    r.service.toggle()
    await plays(r, [], 70)
    expect(r.service.status()).toMatchObject({ asleep: true, rests: null })
    expect(r.w.slept).toEqual([true])
  })

  it('a question of its own is answered over it, and it rests after that', async () => {
    const r = listening()
    start(r, 'Report')
    await r.hear("switch to baldur's gate")
    await plays(r, ['Aside'], 3)
    expect(r.service.status().rests).toBeNull()
    await r.hear('the first one')
    expect(r.title()).not.toBe('Report')
    await plays(r, ['Aside'], 1)
    expect(r.service.status().rests).toBe('Aside')
  })

  it('set to, it waits for "wake up" also once that has stopped; or it listens on', async () => {
    const r = listening({ voice: { playing: 'wake' } })
    await plays(r, ['Aside'])
    await plays(r, [], 10)
    expect(r.service.light().deaf).toBe('Voice rests: say wake up')
    await r.hear('wake up')
    expect(r.service.status()).toMatchObject({ asleep: false, rests: null })
    r.set({ playing: 'listen' })
    await plays(r, ['Aside'], 5)
    expect(r.service.status().rests).toBeNull()
    r.set({ playing: 'rest' })
    await plays(r, ['Aside'])
    r.set({ playing: 'listen' })
    r.service.room(['Aside'])
    expect(r.service.status()).toMatchObject({ asleep: false, rests: null })
  })

  it('nobody can tell what plays there: it listens', async () => {
    const r = dishes()
    start(r, 'Report')
    r.service.room(null)
    r.w.plays = null
    await r.hear('switch to dishes')
    expect(r.title()).toBe('Dishes')
  })

  it('another computer in the room hears the same speakers: told so, it rests as well', async () => {
    const r = dishes()
    start(r, 'Report')
    const says = (as?: 'playing') => r.engine.dispatch({ type: 'sync/merge', state: { ...r.engine.state, ears: { ...r.engine.state.ears, there: { at: Date.now(), on: !as, ...(as ? { as } : {}) } } } } as never)
    says()
    await pass(0)
    await plays(r, ['Aside'])
    expect(r.engine.state.ears![r.engine.deviceId]).toMatchObject({ on: false, as: 'playing' })
    await plays(r, [], 5)
    expect(r.engine.state.ears![r.engine.deviceId]).toMatchObject({ on: true })
    expect(r.engine.state.ears![r.engine.deviceId].as).toBeUndefined()
    says('playing')
    await plays(r, [])
    expect(r.service.light().deaf).toBe('Voice rests while your other computer plays: say wake up')
    // What this one rests for is not of its own speakers, or the two would keep each other quiet for good.
    expect(r.engine.state.ears![r.engine.deviceId].as).toBeUndefined()
    await pass(1000)
    says()
    await plays(r, [], 5)
    expect(r.service.status().asleep).toBe(false)
  })
})

it('on Linux listens locally without starting a speaker or the call watcher', async () => {
  const r = listening({ linux: true, voice: { talk: true, speak: true, offInCalls: true, playing: 'rest', any: true, anyInCalls: false } })
  r.w.calls = ['meeting']
  r.service.look()
  await pass(50)
  expect(r.service.status().phase).toBe('on')
  expect([r.w.readied.at(-1), r.w.callsWanted]).toEqual([false, false])
})
