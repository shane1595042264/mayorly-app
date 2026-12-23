import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CROWDED, forUs, LINE } from '../../shared/gate'
import type { VoiceEngine } from './engine'
import type { FromEar, Sound, ToEar } from './wire'

// The voice process by its messages, with a stand-in for its models: what it is told counts whenever it comes, and what
// has the shape of a command is looked at twice.

const made = vi.hoisted(() => ({ engine: null as unknown, land: () => {} }))
vi.mock('./engine', () => ({ makeEngine: () => new Promise((yes) => (made.land = () => yes(made.engine))) }))

let told: string[][] = []
let next = 'pause'
let voice: (s: Float32Array) => Float32Array
let said: FromEar[] = []
let post: (m: ToEar, ports?: unknown[]) => void
let sound: (d: Float32Array, how?: Partial<Sound>) => void
/** What the detector was given. */
let windows: number[] = []
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(async () => {
  vi.resetModules()
  told = []
  said = []
  windows = []
  voice = () => Float32Array.of(1, 0)
  let loud = false
  made.engine = {
    speaking: (w: Float32Array) => (windows.push(w[0]), (loud = w[0] !== 0)),
    words: async (_s: Float32Array, free?: boolean) => ({ text: next, sure: 0.9, pieces: 2, score: free ? -1 : -2 }),
    expect: (p: string[], alone: string[] = []) => void told.push([...p, ...alone.map((w) => `(${w})`)]),
    voice: (s) => voice(s),
  } satisfies VoiceEngine
  let on: (e: { data: ToEar; ports: unknown[] }) => void = () => {}
  Object.defineProperty(process, 'parentPort', { configurable: true, value: { on: (_: string, fn: typeof on) => (on = fn), postMessage: (m: FromEar) => said.push(m) } })
  await import('./ear')
  post = (data, ports = []) => on({ data, ports })
  post({ type: 'start', root: '/', models: '/' })
  expect(loud).toBe(false)
})
const expects = (m: Partial<Extract<ToEar, { type: 'expect' }>>): ToEar => ({ type: 'expect', phrases: [], choosing: false, phrase: '', called: false, names: null, waits: false, ...m })
const ready = async () => {
  made.land()
  await tick()
  post({ type: 'sound' }, [{ on: (_: string, fn: (x: { data: Sound }) => void) => (sound = (s, how) => fn({ data: { sound: s, quiet: false, lift: 1, ...how } })), start: () => {}, close: () => {} }])
}
/** Says this, then is quiet. */
async function say(text: string) {
  next = text
  for (let i = 0; i < 30; i++) sound(new Float32Array(512).fill(0.5))
  for (let i = 0; i < 60; i++) {
    sound(new Float32Array(512))
    if (i % 5 === 0) await tick()
  }
  return said.filter((m) => m.type === 'heard').at(-1)
}

describe('what an AI may have to read', () => {
  const NAMES = ['dishes', 'report']
  it('is told while the pause goes on, with whose voice it is, when it surely is a request or anything said may be one', async () => {
    await ready()
    const soon = () => said.filter((m) => m.type === 'soon').length
    // With no AI to ask, it is talk like any other.
    expect(await say('take me back to whatever I had going before this')).toMatchObject({ who: null })
    post(expects({ names: NAMES }))
    expect(await say('take me back to whatever I had going before this')).toMatchObject({ who: [1, 0] })
    expect(soon()).toBe(1)
    expect(await say('she said the rent went up again')).toMatchObject({ who: null })
    // It asked something, or did something a moment ago.
    post(expects({ names: NAMES, waits: true }))
    expect(await say('she said the rent went up again')).toMatchObject({ who: [1, 0] })
    expect(soon()).toBe(2)
  })

  it('has to look more like a request while people talk, and is not looked at twice else', async () => {
    await ready()
    post(expects({ names: NAMES }))
    const perhaps = ['so what were we on', 'let me see where I was with that', 'I think that is about it for the day', 'maybe we go back to the first one', 'right, where were we'].find((l) => forUs(l, NAMES) >= LINE && forUs(l, NAMES) < CROWDED)!
    expect(await say(perhaps)).toMatchObject({ who: [1, 0] })
    post({ type: 'crowd', until: Date.now() + 60_000 })
    expect(await say(perhaps)).toMatchObject({ who: null })
    expect(await say('take me back to whatever I had going before this')).toMatchObject({ who: [1, 0] })
    post({ type: 'crowd', until: Date.now() - 1 })
    expect(await say(perhaps)).toMatchObject({ who: [1, 0] })
  })

  it('is told too when it is a command by the book, which may have a name nothing matches', async () => {
    await ready()
    post(expects({ names: NAMES }))
    await say('switch to the moon landing')
    expect(said.filter((m) => m.type === 'soon')).toHaveLength(1)
  })
})

describe('the voice process', () => {
  it('leans toward what it was told before its models were in', async () => {
    post(expects({ phrases: ['switch', 'pause'] }))
    post(expects({ phrases: ['switch', 'pause', 'the dishes'] }))
    expect(told).toEqual([])
    await ready()
    expect(said).toMatchObject([{ type: 'ready' }])
    expect(told).toEqual([['switch', 'pause', 'the dishes']])
    post(expects({ phrases: ['yes', 'no'] }))
    expect(told.at(-1)).toEqual(['yes', 'no'])
    // The words that tell a task, where what is said in one's own words counts too.
    post(expects({ phrases: ['yes', 'no'], names: ['shanbay'] }))
    expect(told.at(-1)).toEqual(['yes', 'no', '(shanbay)'])
  })

  it('takes a voice print of what is shaped like a command: with a wake phrase, only after it, however long ago it was said', async () => {
    await ready()
    expect(await say('pause')).toMatchObject({ text: 'pause', who: [1, 0], strain: 0.5, loud: -6 })
    expect(await say('what a game that was')).toMatchObject({ who: null, strain: 0 })
    post(expects({ phrase: 'hey tomato' }))
    expect(await say('pause')).toMatchObject({ who: null })
    expect(await say('hey tomato pause')).toMatchObject({ who: [1, 0] })
    // "Hey tomato", a pause, then the command.
    post(expects({ phrase: 'hey tomato', called: true }))
    expect(await say('pause')).toMatchObject({ who: [1, 0] })
  })

  it('runs its detector on nothing in a room that is quiet, and gives it a voice from afar made louder', async () => {
    await ready()
    sound(new Float32Array(512 * 31).fill(0.001), { quiet: true, lift: 50 })
    expect(windows).toEqual([])
    sound(new Float32Array(512).fill(0.001), { lift: 50 })
    expect(windows).toHaveLength(1)
    expect(windows[0]).toBeCloseTo(0.05, 3)
    // Once somebody is loud, no louder than it is best at.
    sound(new Float32Array(512).fill(0.5), { lift: 50 })
    expect(windows[1]).toBeLessThan(0.1)
    // The level told while it learns a voice is what a person sees move, so it is made louder too.
    post({ type: 'teach', on: true })
    for (let i = 0; i < 3; i++) sound(new Float32Array(512).fill(0.002), { lift: 50 })
    expect(said.at(-1)).toMatchObject({ type: 'level' })
    expect((said.at(-1) as { loud: number }).loud).toBeCloseTo(0.1, 3)
  })

  it('hears a command over a quieter voice that talks on when it is in another voice, and not when one stressed a word oneself', async () => {
    await ready()
    const over = async (long = 15) => {
      said = []
      for (const [windows, level] of [[60, 0.05], [long, 0.5], [30, 0.05]]) for (let i = 0; i < windows; i++) {
        sound(new Float32Array(512).fill(level))
        await tick()
      }
      return said.filter((m) => m.type === 'heard').map((m) => m.text)
    }
    next = 'pause'
    expect(await over()).toEqual([])
    // Whoever is loud is somebody else.
    voice = (s) => (s.some((x) => x > 0.1) ? Float32Array.of(1, 0) : Float32Array.of(0, 1))
    expect(await over()).toEqual(['pause'])
    expect(said.at(-1)).toMatchObject({ type: 'heard', over: true })
    // A quarter of a second of it, bent as far as this into a command, is a word with its end left off.
    expect(await over(8)).toEqual([])
    next = 'what a game that was'
    expect(await over()).toEqual([])
    // In words of one's own too, once there is an AI to read them.
    next = "I'm gonna go do the dishes now"
    expect(await over()).toEqual([])
    post(expects({ names: ['dishes', 'report'] }))
    expect(await over()).toEqual([next])
  })
})
