import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromMic } from '../../../main/voice/wire'
import { talker, type OpenMic } from './talk'

// The microphone's page while Mayorly speaks, on stand-ins for Web Audio: what is joined to the tap's inputs (0 what is
// heard, 1 what is played, 2 never read), and when a thing is to sound by each of the two clocks.

class Node {
  joined = new Set<string>()
  constructor(readonly context: Context) {}
  connect(to: Node, _out = 0, input = 0) {
    this.joined.add(`${to === tap ? 'tap' : 'other'} ${input}`)
  }
  disconnect(to?: Node, _out?: number, input?: number) {
    if (to === undefined) return this.joined.clear()
    for (const j of [...this.joined]) if (j.startsWith('tap') && (input === undefined || j === `tap ${input}`)) this.joined.delete(j)
  }
}
class Source extends Node {
  buffer: { duration: number } | null = null
  onended: (() => void) | null = null
  start(at: number) {
    starts.push({ on: this.context, at })
    setTimeout(() => this.onended?.(), (at + this.buffer!.duration - this.context.currentTime) * 1000)
  }
  stop() {
    setTimeout(() => this.onended?.(), 60)
  }
}
class Context {
  destination = new Node(this)
  outputLatency = latency
  readonly from = Date.now()
  get currentTime() {
    return (Date.now() - this.from) / 1000
  }
  createGain = () => Object.assign(new Node(this), { gain: { setTargetAtTime: () => {} } })
  createBufferSource = () => new Source(this)
  createMediaStreamSource = () => (cleaned = new Node(this))
  resume = async () => {}
  close = async () => {}
}
let latency = 0.02
let tap: Node
let raw: Node
let cleaned: Node | null
let starts: { on: Context; at: number }[]
let said: FromMic[]
let talk: ReturnType<typeof talker>
const stream = { getTracks: () => [{ stop: () => {} }], getAudioTracks: () => [{ getSettings: () => ({ echoCancellation: true }), onended: null }] }

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('AudioContext', Context)
  vi.stubGlobal('ConstantSourceNode', class extends Node { start() {} stop() {} })
  vi.stubGlobal('AudioBuffer', class { duration: number; constructor(o: { length: number; sampleRate: number }) { this.duration = o.length / o.sampleRate } copyToChannel() {} })
  latency = 0.02
  starts = []
  said = []
  cleaned = null
  const ctx = new Context()
  tap = new Node(ctx)
  raw = new Node(ctx)
  // As mic.ts joins it.
  raw.connect(tap, 0, 0)
  raw.connect(tap, 0, 2)
  const mic = { ctx, tap, raw, clean: false, again: async () => stream } as unknown as OpenMic
  talk = talker({ says: (m) => void said.push(m), mic: () => mic })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const says = async (id: number) => {
  talk.take({ type: 'talk', id })
  talk.take({ type: 'piece', id, i: 0, rate: 16_000, sound: new Int16Array(16_000) })
  talk.take({ type: 'last', id })
  await pass(0)
}

describe('the microphone while it speaks', () => {
  it('goes through the canceller while it does and ten seconds after, and never stands still, or it would come back late with old sound', async () => {
    await says(1)
    expect([...raw.joined]).toEqual(['tap 2'])
    expect([...cleaned!.joined]).toEqual(['tap 0'])
    expect(talk.about().clean).toBe(true)
    await pass(1_100)
    expect(said).toEqual([{ type: 'says', id: 1, i: 0 }, { type: 'said', id: 1, cut: false }])
    await pass(9_900)
    expect([...raw.joined]).toEqual(['tap 2'])
    await pass(200)
    expect([...raw.joined].sort()).toEqual(['tap 0', 'tap 2'])
    expect([...cleaned!.joined]).toEqual([])
    expect(talk.about().clean).toBe(false)
  })

  it('the last of its sound goes by its own number, also when that arrives after it is over', async () => {
    await says(7)
    expect(talk.about().of).toBe(7)
    await pass(5_000)
    expect(talk.about().of).toBe(7)
    await says(8)
    expect(talk.about().of).toBe(8)
  })

  it('is held against what is heard as late as the speakers are, but never later than what comes back from them', async () => {
    for (const [late, by] of [[0.02, 0], [0.15, 0], [2, 1.85]]) {
      starts = []
      latency = late
      await says(late * 1000)
      const [play, beside] = starts
      expect(beside.at + beside.on.from / 1000 - (play.at + play.on.from / 1000)).toBeCloseTo(by, 3)
      await pass(5_000)
    }
  })
})
