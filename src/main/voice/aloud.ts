// What Mayorly says out loud (MAYOR-88): a question it asks and the choices, or an answer, one piece after another. Never
// into a call, nor over somebody who is speaking, and it stops the moment somebody speaks into it. What they said is the
// answer, or something else to do; was it nothing for Mayorly, a question goes on where it was cut off, twice at most.
// The pieces are made by the computer's own voice (speak.ts) and played by the microphone's page (renderer/src/mic).
import { foldSearch } from '../../core/index'
import { soundsApart } from '../../shared/sounds'
import type { Speaker } from '../speak'
import type { FromEar, FromMic, ToEar, ToMic } from './wire'

/** The question has been on the screen for so long by then: it is not worth saying any more. */
const SOON_MS = 3_000
/** Whoever is speaking has so long to be done, by the voice process's count, and a bit for its answer. */
const TURN_MS = 1_300
/** The page did not say that it was over: a sound card that hangs. */
const LOST_MS = 5_000
const AGAIN = 2
/** Between two pieces: a person who reads five choices to you leaves you room to say which, too. And after a question asked again, before what was left of the choices. */
export const GAP_MS = 400
export const PAUSE_MS = 3_000

/** A number is written as a word by the recognizer, and as a digit where Mayorly read it out. */
const DIGIT: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12' }
const wordsOf = (x: string) => foldSearch(x).split(' ').filter(Boolean)
const same = (a: string, b: string) => (DIGIT[a] ?? a) === (DIGIT[b] ?? b)
const holds = (all: string[], w: string) => all.some((x) => same(x, w))
/** One of the things it says: from when, and for how long. Null when it was not said, or not yet. `cut`: somebody spoke into it, and it fell silent. */
export interface Spoken { text: string; at: number | null; ms: number; cut?: boolean }
/**
 * Of what it says, what it was saying between two moments, word by word and piece by piece, and what it was not. `into`:
 * something of it was to be heard just then, and not only a moment before: "one", said as the last choice is over, has
 * nothing over it.
 */
export interface During { words: string[]; said: string[]; yet: string[]; into: boolean }
/** Each word is as long as the others of its piece, as far as can be told, so a little on either side counts too. */
const AROUND_MS = 300
/** What it fell silent for began under its voice, though the words may be found only from there on (99 in 100 within 30 ms, all but a lost "yes" within 220; what is said next began after 350 at the earliest). */
const CUT_MS = 300

export function during(pieces: Spoken[], from: number, to: number): During {
  const out: During = { words: [], said: [], yet: [], into: pieces.some(({ at, ms, cut }) => at !== null && at + ms + (cut ? CUT_MS : 0) > from && at < to) }
  const within = (at: number, ms: number) => at + ms + AROUND_MS > from && at - AROUND_MS < to
  for (const { text, at, ms } of pieces) {
    const words = wordsOf(text)
    const each = ms / Math.max(1, words.length)
    if (at === null || !within(at, ms)) out.yet.push(text)
    else {
      out.said.push(text)
      out.words.push(...words.filter((_, i) => within(at + i * each, each)))
    }
  }
  return out
}

/** Whether these are words it was saying then, or sound like them, "wash the dishes" of "One, wash the dishes.", and not more like another choice. */
export function spokenBy({ said, yet }: During, heard: string): boolean {
  const words = wordsOf(heard)
  if (!words.length) return false
  const apart = (p: string) => {
    const its = wordsOf(p)
    return words.every((w) => holds(its, w)) ? 0 : Math.min(soundsApart(heard, p), soundsApart(heard, its.slice(1).join(' ')))
  }
  const near = Math.min(1, ...said.map(apart))
  return near <= 0.35 && yet.every((p) => apart(p) >= near)
}

/** What it calls the choices, in front of their names. */
const LABEL = /^(?:one|two|three|four|five)$/
const NUMBER = /^(?:one|won|two|to|too|three|four|for|five|\d)$/
/**
 * What was said into it, without the words it was saying itself just then, which get in front of theirs: "Two, first
 * one". Null when there is nothing else in it. A number after a word of a name stays with it: "twelve five", said into
 * "One, IEM twelve eight", is the end of another name, and not the fifth.
 */
export function withoutOwn(heard: string, own: string[]): string | null {
  const words = heard.split(/\s+/).filter((w) => wordsOf(w).length)
  const its = (w: string) => wordsOf(w).every((x) => holds(own, x))
  const from = words.findIndex((w) => !its(w))
  if (from < 0) return null
  const rest = words.slice(from).join(' ')
  // Past three it was talk that has a word of its own in it.
  return from > 3 || (NUMBER.test(wordsOf(rest).join(' ')) && !words.slice(0, from).every((w) => LABEL.test(wordsOf(w).join(' ')))) ? heard : rest
}

export interface AloudDeps {
  speaker: Pick<Speaker, 'say'>
  page(m: ToMic): void
  ear(m: ToEar): void
  /** There is a call, or nobody can say that there is none. */
  inCall(): Promise<boolean>
  /** It speaks from now on, or is done with it: the other computers in the room are told. */
  speaking(on: boolean): void
  /** The piece that has begun. */
  says(i: number): void
  /** It is over; `cut`: somebody spoke into it. */
  over(asks: boolean, cut: boolean): void
  log(...a: unknown[]): void
}

export interface Aloud {
  /** Says these; whatever it was saying gives way. `asks`: they are a question. `answered`: what somebody said since is still being made out, and may be the answer already. */
  say(pieces: string[], asks: boolean, answered?: () => boolean): void
  /** Silent at once, and nothing of it goes on; `over` is not called for it. */
  stop(): void
  /** Somebody spoke into it, as is known by their words. */
  cut(): void
  /** What it is saying just now. */
  now(): 'asks' | 'answers' | null
  /** It is asking for the second time, after somebody spoke into it. */
  again(): boolean
  /** A question was cut off, the room is quiet again, and it may go on. */
  waits(): boolean
  /** From where it was cut off. `unclear`: nobody knows what was said into it, which may have been the answer: it asks once more, and gives a moment for it before what is left of the choices. */
  goOn(unclear: boolean): void
  /** What it was saying between two moments, of what it says now or said last. */
  during(from: number, to: number): During
  fromPage(m: FromMic): void
  fromEar(m: FromEar): void
}

interface Talk {
  id: number
  pieces: string[]
  asks: boolean
  answered: () => boolean
  /** Which of the pieces are still to be said, and which of them it is at. */
  order: number[]
  at: number
  /** It has asked again, and leaves a moment for the answer before the next piece. */
  pause: boolean
  /** How often it went on after somebody spoke into it, and whether it is quiet again since. */
  again: number
  quiet: boolean
  /** The other computers were told that it speaks; the first sound of it has begun. */
  told: boolean
  heard: boolean
  begun: number
  spoken: Spoken[]
  guard: ReturnType<typeof setTimeout> | null
}

export function makeAloud(o: AloudDeps): Aloud {
  let n = 0
  let now: Talk | null = null
  let left: Talk | null = null
  let turn: (() => void) | null = null
  let last: Spoken[] = []

  const wait = <T>(ms: number, as: T) => new Promise<T>((yes) => setTimeout(() => yes(as), ms))

  async function run(t: Talk) {
    const sounds = t.order.map((i) => ({ i, sound: o.speaker.say(t.pieces[i]).catch(() => null) }))
    if (await o.inCall()) {
      if (now === t) o.log('not said out loud: there may be a call')
      return over(t, false)
    }
    if (now !== t) return
    t.told = true
    o.speaking(true)
    const free = new Promise<void>((yes) => (turn = yes))
    o.ear({ type: 'turn' })
    const [first] = await Promise.all([Promise.race([sounds[0].sound, wait(SOON_MS, null)]), Promise.race([free, wait(TURN_MS, undefined)])])
    while (now === t && t.answered() && Date.now() - t.begun < SOON_MS) await wait(50, undefined)
    if (now !== t) return
    if (!first) {
      o.log('not said out loud: this computer gave no voice in time')
      return over(t, false)
    }
    o.page({ type: 'talk', id: t.id })
    let ms = 0
    for (const { i, sound } of sounds) {
      const p = await sound
      if (now !== t) return
      if (!p) continue
      const gap = t.pause && i === t.order[1] ? PAUSE_MS : GAP_MS
      t.spoken[i].ms = (p.sound.length * 1000) / p.rate
      ms += t.spoken[i].ms + gap
      o.page({ type: 'piece', id: t.id, i, rate: p.rate, sound: p.sound, gap })
    }
    o.page({ type: 'last', id: t.id })
    t.guard = setTimeout(() => {
      o.page({ type: 'hush', id: t.id })
      over(t, false)
    }, ms + LOST_MS)
  }

  /** Done with it, for whatever reason; whether it was. */
  function end(t: Talk): boolean {
    if (now !== t) return false
    now = null
    if (t.guard) clearTimeout(t.guard)
    // The piece it was in goes no further.
    const cut = t.spoken[t.at]
    if (cut.at !== null) cut.ms = Math.min(cut.ms, Date.now() - cut.at)
    last = t.spoken
    if (t.told) o.speaking(false)
    return true
  }
  function over(t: Talk, cut: boolean) {
    if (!end(t)) return
    if (cut) t.spoken[t.at].cut = true
    left = cut && t.asks && t.again < AGAIN ? t : null
    o.over(t.asks, cut)
  }

  function start(t: Talk) {
    now = t
    left = null
    void run(t).catch((err) => {
      o.log('could not be said out loud:', err instanceof Error ? err.message : String(err))
      over(t, false)
    })
  }
  const talk = (pieces: string[], asks: boolean, answered: Talk['answered'], order = pieces.map((_, i) => i), again = 0, pause = false): Talk => ({ id: ++n, pieces, asks, answered, order, at: order[0], pause, again, quiet: false, told: false, heard: false, begun: Date.now(), spoken: pieces.map((text) => ({ text, at: null, ms: 0 })), guard: null })

  return {
    say(pieces, asks, answered = () => false) {
      this.stop()
      if (pieces.length) start(talk(pieces, asks, answered))
    },
    stop() {
      left = null
      const t = now
      if (!t) return
      o.page({ type: 'hush', id: t.id })
      end(t)
    },
    cut() {
      const t = now
      if (!t) return
      o.page({ type: 'hush', id: t.id })
      over(t, true)
    },
    now: () => (now ? (now.asks ? 'asks' : 'answers') : null),
    again: () => !!now?.again,
    waits: () => !!left?.quiet,
    goOn(unclear) {
      const t = left
      if (!t) return
      // Cut off as it asked again, it asks that once more, and then goes on where it would have.
      const asking = t.pause && !t.at
      const rest = t.pieces.map((_, i) => i).slice(asking ? t.order[1] : t.at)
      const pause = (unclear || asking) && t.pieces.length > 1
      start(talk(t.pieces, t.asks, t.answered, pause ? [0, ...rest.filter((i) => i > 0)] : rest, t.again + 1, pause))
    },
    during: (from, to) => during(now?.spoken ?? last, from, to),
    fromPage(m) {
      if (m.type !== 'says' && m.type !== 'said') return
      const t = now
      if (!t || t.id !== m.id) return
      if (m.type === 'said') {
        if (t.heard && !m.cut) o.log(`said all of it, ${Date.now() - t.begun} ms after it had the words`)
        return over(t, m.cut)
      }
      if (!t.heard) o.log(`${t.asks ? 'asks' : 'answers'} out loud${t.again ? ', going on' : ''}, ${Date.now() - t.begun} ms after it had the words`)
      // A call may have begun since: it is looked for again before each piece but the first, which was just now.
      if (t.heard) void o.inCall().then((call) => {
        if (!call || now !== t) return
        o.log('stopped: there may be a call')
        o.page({ type: 'hush', id: t.id })
        over(t, false)
      }, () => {})
      t.heard = true
      t.at = m.i
      t.spoken[m.i].at = Date.now()
      o.says(m.i)
    },
    fromEar(m) {
      if (m.type === 'turn') {
        turn?.()
        turn = null
      } else if (m.type === 'over') {
        const t = now
        if (!t) return o.log('somebody spoke as it ended')
        o.log(`somebody spoke into it after ${m.ms} ms`)
        // The page was told by the voice process itself, and has stopped by now, unless this one was still on its way there.
        o.page({ type: 'hush', id: t.id })
        over(t, true)
      } else if (m.type === 'after' && left) left.quiet = true
    },
  }
}
