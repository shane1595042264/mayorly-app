import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CROWDED, forUs, LINE } from '../../shared/gate'
import type { VoiceEngine } from './engine'
import { WINDOW } from './listener'
import { noise, placed, plus, returned, speech, windowsOf } from './speech.fixture'
import type { FromEar, Sound, ToEar, ToPage } from './wire'

// The voice process by its messages, with a stand-in for its models: what it is told counts whenever it comes, and what
// has the shape of a command is looked at twice.

const made = vi.hoisted(() => ({ engine: null as unknown, land: () => {} }))
vi.mock('./engine', () => ({ makeEngine: () => new Promise((yes) => (made.land = () => yes(made.engine))) }))

let told: string[][] = []
let next = 'pause'
/** What the second listening for the person's own words makes of it, and how far that is bent; and how often there was one. */
let among: { text: string; bent: number; asked: string[][] }
let voice: (s: Float32Array) => Float32Array
let said: FromEar[] = []
let post: (m: ToEar, ports?: unknown[]) => void
let sound: (d: Float32Array, how?: Partial<Sound>) => void
/** What the page was told on the same port. */
let page: ToPage[] = []
/** What the detector was given. */
let windows: number[] = []
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(async () => {
  vi.resetModules()
  told = []
  said = []
  page = []
  windows = []
  among = { text: '', bent: 0, asked: [] }
  voice = () => Float32Array.of(1, 0)
  let loud = false
  made.engine = {
    speaking: (w: Float32Array) => (windows.push(w[0]), (loud = w[0] !== 0)),
    words: async (_s: Float32Array, free?: boolean) => ({ text: next, sure: 0.9, pieces: 2, score: free ? -1 : -2 }),
    among: async (_s, p) => (among.asked.push(p), { text: among.text || next, sure: 0.8, pieces: 2, score: -1 - 2 * among.bent }),
    expect: (p: string[], alone: string[] = []) => void told.push([...p, ...alone.map((w) => `(${w})`)]),
    voice: (s) => voice(s),
    voiced: () => true,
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
  post({ type: 'sound' }, [{ on: (_: string, fn: (x: { data: Sound }) => void) => (sound = (s, how) => fn({ data: { sound: s, quiet: false, lift: 1, ...how } })), start: () => {}, close: () => {}, postMessage: (m: ToPage) => void page.push(m) }])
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

describe("the person's own words", () => {
  const ASK = { id: 'ask', words: 'ask AI', does: 'ask' as const, keys: '', enter: true }

  it('are told with whose voice it was, and listened to once more where something like them was heard', async () => {
    await ready()
    post(expects({ own: [ASK] }))
    expect(await say('Hey, ask AI, how far is the sun from Earth?')).toMatchObject({ text: 'Hey, ask AI, how far is the sun from Earth?', who: [1, 0] })
    expect(among.asked).toEqual([])
    among = { text: 'Hey ask AI how far is the sun', bent: 0.4, asked: [] }
    expect(await say('Hey, ask her, how far is the sun?')).toMatchObject({ text: 'Hey ask AI how far is the sun', plain: 'Hey, ask her, how far is the sun?', strain: 0.4, who: [1, 0] })
    expect(among.asked).toEqual([['ask AI', 'hey ask AI', 'okay ask AI', 'ask the AI']])
  })

  it('stay what they were where that took too much bending, and nothing else is listened to again', async () => {
    await ready()
    post(expects({ own: [ASK] }))
    among = { text: "Ask AI what's for dinner", bent: 0.8, asked: [] }
    expect(await say("Ask Kai what's for dinner")).toMatchObject({ text: "Ask Kai what's for dinner", who: null })
    expect(among.asked).toHaveLength(1)
    for (const line of ['she said the rent went up again', 'pause', 'where did you put the scissors']) await say(line)
    expect(among.asked).toHaveLength(1)
    // With none of their own there is nothing to look for.
    post(expects({}))
    await say('ask her how far it is')
    expect(among.asked).toHaveLength(1)
  })
})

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

describe('while Mayorly says something itself', () => {
  // The room has half a second to let go of it: that goes with it too (talk.ts).
  const SAID = placed(speech(1, 2.4, -14), 0, 3)
  const back = returned(SAID, 40, (s) => -20 - (s < 0.4 ? 14 : 38))
  /** A detector that hears what is louder than the room. */
  beforeEach(() => void ((made.engine as VoiceEngine).speaking = (w) => (windows.push(w[0]), w.some((x) => Math.abs(x) > 0.02))))
  /** What was heard, with what was played beside it. */
  async function plays(mic: Float32Array, of = 1) {
    const own = windowsOf(SAID)
    for (const [i, w] of windowsOf(mic).entries()) {
      sound(w, { own: own[i], clean: true, of })
      if (i % 4 === 0) await tick()
    }
  }
  const quiet = async (n: number) => {
    for (let i = 0; i < n; i++) {
      sound(new Float32Array(WINDOW))
      if (i % 5 === 0) await tick()
    }
  }
  // How its voice came back is told after everything it says, which is a test of its own.
  const kinds = () => said.map((m) => m.type).filter((t) => t !== 'returned' && t !== 'room')

  it('none of it is heard as words, nor given to the detector', async () => {
    await ready()
    await quiet(20)
    const before = windows.length
    await plays(plus(back, noise(3, 3, -66)))
    await quiet(60)
    expect(kinds()).toEqual(['ready'])
    expect(page).toEqual([])
    // Only what was held back as it ended, and the quiet after it.
    expect(windows.length - before).toBeLessThanOrEqual(60 + 11)
  })

  it('somebody speaks into it: the page is told at once, their words come with how like its own voice they are, and then that it is quiet again', async () => {
    // Its own voice, what was played, is one and theirs another.
    voice = (s) => (s.some((x) => Math.abs(x) > 0.25) ? Float32Array.of(1, 0) : Float32Array.of(0.6, 0.8))
    await ready()
    await quiet(20)
    next = 'the second one'
    post(expects({ choosing: true }))
    const near = placed(speech(9, 0.9, -28), 1.5, 3)
    await plays(plus(back, near, noise(3, 3, -66)))
    // First softer, and then not at all.
    expect(page).toEqual([{ softer: true }, { hush: true }])
    const over = said.find((m) => m.type === 'over')
    expect(over).toMatchObject({ ms: expect.any(Number) })
    expect((over as { ms: number }).ms).toBeGreaterThan(1500)
    expect((over as { ms: number }).ms).toBeLessThan(2000)
    await quiet(60)
    const heard = said.find((m) => m.type === 'heard')!
    expect(heard).toMatchObject({ text: 'the second one', who: [expect.closeTo(0.6), expect.closeTo(0.8)], own: expect.closeTo(0.6) })
    expect(kinds()).toEqual(['ready', 'over', 'heard', 'after'])
    // Long after it, nothing is asked of whose voice it is.
    await quiet(80)
    expect(await say('pause')).not.toHaveProperty('own')
  })

  it('somebody it was never sure of, over again so soon: what they said is told when it is a short answer, also a yes or a no, and nothing else is', async () => {
    const short = async (words: string, plain = words) => {
      said = []
      page = []
      next = words
      ;(made.engine as VoiceEngine).words = async (_, free) => ({ text: free ? plain : words, sure: 0.9, pieces: 2, score: free ? -1 : -2 })
      await plays(plus(back, placed(speech(9, 0.1, -44), 1.5, 3), noise(3, 3, -66)))
      await quiet(80)
      expect(page).toEqual([{ softer: true }, { softer: false }])
      return said.filter((m) => m.type === 'heard').map((m) => [(m as { text: string }).text, (m as { perhaps?: boolean }).perhaps])
    }
    await ready()
    await quiet(20)
    post(expects({ choosing: true }))
    for (const words of ['Two.', 'the first one', 'yes', 'Yeah.', 'no', 'never mind', 'stop']) expect(await short(words), words).toEqual([[words, true]])
    for (const words of ['what', 'switch to the dishes', '']) expect(await short(words), words).toEqual([])
    // The two hearings of it do not agree.
    expect(await short('yes', 'no')).toEqual([])
    expect(await short('two', 'to')).toEqual([['two', true]])
  })

  it('a noise that stops it is no words, and it is said when that is over', async () => {
    await ready()
    await quiet(20)
    next = ''
    await plays(plus(back, placed(speech(9, 0.5, -28), 1, 3), noise(3, 3, -66)))
    await quiet(60)
    expect(kinds()).toEqual(['ready', 'over', 'after'])
  })

  it('it may begin at once in a quiet room, and else when whoever is speaking is done', async () => {
    await ready()
    post({ type: 'turn' })
    expect(kinds()).toEqual(['ready', 'turn'])
    for (let i = 0; i < 20; i++) sound(new Float32Array(512).fill(0.5))
    post({ type: 'turn' })
    expect(kinds()).toEqual(['ready', 'turn'])
    await quiet(60)
    expect(kinds().filter((k) => k === 'turn')).toHaveLength(2)
    // Somebody who does not stop is not waited for longer than a second.
    for (let i = 0; i < 20; i++) sound(new Float32Array(512).fill(0.5))
    post({ type: 'turn' })
    for (let i = 0; i < 29; i++) sound(new Float32Array(512).fill(0.5))
    expect(kinds().filter((k) => k === 'turn')).toHaveLength(2)
    for (let i = 0; i < 3; i++) sound(new Float32Array(512).fill(0.5))
    expect(kinds().filter((k) => k === 'turn')).toHaveLength(3)
  })

  it('in a room where a film talks on it does not wait for a second of quiet, which never comes', async () => {
    const film = windowsOf(speech(21, 24, -40))
    for (const talks of [false, true]) {
      vi.resetModules()
      said = []
      await import('./ear')
      post({ type: 'start', root: '/', models: '/' })
      await ready()
      next = ''
      ;(made.engine as VoiceEngine).speaking = () => speaks
      let speaks = talks
      for (let i = 0; i < 400; i++) sound(film[i])
      // From here on somebody speaks all the while, to its detector.
      speaks = true
      const near = windowsOf(plus(back, placed(speech(9, 0.6, -14), 1, 3)))
      const own = windowsOf(SAID)
      for (const [i, w] of near.entries()) sound(w.map((x, k) => x + film[400 + i][k]), { own: own[i], clean: true, of: 1 })
      expect(kinds()).toContain('over')
      for (let i = 0; i < 120; i++) sound(film[500 + i])
      expect(kinds().includes('after')).toBe(talks)
    }
  })
})
