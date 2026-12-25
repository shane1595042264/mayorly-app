import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Piece } from '../speak'
import { during, makeAloud, spokenBy, withoutOwn } from './aloud'
import type { ToEar, ToMic } from './wire'

// What is said out loud, from the words to the page that plays them: when it begins, what goes silent and what goes on.

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** A piece of so many ms. */
const sound = (ms: number): Piece => ({ rate: 1000, sound: new Int16Array(ms) })

function setup(o: { says?: (t: string) => Promise<Piece | null>; call?: boolean; busy?: boolean } = {}) {
  const w = { page: [] as ToMic[], ear: [] as ToEar[], speaking: [] as boolean[], says: [] as number[], over: [] as string[], made: [] as string[], logs: [] as string[] }
  const a = makeAloud({
    speaker: { say: (t) => (w.made.push(t), o.says ? o.says(t) : Promise.resolve(sound(1000))) },
    page: (m) => void w.page.push(m),
    ear: (m) => {
      w.ear.push(m)
      if (!o.busy) a.fromEar({ type: 'turn' })
    },
    inCall: async () => !!o.call,
    speaking: (on) => void w.speaking.push(on),
    says: (i) => void w.says.push(i),
    over: (asks, cut) => void w.over.push(`${asks ? 'asks' : 'answers'}${cut ? ' cut' : ''}`),
    log: (...x) => void w.logs.push(x.join(' ')),
  })
  const id = () => w.page.findLast((m) => m.type === 'talk')!.id
  return {
    ...w, a, id,
    kinds: () => w.page.map((m) => (m.type === 'piece' ? `piece ${m.i}` : m.type)),
    plays: (i: number) => a.fromPage({ type: 'says', id: id(), i }),
    done: (cut = false) => a.fromPage({ type: 'said', id: id(), cut }),
  }
}
const THREE = ['Which one?', 'One, wash the dishes.', 'Two, wash the car.']

describe('what is said out loud', () => {
  it('stops before its next piece when a call begins meanwhile', async () => {
    const o = { call: false }
    const x = setup(o)
    x.a.say(THREE, true)
    await pass(0)
    x.plays(0)
    await pass(0)
    expect(x.a.now()).toBe('asks')
    o.call = true
    x.plays(1)
    await pass(0)
    expect([x.a.now(), x.kinds().at(-1), x.over]).toEqual([null, 'hush', ['asks']])
  })

  it('goes to the page piece by piece, all of it made at once; the others in the room are told first', async () => {
    const x = setup()
    x.a.say(THREE, true)
    await pass(0)
    expect(x.made).toEqual(THREE)
    expect(x.kinds()).toEqual(['talk', 'piece 0', 'piece 1', 'piece 2', 'last'])
    expect([x.speaking, x.ear, x.a.now()]).toEqual([[true], [{ type: 'turn' }], 'asks'])
    x.plays(0)
    x.plays(1)
    expect(x.says).toEqual([0, 1])
    expect(x.a.during(Date.now(), Date.now())).toMatchObject({ said: THREE.slice(0, 2), yet: THREE.slice(2) })
    await pass(1400)
    x.plays(2)
    x.done()
    expect([x.over, x.speaking, x.a.now(), x.a.waits()]).toEqual([['asks'], [true, false], null, false])
    // How long the first sound took is a line in the log, and none of the words are.
    expect(x.logs).toEqual([expect.stringMatching(/^asks out loud, \d+ ms/), expect.stringMatching(/^said all of it, \d+ ms/)])
    // What it was saying at a moment is still known when that is over: words take a while to be heard.
    expect(x.a.during(Date.now() - 1000, Date.now() - 900)).toMatchObject({ said: THREE.slice(0, 2), yet: THREE.slice(2) })
    await pass(3000)
    expect(x.a.during(Date.now(), Date.now()).said).toEqual([])
  })

  it('is not said in a call, nor by a computer that has no voice or a slow one, and then it is over at once', async () => {
    const call = setup({ call: true })
    call.a.say(THREE, true)
    await pass(0)
    expect([call.page, call.speaking, call.over]).toEqual([[], [], ['asks']])
    const none = setup({ says: async () => null })
    none.a.say(THREE, true)
    await pass(0)
    expect([none.page, none.speaking, none.over]).toEqual([[], [true, false], ['asks']])
    const slow = setup({ says: () => new Promise(() => {}) })
    slow.a.say(THREE, true)
    await pass(2900)
    expect(slow.over).toEqual([])
    await pass(200)
    expect([slow.page, slow.over]).toEqual([[], ['asks']])
  })

  it('a piece that could not be made is left out', async () => {
    const x = setup({ says: async (t) => (t.startsWith('One') ? null : sound(500)) })
    x.a.say(THREE, true)
    await pass(0)
    expect(x.kinds()).toEqual(['talk', 'piece 0', 'piece 2', 'last'])
  })

  it('waits for whoever is speaking, a second at the most', async () => {
    const x = setup({ busy: true })
    x.a.say(THREE, true)
    await pass(1200)
    expect(x.page).toEqual([])
    await pass(200)
    expect(x.kinds()[0]).toBe('talk')
    const y = setup({ busy: true })
    y.a.say(THREE, true)
    await pass(300)
    y.a.fromEar({ type: 'turn' })
    await pass(0)
    expect(y.kinds()[0]).toBe('talk')
  })

  it('cut off by somebody, a question goes on at the piece it was at once it is quiet, twice at most', async () => {
    const x = setup()
    x.a.say(THREE, true)
    await pass(0)
    x.plays(0)
    x.plays(1)
    for (const round of [1, 2]) {
      x.a.fromEar({ type: 'over', ms: 900 })
      // Its page stops by itself, and says so later.
      x.done(true)
      expect(x.over).toHaveLength(round)
      expect(x.a.waits()).toBe(false)
      x.a.fromEar({ type: 'after' })
      expect(x.a.waits()).toBe(true)
      x.a.goOn(false)
      await pass(0)
      expect(x.kinds().slice(-4)).toEqual(['talk', 'piece 1', 'piece 2', 'last'])
      expect(x.page.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-2)).toEqual([400, 400])
      x.plays(1)
    }
    x.a.fromEar({ type: 'over', ms: 900 })
    x.a.fromEar({ type: 'after' })
    expect([x.a.waits(), x.over]).toEqual([false, ['asks cut', 'asks cut', 'asks cut']])
    expect(x.speaking).toEqual([true, false, true, false, true, false])
  })

  it('tells the page as well when somebody speaks into it: the next thing to say may still be on its way there', async () => {
    const x = setup()
    x.a.say(['You have three coins.'], false)
    await pass(0)
    x.a.say(THREE, true)
    await pass(0)
    const [first, second] = x.page.flatMap((m) => (m.type === 'talk' ? [m.id] : []))
    // Spoken into the end of the first, of which the voice process told the page.
    x.a.fromEar({ type: 'over', ms: 900 })
    expect(x.page.filter((m) => m.type === 'hush').map((m) => m.id)).toEqual([first, second])
  })

  it('where nobody knows what was said into it, it asks again and leaves a moment before what is left, in the question itself as well', async () => {
    const x = setup()
    x.a.say(THREE, true)
    await pass(0)
    x.plays(0)
    x.a.cut()
    expect([x.kinds().at(-1), x.over, x.a.now()]).toEqual(['hush', ['asks cut'], null])
    x.a.fromEar({ type: 'after' })
    x.a.goOn(true)
    await pass(0)
    expect(x.kinds().slice(-5)).toEqual(['talk', 'piece 0', 'piece 1', 'piece 2', 'last'])
    expect(x.page.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-3)).toEqual([400, 3000, 400])
    x.plays(0)
    x.plays(1)
    x.plays(2)
    x.a.fromEar({ type: 'over', ms: 900 })
    x.a.fromEar({ type: 'after' })
    x.a.goOn(true)
    await pass(0)
    expect(x.kinds().slice(-4)).toEqual(['talk', 'piece 0', 'piece 2', 'last'])
    expect(x.page.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-2)).toEqual([400, 3000])
  })

  it('cut off as it asks again, it asks once more and goes on where it would have, not with the first of them', async () => {
    for (const unclear of [true, false]) {
      const x = setup()
      x.a.say(THREE, true)
      await pass(0)
      x.plays(0)
      x.plays(1)
      x.plays(2)
      x.a.cut()
      x.a.fromEar({ type: 'after' })
      x.a.goOn(true)
      await pass(0)
      x.plays(0)
      x.a.cut()
      x.a.fromEar({ type: 'after' })
      x.a.goOn(unclear)
      await pass(0)
      expect(x.kinds().slice(-4), String(unclear)).toEqual(['talk', 'piece 0', 'piece 2', 'last'])
      expect(x.page.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-2)).toEqual([400, 3000])
    }
  })

  it('a question that is all there is of it is asked again, with nothing to wait for', async () => {
    const x = setup()
    x.a.say(['Did you mean, wash the dishes?'], true)
    await pass(0)
    x.plays(0)
    x.a.cut()
    x.a.fromEar({ type: 'after' })
    x.a.goOn(true)
    await pass(0)
    expect(x.kinds().slice(-3)).toEqual(['talk', 'piece 0', 'last'])
    expect(x.page.flatMap((m) => (m.type === 'piece' ? [m.gap] : [])).slice(-1)).toEqual([400])
  })

  it('an answer that was cut off is not taken up again', async () => {
    const x = setup()
    x.a.say(['Report, 12 minutes'], false)
    await pass(0)
    x.a.fromEar({ type: 'over', ms: 300 })
    x.a.fromEar({ type: 'after' })
    expect([x.a.waits(), x.over]).toEqual([false, ['answers cut']])
  })

  it('told to stop it is silent and says nothing of it; the next thing takes its place', async () => {
    const x = setup()
    x.a.say(THREE, true)
    await pass(0)
    const first = x.id()
    x.a.stop()
    expect(x.page.at(-1)).toEqual({ type: 'hush', id: first })
    expect([x.over, x.speaking, x.a.now()]).toEqual([[], [true, false], null])
    x.a.say(THREE, true)
    x.a.say(['Dishes, 3 minutes'], false)
    await pass(0)
    // The one in between never came to the page, and what the page says of the first is no news.
    expect(x.page.filter((m) => m.type === 'talk')).toHaveLength(2)
    x.a.fromPage({ type: 'said', id: first, cut: true })
    expect([x.a.now(), x.over]).toEqual(['answers', []])
    x.a.say([], false)
    expect(x.a.now()).toBeNull()
  })

  it('a page that never says it is done is told to stop, five seconds after it should have been', async () => {
    const x = setup()
    x.a.say(THREE, true)
    await pass(0)
    await pass(3 * 1400 + 4900)
    expect(x.over).toEqual([])
    await pass(200)
    expect([x.kinds().at(-1), x.over]).toEqual(['hush', ['asks']])
  })

  it('a voice that fails ends it as well', async () => {
    const x = setup({ says: () => Promise.reject(new Error('gone')) })
    x.a.say(THREE, true)
    await pass(10)
    expect([x.over, x.a.now(), x.page]).toEqual([['asks'], null, []])
  })
})

describe('the words it was saying', () => {
  const at = (i: number) => ({ words: [], said: THREE.slice(0, i + 1), yet: THREE.slice(i + 1), into: true })
  it('are its own, as they stand or as they sound', () => {
    for (const heard of ['Wash the dishes.', 'wash the dishes', 'One wash the dishes', 'one', 'Which one?', 'watch the dishes']) expect(spokenBy(at(1), heard), heard).toBe(true)
  })
  it('and nobody else\'s are not: another command, or a choice it had not come to', () => {
    for (const heard of ['switch to the report', 'never mind', 'two', 'wash the car', '']) expect(spokenBy(at(1), heard), heard).toBe(false)
    expect(spokenBy(at(2), 'wash the car')).toBe(true)
    expect(spokenBy({ words: [], said: [], yet: [], into: false }, 'one')).toBe(false)
    expect(spokenBy({ words: [], said: ['Which one?', "One, Baldur's Gate three."], yet: ["Two, Baldur's Gate stream."], into: true }, "Baldur's Gate stream")).toBe(false)
  })

  it('are its own as well where it read a number out, which the recognizer writes in words', () => {
    const own = (said: string, heard: string) => spokenBy({ words: [], said: [said], yet: [], into: true }, heard)
    for (const [said, heard] of [['One, Chapter 13.', 'chapter thirteen'], ['Two, Taxes 2025.', 'taxes twenty twenty five'], ['One, Area 51 tickets.', 'Area fifty-one tickets.'], ['One, IEM 12/8.', 'one IEM twelve eight'], ['One, GTA VI.', 'GTA six'], ['Three, 1:1 with Mike.', 'one on one with Mike']]) expect(own(said, heard), heard).toBe(true)
    expect(spokenBy({ words: [], said: ['One, Chapter 13.'], yet: ['Two, Chapter 14.'], into: true }, 'chapter fourteen')).toBe(false)
    const says = [{ text: 'One, Chapter 13.', at: 1000, ms: 1500 }]
    expect(during(says, 1000, 2600).words).toEqual(['one', 'chapter', 'thirteen'])
    expect(withoutOwn('Chapter thirteen, the second one.', ['one', 'chapter', 'thirteen'])).toBe('the second one.')
  })

  it('are known by when they were said, word by word, a little on either side', () => {
    // Four words in 1,600 ms from 1,000 on, and a piece it had not come to.
    const says = [{ text: 'One, wash the dishes.', at: 1000, ms: 1600 }, { text: 'Two, wash the car.', at: 3000, ms: 1600 }, { text: 'Three, wash the windows.', at: null, ms: 1600 }]
    expect(during(says, 1050, 1060)).toEqual({ words: ['one'], said: ['One, wash the dishes.'], yet: ['Two, wash the car.', 'Three, wash the windows.'], into: true })
    expect(during(says, 2200, 2500).words).toEqual(['the', 'dishes'])
    expect(during(says, 2500, 3100)).toMatchObject({ words: ['dishes', 'two'], said: ['One, wash the dishes.', 'Two, wash the car.'] })
    expect(during(says, 9000, 9500)).toMatchObject({ words: [], said: [] })
    // Between two of them, and right after the last one, nothing is over it, though the last word was a moment ago.
    expect(during(says, 2700, 2950)).toMatchObject({ words: ['dishes', 'two'], into: false })
    expect(during(says, 4650, 5100)).toMatchObject({ words: ['car'], into: false })
    expect(during(says, 4550, 5100)).toMatchObject({ words: ['car'], into: true })
  })

  it('and the end of another name is no number of a choice', () => {
    const its = ['one', 'iem', 'twelve', 'eight']
    for (const heard of ['IEM twelve five', 'twelve five', 'One, IEM twelve two']) expect(withoutOwn(heard, its), heard).toBe(heard)
    expect(withoutOwn('One, five', its)).toBe('five')
    expect(withoutOwn('Eight number five', its)).toBe('number five')
    expect(withoutOwn('twelve, the second one', its)).toBe('the second one')
  })

  it('in front of theirs they are taken off, and nothing is left of what was all its own', () => {
    const its = ['two', 'wash', 'the', 'car']
    expect(withoutOwn('Two, first one.', its)).toBe('first one.')
    expect(withoutOwn('Two wash the first one', its)).toBe('first one')
    expect(withoutOwn('The second one.', its)).toBe('second one.')
    expect(withoutOwn('Wash the car.', its)).toBeNull()
    expect(withoutOwn('', its)).toBeNull()
    // In the middle they are the person's, and so is a sentence that only begins like it.
    expect(withoutOwn('Never wash the car', its)).toBe('Never wash the car')
    expect(withoutOwn('wash the car two times today', its)).toBe('wash the car two times today')
  })

  it('waits while what somebody said is still made out, which may be the answer already, but not for long', async () => {
    let reading = true
    const x = setup()
    x.a.say(['Which one?', 'One, Dishes.'], true, () => reading)
    await pass(1_000)
    expect(x.page.map((m) => m.type)).not.toContain('talk')
    // It was the answer.
    x.a.stop()
    reading = false
    await pass(4_000)
    expect(x.page.map((m) => m.type)).not.toContain('talk')
    // It was nothing for Mayorly, or nobody can say within three seconds.
    for (const reads of [900, 9_000]) {
      const y = setup()
      reading = true
      setTimeout(() => (reading = false), reads)
      y.a.say(['Which one?', 'One, Dishes.'], true, () => reading)
      await pass(800)
      expect(y.page.map((m) => m.type)).not.toContain('talk')
      await pass(reads < 3_000 ? 300 : 2_400)
      expect(y.page.map((m) => m.type)).toContain('talk')
      reading = false
    }
  })
})
