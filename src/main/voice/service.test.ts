import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountCopy, reduce, sampleState, unheld, type Action, type MayorlyState, type VoiceSettings } from '@core/index'
import type { VoiceBoard, VoiceLight, VoiceStatus } from '../../shared/bridge'
import { CROWDED, forUs, LIKELY, LINE } from '../../shared/gate'
import { stepsOf, type Room as Told, type Step } from '../../shared/meaning'
import { Engine } from '../engine'
import type { Store } from '../store'
import { voiceService, type VoiceDeps } from './service'
import { voiceprint, type Voiceprint } from './speaker'
import type { FromEar, FromMic, Heard, MicWant, ToEar } from './wire'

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

function room(o: { voice?: Partial<VoiceSettings>; access?: 'granted' | 'unasked' | 'refused'; have?: boolean; unable?: string; print?: Voiceprint; asleep?: boolean; id?: string; from?: MayorlyState; clerk?: number; callsStart?: number; seed?: (run: (a: Action, device?: string) => void) => void } = {}) {
  let s: MayorlyState = o.from ?? { ...sampleState(T0 - 60 * MIN, () => `s${++n}`), entries: [], leisure: [], segments: [], sittings: [], supersets: [] }
  const run = (a: Action, device = o.id ?? 'mac') => (s = reduce(s, a, { now: T0 - 60 * MIN, newId: () => `n${++n}`, random: () => 0.5, device }).state)
  if (!o.from) for (const text of ['legal: Report', 'legal: Dishes', "legal: Baldur's Gate 3", "legal: Baldur's Gate stream"]) run({ type: 'entry/capture', text })
  o.seed?.(run)
  run({ type: 'settings/update', patch: { voice: { ...s.settings.voice, on: true, ...o.voice } } })
  s = { ...s, settings: { ...s.settings, voice: { ...s.settings.voice, on: o.voice?.on ?? true } } }
  const store = { load: () => ({ state: s, lastBeat: null }), save: () => {}, flush: () => true, backup: () => {} } as unknown as Store
  const engine = new Engine(store, { id: o.id ?? 'mac', name: 'MacBook' })
  const w = {
    engine,
    access: o.access ?? 'granted', answer: true, asks: 0, opens: 0,
    have: o.have ?? true, fetches: 0, wrong: 0, land: null as null | ((err?: Error) => void), progress: null as null | ((p: number) => void),
    posted: [] as ToEar[], wanted: [] as MicWant[], runs: 0, stopped: 0,
    ear: null as null | ((m: FromEar | { type: 'gone'; why: string }) => void), mic: null as null | ((m: FromMic) => void),
    idle: 0, battery: false, calls: [] as string[] | null, callsWanted: false as boolean | 'asked', callsFrom: Date.now() + (o.callsStart ?? 0), awake: false, online: true,
    said: [] as string[], boards: [] as (VoiceBoard | null)[], lights: [] as VoiceLight[], spoke: [] as (string | null)[], captured: [] as string[],
    pick: async (): Promise<number | null> => null, none: false,
    reader: null as string | null, limited: false, rooms: [] as Told[], read: async (_r: Told): Promise<{ steps: Step[]; model: string; ms: number } | null> => null,
    logged: [] as string[], kept: undefined as Voiceprint | null | undefined, status: null as VoiceStatus | null, dropped: 0, grace: null as string | null, flushes: 0, pokes: 0, slept: [] as boolean[], sent: () => {}, asked: () => {},
  }
  const deps: VoiceDeps = {
    engine,
    ears: {
      start: (on) => void (w.runs++, (w.ear = on)),
      post: (m) => void w.posted.push(m),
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
    readers: () => ({ names: w.reader ? [w.reader] : [], limited: w.limited }), understand: async (r) => (w.rooms.push(r), w.read(r)),
    grace: () => w.grace, online: () => w.online, flush: () => (w.flushes++, w.sent()), poke: () => (w.pokes++, w.asked()),
    ownSoundFree: false,
    say: (t) => void w.said.push(t), board: (b) => void w.boards.push(b), light: (l) => void w.lights.push(l), speak: (t) => void w.spoke.push(t), status: (x) => void (w.status = x),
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
      w.mic?.({ type: 'open', mic: 'MacBook Pro Microphone' })
    },
    async hear(text: string, more: Partial<Heard> = {}) {
      w.ear?.({ type: 'heard', text, plain: text, sure: 0.95, strain: 0, loud: -40, ms: 900, quiet: 4000, who: ME, lag: 340, ...more })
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
    r.w.mic!({ type: 'open', mic: 'Desk mic' })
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
    r.w.mic!({ type: 'open', mic: 'Desk mic' })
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

  it('in a game only choices come up big', async () => {
    const r = listening()
    r.engine.dispatch({ type: 'settings/update', patch: { gaming: true } })
    await r.hear("what's on")
    expect(r.w.boards.filter(Boolean)).toEqual([])
    expect(r.w.said).toEqual(['Nothing on the desk'])
    await r.hear("switch to Baldur's Gate")
    expect(r.w.boards.at(-1)).toMatchObject({ kind: 'choose' })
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

  it('said out loud: deaf meanwhile, and the time to answer begins after it', async () => {
    const r = listening({ voice: { speak: true } })
    await r.hear("switch to Baldur's Gate")
    expect(r.w.spoke.at(-1)).toMatch(/^Which one\? 1, .*\. 2, .*\.$/)
    expect(r.w.posted.at(-2)).toEqual({ type: 'deaf', on: true })
    await pass(5000)
    r.service.spoken()
    expect(r.w.posted).toContainEqual({ type: 'deaf', on: false })
    expect(r.w.boards.at(-1)).toMatchObject({ until: Date.now() + 8000 })
    await pass(7000)
    await r.hear('the first one')
    expect(r.title()).toMatch(/Baldur/)
    // A page that never says it is done does not leave it deaf.
    const deaf = r.w.posted.filter((m) => m.type === 'deaf').length
    await pass(20 * SEC)
    expect(r.w.posted.filter((m) => m.type === 'deaf')).toHaveLength(deaf + 1)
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
    const words = { text: "I'm gonna go do the dishes now", plain: "I'm gonna go do the dishes now", sure: 0.9, strain: 0, who: ME, ms: 900 }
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
    r.w.ear!({ type: 'soon', text: 'I need to do the dishes', plain: 'I need to do the dishes', sure: 0.9, strain: 0, who: ME, ms: 900 })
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
    taught.w.ear!({ type: 'soon', text: line, plain: line, sure: 0.9, strain: 0, who: TV, ms: 900 })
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
    r.w.ear!({ type: 'soon', text: "I'm gonna go do the dishes now", plain: "I'm gonna go do the dishes now", sure: 0.9, strain: 0, who: ME, ms: 900 })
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
    const words = { text: "okay time to play baldur's gate", plain: "okay time to play baldur's gate", sure: 0.9, strain: 0, who: ME, ms: 1400 }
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
    x.pc.w.ear!({ type: 'soon', text: words, plain: words, sure: 0.9, strain: 0, who: ME, ms: 2000 })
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
