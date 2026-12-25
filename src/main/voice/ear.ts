// The voice process (Electron's utilityProcess, started by index.ts): the sound comes in on a port, words go out.
// Apart from the shell so that a slow moment here never holds up the desk, and so that the models' memory is
// given back whole when voice is turned off. It writes nothing and opens no connection.
import type { MessagePortMain } from 'electron'
import { CROWDED, forUs, LIKELY, LINE } from '../../shared/gate'
import { believed, calledBy, hintsFor, LEAN, nearly } from '../../shared/triggers'
import { nodded, pauseAfter, plainly, shaped } from '../../shared/voice'
import { makeEngine, type VoiceEngine } from './engine'
import { Floor } from './floor'
import { Lift, loudest, raised } from './lift'
import { AROUND_WORDS_MS, Listener, RATE, WINDOW, type Words } from './listener'
import { likeness, sameVoice, voiceprint } from './speaker'
import type { FromEar, Sound, ToEar, ToPage } from './wire'

const shell = process.parentPort
const say = (m: FromEar) => shell.postMessage(m)
const why = (err: unknown) => (err instanceof Error ? err.message : String(err))

let engine: VoiceEngine | null = null
let port: MessagePortMain | null = null
/** What it was told last, which is before its models are in as often as not. */
let expected: Extract<ToEar, { type: 'expect' }> = { type: 'expect', phrases: [], names: null, waits: false }
/** Until when there is talk in the room. */
let crowd = 0
let teaching = false
let loud = 0
let frames = 0
/** The room has been quiet through what comes in now: nobody speaks in it. */
let quiet = false
/** As much louder as the detector may be given it. */
let most = 1
const lift = new Lift()
/** Mayorly wants to say something, and waits for whoever is speaking: so many windows more. */
let turn = 0
const TURN = 31
/** Somebody spoke into it, and it has been quiet for so many windows since; null when nobody did. */
let after: number | null = null
/** How much of the last ten seconds or so somebody has been speaking, 0 to 1: a film or a stream never gives a second of quiet. */
let talked = 0
/** A second: one breathes in, or says "um", and goes on. */
const AFTER = 31

/** How far the lean bent what was heard into these words, for each piece of them and in all. */
const bending = (plain: Words, words: Words) => ((bent) => ({ strain: bent / Math.max(1, words.pieces), bent }))(Math.max(0, plain.score - words.score))

type Studied = Words & { plain: string; strain: number; bent: number; who: number[] | null }

/** Has the shape of a command, or surely sounds like something for Mayorly. */
const meant = ({ text }: Words) => !!text && (shaped(text, expected) || (!!expected.names && forUs(text, expected.names) >= LIKELY))
/** Shorter than any command but the shortest, and bent this far into one: "clear" with its end left off, heard as "Pause". */
const SCRAP_MS = 300
const SCRAP_STRAIN = 0.5
/** "Wake up" over a stream, by the recognizer that waits for nothing else: bent no further than this. */
const WOKEN_STRAIN = 1.5
/** One word said into its own voice, which only the recognizer that leans toward the answers can make out: this surely, then. */
const SCRAP_SURE = 0.4

const listener = () =>
  new Listener({
    engine: {
      speaking: (w) => !quiet && engine!.speaking(lift.take(w, most)),
      // Words that may be a command, by the book or in the person's own words, are looked at twice while the pause goes on:
      // without the hints, and for whose voice it is.
      async words(samples): Promise<Studied> {
        let words = await engine!.words(samples)
        const own = teaching ? [] : (expected.own ?? [])
        const looks = () => teaching || shaped(words.text, expected)
        let known = looks()
        let plain: Words | null = null
        // The person's own words, which may have been taken for something like them: heard once more with nothing else expected.
        if (own.length && !calledBy(words.text, own) && (known || nearly(words.text, own).length)) {
          plain = await engine!.words(samples, true)
          const near = calledBy(plain.text, own) ? [] : [...new Set([...nearly(words.text, own), ...nearly(plain.text, own)])]
          const again = near.length ? await engine!.among(samples, hintsFor(near), LEAN) : null
          const mine = again && calledBy(again.text, own)
          if (mine && believed(mine, plain.text, bending(plain, again)) !== null) words = again
          known = looks()
        }
        const likely = known || !expected.names ? 0 : forUs(words.text, expected.names)
        if (!words.text || (!known && likely < (Date.now() < crowd ? CROWDED : LINE) && !(expected.names && expected.waits))) return { ...words, plain: words.text, strain: 0, bent: 0, who: null }
        plain ??= await engine!.words(samples, true)
        const voice = engine!.voice(samples)
        const studied: Studied = { ...words, plain: plain.text, ...bending(plain, words), who: voice && [...voice] }
        if (expected.names && !teaching && (known || expected.waits || likely >= LIKELY)) {
          const { text, sure, strain, bent, who } = studied
          say({ type: 'soon', text, plain: studied.plain, sure, strain, bent, who, ms: Math.max(0, Math.round((samples.length * 1000) / RATE) - AROUND_WORDS_MS) })
        }
        return studied
      },
    },
    wait: (text) => pauseAfter(text, expected),
    meant,
    asleep: () => !!expected.asleep,
    // An answer to a question of its own, what follows the person's own words, or what the filter surely takes for a request.
    goesOn: ({ text }) => !!expected.open || (!!expected.own && !!calledBy(text, expected.own)) || (!!expected.names && forUs(text, expected.names) >= LIKELY),
    // Only such words, and only in another voice than the talk they were louder than: one stresses words in one's own.
    apart(words, around, ms) {
      const { who, strain } = words as Studied
      if (expected.asleep) return shaped(words.text, { phrase: expected.phrase }) && strain < WOKEN_STRAIN
      if (!meant(words) || !who || (ms < SCRAP_MS && strain >= SCRAP_STRAIN)) return false
      const talk = engine!.voice(around)
      return !!talk && !sameVoice(who, talk)
    },
    heard: (u) => {
      const { text, plain, sure, strain, bent, who } = u as typeof u & Studied
      const [from, to] = [Math.ceil(((u.lag + u.ms) * RATE) / 1000 / WINDOW) + 8, Math.floor((u.lag * RATE) / 1000 / WINDOW) - 4]
      if (meant(u)) floor.said(from, to, (windows) => ((print) => !!who && !!print && sameVoice(who, print))(engine!.voice(joined(windows))))
      floor.heard(from, to)
      // Whether it was Mayorly's own voice after all, which came through the canceller and past the floor.
      const its = who && floor.voice()
      const print = its ? engine!.voice(its) : null
      say({ type: 'heard', text, plain, sure, strain, bent, who, loud: Math.round(20 * Math.log10(loudest(u.samples) + 1e-6)), ms: u.ms, quiet: Math.min(u.quiet, 1e9), lag: Math.round(u.lag), over: u.over, ...(print ? { own: likeness(voiceprint([[...print]]), who!) } : {}) })
    },
    talked(from, to) {
      const [a, b, by] = [Math.ceil(from / WINDOW) + 8, Math.floor(to / WINDOW) - 4, 94]
      for (let at = a; at > b; at -= by) floor.heard(at, Math.max(b, at - by))
    },
    failed: (err) => say({ type: 'trouble', why: why(err) }),
  })

let ears: Listener | null = null
const joined = (windows: Float32Array[]) => {
  const all = new Float32Array(windows.length * WINDOW)
  windows.forEach((w, i) => all.set(w, i * WINDOW))
  return all
}
const floor = new Floor({
  feed(w, nothing) {
    quiet ||= nothing
    ears ??= listener()
    ears.feed(w, nothing)
  },
  voiced: (windows) => engine!.voiced(raised(windows, most)),
  softer: (on) => port?.postMessage({ softer: on } satisfies ToPage),
  perhaps(windows) {
    const samples = joined(windows)
    void (async () => {
      const [words, plain] = [await engine!.words(samples), await engine!.words(samples, true)]
      const short = (x: string) => plainly(x) ?? nodded(x)
      const is = short(words.text)
      if (is === null || (plain.text ? is !== short(plain.text) : words.sure < SCRAP_SURE)) return
      const voice = engine!.voice(samples)
      say({ type: 'heard', text: words.text, plain: plain.text || words.text, sure: words.sure, ...bending(plain, words), who: voice && [...voice], loud: Math.round(20 * Math.log10(loudest(samples) + 1e-6)), ms: Math.round((samples.length * 1000) / RATE), quiet: 0, lag: 0, own: 0, perhaps: true })
    })().catch((err) => say({ type: 'trouble', why: why(err) }))
  },
  over(windows) {
    port?.postMessage({ hush: true } satisfies ToPage)
    after = 0
    say({ type: 'over', ms: Math.round((windows * WINDOW * 1000) / RATE) })
  },
})
function sound(s: Sound) {
  if (!engine) return
  const samples = s.sound
  most = s.lift
  try {
    for (let i = 0; i + WINDOW <= samples.length; i += WINDOW) {
      quiet = s.quiet
      const returned = floor.take(samples.subarray(i, i + WINDOW), s.own?.subarray(i, i + WINDOW) ?? null, s.of, s.clean)
      if (returned) {
        say({ type: 'returned', ...returned })
        const learned = returned.late === null ? null : floor.learned()
        if (learned) say({ type: 'room', ...learned })
      }
      if (!floor.mine) talked += ((ears?.busy ? 1 : 0) - talked) / 300
    }
  } catch (err) {
    // A bad moment in the detector: what was being said is lost, and it listens on.
    ears = null
    say({ type: 'trouble', why: why(err) })
  }
  if (turn > 0 && (!ears?.busy || !--turn)) {
    turn = 0
    say({ type: 'turn' })
  }
  if (after !== null) {
    after = (ears?.busy && talked < 0.5) || floor.stirs(samples.subarray(-WINDOW)) ? 0 : after + 1
    if (after >= AFTER) {
      after = null
      say({ type: 'after' })
    }
  }
  if (!teaching) return
  for (const v of samples) loud = Math.max(loud, Math.abs(v) * most)
  if (++frames % 3) return
  say({ type: 'level', loud })
  loud = 0
}

shell.on('message', (e) => {
  const m = e.data as ToEar
  if (m.type === 'start') {
    const t = Date.now()
    makeEngine(m.root, m.models).then(
      (made) => {
        engine = made
        engine.expect(expected.phrases, expected.names ?? [])
        say({ type: 'ready', ms: Date.now() - t })
      },
      (err) => say({ type: 'broken', why: why(err) }),
    )
  } else if (m.type === 'sound') {
    port?.close()
    port = e.ports[0] ?? null
    ears = null
    floor.knew(null)
    port?.on('message', (x) => {
      const s = x.data as Sound
      if (s?.sound instanceof Float32Array && s.sound.length <= RATE) sound(s)
    })
    port?.start()
  } else if (m.type === 'expect') {
    expected = m
    engine?.expect(m.phrases, m.names ?? [])
  } else if (m.type === 'room') {
    floor.knew(m.known)
  } else if (m.type === 'crowd') {
    crowd = m.until
  } else if (m.type === 'teach') {
    teaching = m.on
  } else if (m.type === 'turn') {
    // In a quiet room the sound comes a second at a time: the answer does not wait for it.
    if (ears?.busy) turn = TURN
    else say({ type: 'turn' })
  }
})
