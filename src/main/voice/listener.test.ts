import { describe, expect, it } from 'vitest'
import { pauseAfter, shaped } from '../../shared/voice'
import { Listener, LONG_MS, LONGEST_MS, PAUSE_MS, RATE, SPEECH_MS, WINDOW, type Utterance, type Words } from './listener'

// The listener cuts sound into utterances. The detector here is a stand-in with the same habits as Silero's: it says
// somebody speaks only once they have for SPEECH_MS, and that they stopped only after PAUSE_MS of quiet.

const LOUD = 0.5
/** What is said, for how long in ms, and how loud beside a voice near the microphone; a number alone is quiet. */
type Script = (number | [text: string, ms: number, loud?: number])[]

interface Room {
  slow?: number
  fails?: (text: string) => boolean
  /** Whether words louder than the talk around them may stand alone. */
  apart?: (text: string) => boolean
}
function room(o: Room = {}) {
  const heard: Utterance[] = []
  const failed: string[] = []
  /** Every piece of sound the recognizer was asked for, as the words in it. */
  const asked: string[] = []
  /** Every piece that was louder than the talk around it, with that talk. */
  const over: [text: string, around: string][] = []
  let loud = 0
  let quiet = 0
  let on = false
  const names = new Map<number, string>()
  /** Each saying is a level of its own, so the sound says what is in it. A bit of a word is no word. */
  const read = (samples: Float32Array) => {
    const there = new Map<number, number>()
    for (const x of samples) if (x) there.set(Math.round(x * 1e4), (there.get(Math.round(x * 1e4)) ?? 0) + 1)
    return [...there].filter(([, n]) => n > 0.35 * RATE).map(([x]) => names.get(x)!).join(' ')
  }
  const waiting: { at: number; done: () => void }[] = []
  let windows = 0
  const engine = {
    speaking(w: Float32Array) {
      const speaks = w.some((x) => x !== 0)
      loud = speaks ? loud + 1 : 0
      quiet = speaks ? 0 : quiet + 1
      if (!on && loud * 32 >= SPEECH_MS) on = true
      if (on && quiet * 32 >= PAUSE_MS) on = false
      return on
    },
    words(samples: Float32Array) {
      const text = read(samples)
      asked.push(text)
      return new Promise<Words>((resolve, reject) => {
        const done = () => (o.fails?.(text) ? reject(new Error('no memory')) : resolve({ text, sure: 0.9, pieces: 3, score: -0.3 }))
        if (!o.slow) done()
        else waiting.push({ at: windows + Math.ceil(o.slow / 32), done })
      })
    },
  }
  const ears = new Listener({
    engine,
    wait: (t) => pauseAfter(t, false),
    goesOn: ({ text }) => text.startsWith('tell the makers'),
    meant: (words) => shaped(words.text, false),
    apart(words, around) {
      over.push([words.text, read(around)])
      return (o.apart ?? ((t) => shaped(t, false)))(words.text)
    },
    heard: (u) => heard.push(u),
    failed: (e) => failed.push((e as Error).message),
  })
  return {
    heard, failed, asked, over,
    /** `deaf`: it is given quiet in place of what there is. */
    async play(script: Script, piece = WINDOW, deaf = false) {
      const all: number[] = []
      for (const x of script) {
        const [text, ms, loud = 1] = typeof x === 'number' ? ['', x] : x
        let level = 0
        if (text) {
          level = (LOUD + (names.size + 1) / 100) * loud
          names.set(Math.round(Math.fround(level) * 1e4), text)
        }
        for (let i = 0; i < (ms * RATE) / 1000; i++) all.push(level)
      }
      for (let i = 0; i < all.length; i += piece) {
        ears.feed(Float32Array.from(all.slice(i, i + piece)), deaf)
        windows = Math.floor((i + piece) / WINDOW)
        for (const w of waiting.splice(0)) if (w.at <= windows) w.done(); else waiting.push(w)
        await Promise.resolve()
        await Promise.resolve()
      }
    },
  }
}
const texts = (r: ReturnType<typeof room>) => r.heard.map((u) => u.text)

describe('what is said between two pauses', () => {
  it('comes whole, with how long it took and the quiet before it', async () => {
    const r = room()
    await r.play([1000, ['pause', 400], 1500, ['resume', 480], 1500])
    expect(texts(r)).toEqual(['pause', 'resume'])
    expect(r.heard[0].ms).toBeGreaterThan(300)
    expect(r.heard[0].ms).toBeLessThan(520)
    expect(r.heard[1].quiet).toBeGreaterThan(1300)
    expect(r.heard[1].quiet).toBeLessThan(1700)
    // The sound it goes by begins before the detector noticed, or the "s" of "switch" is lost.
    expect(r.heard[0].samples.findIndex((x) => x !== 0)).toBeGreaterThan(0)
  })

  it('a command that is whole is out soon after its last sound; one that may go on waits longer', async () => {
    const lag = async (text: string) => {
      const r = room()
      await r.play([500, [text, 500], 3000])
      return r.heard[0].lag
    }
    expect(await lag('pause')).toBeLessThan(420)
    expect(await lag('switch')).toBeLessThan(560)
    expect(await lag('switch')).toBeGreaterThan(420)
    expect(await lag('switch to')).toBeGreaterThan(1150)
    expect(await lag('and then she said')).toBeGreaterThan(600)
  })

  it('"switch", a breath and "to the dishes" are one', async () => {
    const r = room()
    await r.play([500, ['switch', 400], 380, ['to the dishes', 700], 1500])
    expect(texts(r)).toEqual(['switch to the dishes'])
    // The recognizer had been asked about the first half too, whose answer was dropped.
    expect(r.asked).toEqual(['switch', 'switch to the dishes'])
  })

  it('"pause" at the end of a sentence is a part of it', async () => {
    const r = room()
    await r.play([500, ['and then you hit', 900], 300, ['pause', 400], 1500])
    expect(texts(r)).toEqual(['and then you hit pause'])
  })

  it('a slow answer for the first half never stands for the whole', async () => {
    const r = room({ slow: 500 })
    await r.play([500, ['switch', 400], 300, ['to the dishes', 700], 3000])
    expect(texts(r)).toEqual(['switch to the dishes'])
  })

  it('sound in pieces of any length comes to the same', async () => {
    for (const piece of [1, 160, 511, 4096]) {
      const r = room()
      await r.play([500, ['pause', 400], 1000], piece === 1 ? 64 : piece)
      expect(texts(r), String(piece)).toEqual(['pause'])
    }
  })
})

describe('what is no command', () => {
  it('talk longer than any command is not turned into words at all, and what follows it is', async () => {
    const r = room()
    await r.play([500, ['a long story', LONG_MS + 2000], 2000, ['pause', 400], 1000])
    expect(r.asked).toEqual(['pause'])
    expect(texts(r)).toEqual(['pause'])
  })

  it('but what so far is a longer request may take its time, whole, and never more than half a minute', async () => {
    for (const slow of [0, 900]) {
      const r = room({ slow })
      await r.play([500, ['tell the makers', 3000], 400, ['the eye is lovely', 4000], 400, ['but far too small', 4000], 3000])
      expect(r.heard.map((u) => u.text), `${slow}`).toEqual(['tell the makers the eye is lovely but far too small'])
      expect(r.heard[0].ms).toBeGreaterThan(LONG_MS)
    }
    const r = room()
    await r.play([500, ['tell the makers', 3000], 400, ['the eye is lovely', LONGEST_MS], 3000, ['pause', 400], 1000])
    expect(r.heard.map((u) => u.text)).toEqual(['pause'])
  })

  it('a knock is too short, and one the recognizer finds no words in leaves the quiet around it', async () => {
    const r = room()
    await r.play([1000, ['tap', 60], 1000])
    expect(r.asked).toEqual([])
    const door = room()
    await door.play([1000, ['', 400] as never, 500, ['pause', 400], 1000])
    expect(texts(door)).toEqual(['pause'])
  })

  it('when the recognizer fails on one, that one is lost and the next is heard', async () => {
    const r = room({ fails: (t) => t === 'switch' })
    await r.play([500, ['switch', 400], 1500, ['pause', 400], 1500])
    expect(r.failed).toEqual(['no memory'])
    expect(texts(r)).toEqual(['pause'])
  })
})

describe('over a quieter voice that keeps talking', () => {
  // A stream on the speakers, 20 dB under one's own voice.
  const LOW = 0.1
  const talk = (text: string, ms: number): [string, number, number] => [text, ms, LOW]

  it('a command is heard by itself, once, and as soon after its last sound as in a quiet room', async () => {
    const r = room()
    await r.play([500, talk('so what I would do here', 4000), ['pause', 400], talk('is go back to the start of it', 3000), 1500])
    expect(texts(r)).toEqual(['pause'])
    expect(r.heard[0].ms).toBeGreaterThan(300)
    expect(r.heard[0].ms).toBeLessThan(520)
    expect(r.heard[0].lag).toBeLessThan(420)
    // Whose voice it was is told by that of the talk around, and only that is given.
    expect(r.over).toEqual([['pause', 'so what I would do here']])
  })

  it('"switch", a breath and "to the dishes" are one there too, and a second command is a second one', async () => {
    const r = room()
    await r.play([talk('and that is the whole trick', 3000), ['switch', 400], talk('so', 300), ['to the dishes', 700], talk('let us see', 900), ['pause', 400], talk('how it goes', 2000), 1500])
    expect(texts(r)).toEqual(['switch to the dishes', 'pause'])
  })

  it('a soft first sound is the command\'s own, not talk the next one must be louder than', async () => {
    const r = room()
    await r.play([talk('and that is the whole trick', 3000), ['s', 130, 0.2], ['witch', 400], talk('let us see', 1500), ['pause', 400, 0.45], talk('how it goes', 2000), 1500])
    expect(r.over.map(([, around]) => around)).toEqual(['and that is the whole trick', 'and that is the whole trick let us see'])
  })

  it('a line to add is waited for longer than talk is, also when the stream stops with it', async () => {
    const r = room()
    await r.play([talk('and that is the whole trick', 3000), ['add buy milk', 900], 1500])
    expect(texts(r)).toEqual(['add buy milk'])
  })

  it('once that voice has stopped, a command keeps its soft end, which loudness alone leaves off', async () => {
    const r = room()
    await r.play([talk('so that was it', 3000), 2000, ['add buy', 600], ['milk', 500, 0.08], 2500])
    expect(texts(r)).toEqual(['so that was it', 'add buy milk'])
    expect(r.heard.map((u) => u.over)).toEqual([false, false])
    // Also where the words of the whole take the recognizer longer than those of the loud part.
    const slow = room({ slow: 200 })
    await slow.play([talk('so that was it', 3000), 2000, ['add buy', 600], ['milk', 500, 0.08], 2500])
    expect(texts(slow)).toEqual(['so that was it', 'add buy milk'])
  })

  it('one that begins as that voice takes a breath waits for it no longer than a moment', async () => {
    const r = room()
    await r.play([talk('and that is the whole trick', 3000), 500, ['pause', 400], talk('is what they never tell you about it', 5000), 1500])
    expect(texts(r)).toEqual(['pause'])
    expect(r.heard[0].over).toBe(true)
    expect(r.heard[0].lag).toBeLessThan(1300)
  })

  it('a word that may not stand alone, one stressed in one\'s own sentence, stays a part of it', async () => {
    const r = room({ apart: () => false })
    await r.play([500, ['and then I said', 1500, 0.3], ['pause', 400], ['the video', 900, 0.3], 1500])
    expect(r.over.map(([text]) => text)).toEqual(['pause'])
    expect(texts(r)).toEqual(['and then I said pause the video'])
  })

  it('a bang and a syllable are no voice, and nothing loud makes it deaf to a normal one', async () => {
    const r = room()
    await r.play([talk('one more', 2000), ['bang', 30, 1.8], talk('of those', 1000), ['ah', 100, 1.8], talk('and we', 1000), ['pause', 400, 0.4], talk('are there', 1500), 1500])
    expect(r.over.map(([text]) => text)).toEqual(['pause'])
    expect(texts(r)).toEqual(['pause'])
    const shout = room()
    await shout.play([talk('one more', 2000), ['who is at the door', 1200, 1.8], talk('of those', 1000), ['pause', 400, 0.4], talk('and we are there', 1500), 1500])
    expect(texts(shout)).toEqual(['pause'])
  })

  it('with little or no talk before it there is nothing to be louder than', async () => {
    const r = room()
    await r.play([1000, ['no', 600, 0.3], ['pause', 400], 1500, ['resume', 400], 1500])
    expect(r.over).toEqual([])
    expect(texts(r)).toEqual(['no pause', 'resume'])
    // Talk that ended a while ago is not around any more.
    const later = room()
    await later.play([talk('see you tomorrow', 3000), 7000, ['no', 600, 0.3], ['pause', 400], 1500])
    expect(later.over).toEqual([])
  })

  it('talk that went on while it was given quiet in its place is around as before, and what was heard of it is what is compared', async () => {
    const r = room()
    await r.play([talk('so what I would do here', 4000)])
    await r.play([7000], WINDOW, true)
    await r.play([talk('is go', 300), ['pause', 400], talk('back to the start', 2000), 1500])
    expect(texts(r)).toEqual(['so what I would do here', 'pause'])
    expect(r.over).toEqual([['pause', 'so what I would do here']])
    // For longer than its sound is kept: nothing to compare with, and nothing made up.
    const late = room()
    await late.play([talk('so what I would do here', 4000)])
    await late.play([LONGEST_MS + 15_000], WINDOW, true)
    await late.play([talk('is go', 300), ['pause', 400], talk('back to the start', 2000), 1500])
    expect(late.over.map(([, around]) => around)).toEqual([''])
  })

  it('a louder voice that talks for longer than any command is talk, and the stream after it is around again', async () => {
    const r = room()
    await r.play([talk('so here we are', 3000), ['a long story', LONG_MS + 2000], talk('and now', 3000), ['pause', 400], talk('for the next one', 1500), 1500])
    expect(texts(r)).toEqual(['pause'])
    expect(r.over).toEqual([['pause', 'and now']])
  })

  it('when it cannot tell whose voice it was, that is told, and it listens on', async () => {
    let bad = true
    const r = room({ apart: () => { if (bad) throw new Error('no voice'); return true } })
    await r.play([talk('and that is', 2000), ['pause', 400], talk('the whole trick', 2000)])
    expect([r.failed, texts(r)]).toEqual([['no voice'], []])
    bad = false
    await r.play([['resume', 400], talk('of it', 2000), 1500])
    expect(texts(r)).toEqual(['resume'])
  })
})
