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
/** What was said counts as just said for so long. */
const LATELY_MS = 2_500

const wordsOf = (x: string) => foldSearch(x).split(' ').filter(Boolean)
/** What it has said just now, and what it had still to say. */
export interface Lately { said: string[]; yet: string[] }

/** Whether these are words it was saying, or sound like them, "wash the dishes" of "One, wash the dishes.", and not more like a choice it had not come to yet. */
export function spokenBy({ said, yet }: Lately, heard: string): boolean {
  const words = wordsOf(heard)
  if (!words.length) return false
  const apart = (p: string) => {
    const its = wordsOf(p)
    return words.every((w) => its.includes(w)) ? 0 : Math.min(soundsApart(heard, p), soundsApart(heard, its.slice(1).join(' ')))
  }
  const near = Math.min(1, ...said.map(apart))
  return near <= 0.35 && yet.every((p) => apart(p) >= near)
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
  /** What it is saying just now. */
  now(): 'asks' | 'answers' | null
  /** A question was cut off, the room is quiet again, and it may go on. */
  waits(): boolean
  goOn(): void
  /** What it is saying or just said. */
  lately(): Lately
  fromPage(m: FromMic): void
  fromEar(m: FromEar): void
}

interface Talk {
  id: number
  pieces: string[]
  asks: boolean
  answered: () => boolean
  /** The piece it is at. */
  at: number
  /** How often it went on after somebody spoke into it, and whether it is quiet again since. */
  again: number
  quiet: boolean
  /** The other computers were told that it speaks; the first sound of it has begun. */
  told: boolean
  heard: boolean
  begun: number
  guard: ReturnType<typeof setTimeout> | null
}

export function makeAloud(o: AloudDeps): Aloud {
  let n = 0
  let now: Talk | null = null
  let left: Talk | null = null
  let turn: (() => void) | null = null
  let last: Lately & { until: number } = { until: 0, said: [], yet: [] }

  const wait = <T>(ms: number, as: T) => new Promise<T>((yes) => setTimeout(() => yes(as), ms))

  async function run(t: Talk) {
    const sounds = t.pieces.slice(t.at).map((p, k) => ({ i: t.at + k, sound: o.speaker.say(p).catch(() => null) }))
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
      ms += (p.sound.length * 1000) / p.rate + 220
      o.page({ type: 'piece', id: t.id, i, rate: p.rate, sound: p.sound })
    }
    o.page({ type: 'last', id: t.id })
    t.guard = setTimeout(() => {
      o.page({ type: 'hush', id: t.id })
      over(t, false)
    }, ms + LOST_MS)
  }

  const upTo = (t: Talk): Lately => ({ said: t.pieces.slice(0, t.at + 1), yet: t.pieces.slice(t.at + 1) })
  /** Done with it, for whatever reason; whether it was. */
  function end(t: Talk): boolean {
    if (now !== t) return false
    now = null
    if (t.guard) clearTimeout(t.guard)
    last = { until: Date.now() + LATELY_MS, ...upTo(t) }
    if (t.told) o.speaking(false)
    return true
  }
  function over(t: Talk, cut: boolean) {
    if (!end(t)) return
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
  const talk = (pieces: string[], asks: boolean, answered: Talk['answered'], at = 0, again = 0): Talk => ({ id: ++n, pieces, asks, answered, at, again, quiet: false, told: false, heard: false, begun: Date.now(), guard: null })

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
    now: () => (now ? (now.asks ? 'asks' : 'answers') : null),
    waits: () => !!left?.quiet,
    goOn() {
      const t = left
      if (t) start(talk(t.pieces, t.asks, t.answered, t.at, t.again + 1))
    },
    lately: () => (now ? upTo(now) : Date.now() <= last.until ? last : { said: [], yet: [] }),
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
      o.says(m.i)
    },
    fromEar(m) {
      if (m.type === 'turn') {
        turn?.()
        turn = null
      } else if (m.type === 'over') {
        // The page was told by the voice process itself, and has stopped by now.
        if (!now) return
        o.log(`somebody spoke into it after ${m.ms} ms${m.clean ? '' : ', with its own voice still in the microphone'}`)
        over(now, true)
      } else if (m.type === 'after' && left) left.quiet = true
    },
  }
}
