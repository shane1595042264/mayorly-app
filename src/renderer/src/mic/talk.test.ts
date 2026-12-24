import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromMic } from '../../../main/voice/wire'
import { talker, type OpenMic } from './talk'

// The microphone's page while Mayorly speaks, on stand-ins for Web Audio: what is joined to the tap's inputs (0 what is
// heard, 1 what is played), and when a thing is to sound, and how loud, by each of the two clocks.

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
/** How loud it is to be from a moment on, by the clock of what it is said to. */
let volumes: { on: Context; to: number; at: number }[]
class Context {
  destination = new Node(this)
  outputLatency = latency
  readonly from = Date.now()
  get currentTime() {
    return (Date.now() - this.from) / 1000
  }
  createGain = () => Object.assign(new Node(this), { gain: { setTargetAtTime: (to: number, at: number) => void volumes.push({ on: this, to, at }) } })
  createBufferSource = () => new Source(this)
  resume = async () => {}
  close = async () => {}
}
let latency = 0.02
let tap: Node
let raw: Node
let starts: { on: Context; at: number }[]
let said: FromMic[]
let talk: ReturnType<typeof talker>

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('AudioContext', Context)
  vi.stubGlobal('ConstantSourceNode', class extends Node { start() {} stop() {} })
  vi.stubGlobal('AudioBuffer', class { duration: number; constructor(o: { length: number; sampleRate: number }) { this.duration = o.length / o.sampleRate } copyToChannel() {} })
  latency = 0.02
  starts = []
  said = []
  volumes = []
  const ctx = new Context()
  tap = new Node(ctx)
  raw = new Node(ctx)
  // As mic.ts joins it.
  raw.connect(tap, 0, 0)
  const mic = { ctx, tap, clean: false } as unknown as OpenMic
  talk = talker({ says: (m) => void said.push(m), mic: () => mic })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const piece = (id: number, i: number, gap = 400) => talk.take({ type: 'piece', id, i, rate: 16_000, sound: new Int16Array(16_000), gap })
const says = async (id: number) => {
  talk.take({ type: 'talk', id })
  piece(id, 0)
  talk.take({ type: 'last', id })
  await pass(0)
}

describe('the microphone while it speaks', () => {
  it('is given as it is all the while, and never opened again with a canceller made for calls', async () => {
    await says(1)
    expect([...raw.joined]).toEqual(['tap 0'])
    expect(talk.about().clean).toBe(false)
    await pass(1_100)
    expect(said).toEqual([{ type: 'says', id: 1, i: 0 }, { type: 'said', id: 1, cut: false }])
    expect([...raw.joined]).toEqual(['tap 0'])
  })

  it('leaves as much room between two pieces as it is told, and none before the first', async () => {
    talk.take({ type: 'talk', id: 1 })
    piece(1, 0)
    piece(1, 1, 400)
    piece(1, 2, 3000)
    talk.take({ type: 'last', id: 1 })
    await pass(0)
    const at = starts.filter((s) => s.on !== tap.context).map((s) => s.at)
    expect(at[0]).toBeCloseTo(0.05, 3)
    expect(at[1] - at[0]).toBeCloseTo(1.4, 3)
    expect(at[2] - at[1]).toBeCloseTo(4, 3)
  })

  it('softer while somebody may be speaking, in the speakers and in what it is held against at the same moment of the sound; and back', async () => {
    latency = 1.15
    await says(1)
    await pass(300)
    volumes = []
    talk.softer(true)
    talk.softer(false)
    expect(volumes.map((v) => [v.on === tap.context ? 'beside' : 'speakers', v.to])).toEqual([['speakers', 0.18], ['beside', 0.18], ['speakers', 1], ['beside', 1]])
    const [play, beside] = volumes
    // A second behind, as the speakers are.
    expect(beside.at + beside.on.from / 1000 - (play.at + play.on.from / 1000)).toBeCloseTo(1, 3)
    // Nothing to be made softer once it is over.
    await pass(3_000)
    volumes = []
    talk.softer(true)
    expect(volumes).toEqual([])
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
