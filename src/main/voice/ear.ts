// The voice process (Electron's utilityProcess, started by index.ts): the sound comes in on a port, words go out.
// Apart from the shell so that a slow moment here never holds up the desk, and so that the models' memory is
// given back whole when voice is turned off. It writes nothing and opens no connection.
import type { MessagePortMain } from 'electron'
import { CROWDED, forUs, LIKELY, LINE } from '../../shared/gate'
import { pauseAfter, shaped } from '../../shared/voice'
import { makeEngine, type VoiceEngine } from './engine'
import { Lift, loudest } from './lift'
import { AROUND_WORDS_MS, Listener, RATE, type Words } from './listener'
import { sameVoice } from './speaker'
import type { FromEar, Sound, ToEar } from './wire'

const shell = process.parentPort
const say = (m: FromEar) => shell.postMessage(m)
const why = (err: unknown) => (err instanceof Error ? err.message : String(err))

let engine: VoiceEngine | null = null
let port: MessagePortMain | null = null
/** What it was told last, which is before its models are in as often as not. */
let expected: Extract<ToEar, { type: 'expect' }> = { type: 'expect', phrases: [], choosing: false, phrase: '', called: false, names: null, waits: false }
/** Until when there is talk in the room. */
let crowd = 0
let teaching = false
let deaf = false
let loud = 0
let frames = 0
/** The room has been quiet through what comes in now: nobody speaks in it. */
let quiet = false
/** As much louder as the detector may be given it. */
let most = 1
const lift = new Lift()

type Studied = Words & { plain: string; strain: number; who: number[] | null }

/** Has the shape of a command, or surely sounds like something for Mayorly. */
const meant = ({ text }: Words) => !!text && (shaped(text, expected.choosing, expected.phrase, expected.called) || (!!expected.names && forUs(text, expected.names) >= LIKELY))
/** Shorter than any command but the shortest, and bent this far into one: "clear" with its end left off, heard as "Pause". */
const SCRAP_MS = 300
const SCRAP_STRAIN = 0.5

const listener = () =>
  new Listener({
    engine: {
      speaking: (w) => !quiet && engine!.speaking(lift.take(w, most)),
      // Words that may be a command, by the book or in the person's own words, are looked at twice while the pause goes on:
      // without the hints, and for whose voice it is.
      async words(samples): Promise<Studied> {
        const words = await engine!.words(samples)
        const known = teaching || shaped(words.text, expected.choosing, expected.phrase, expected.called)
        const likely = known || !expected.names ? 0 : forUs(words.text, expected.names)
        if (!words.text || (!known && likely < (Date.now() < crowd ? CROWDED : LINE) && !(expected.names && expected.waits))) return { ...words, plain: words.text, strain: 0, who: null }
        const plain = await engine!.words(samples, true)
        const voice = engine!.voice(samples)
        const studied: Studied = { ...words, plain: plain.text, strain: Math.max(0, (plain.score - words.score) / Math.max(1, words.pieces)), who: voice && [...voice] }
        if (expected.names && !teaching && (known || expected.waits || likely >= LIKELY)) {
          const { text, sure, strain, who } = studied
          say({ type: 'soon', text, plain: studied.plain, sure, strain, who, ms: Math.max(0, Math.round((samples.length * 1000) / RATE) - AROUND_WORDS_MS) })
        }
        return studied
      },
    },
    wait: (text) => pauseAfter(text, expected.choosing, expected.phrase),
    meant,
    // Only such words, and only in another voice than the talk they were louder than: one stresses words in one's own.
    apart(words, around, ms) {
      const { who, strain } = words as Studied
      if (!meant(words) || !who || (ms < SCRAP_MS && strain >= SCRAP_STRAIN)) return false
      const talk = engine!.voice(around)
      return !!talk && !sameVoice(who, talk)
    },
    heard: (u) => {
      const { text, plain, sure, strain, who } = u as typeof u & Studied
      say({ type: 'heard', text, plain, sure, strain, who, loud: Math.round(20 * Math.log10(loudest(u.samples) + 1e-6)), ms: u.ms, quiet: Math.min(u.quiet, 1e9), lag: Math.round(u.lag), over: u.over })
    },
    failed: (err) => say({ type: 'trouble', why: why(err) }),
  })

let ears: Listener | null = null
function sound(s: Sound) {
  if (!engine || deaf) return
  const samples = s.sound
  quiet = s.quiet
  most = s.lift
  ears ??= listener()
  try {
    ears.feed(samples)
  } catch (err) {
    // A bad moment in the detector: what was being said is lost, and it listens on.
    ears = null
    say({ type: 'trouble', why: why(err) })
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
    port?.on('message', (x) => {
      const s = x.data as Sound
      if (s?.sound instanceof Float32Array && s.sound.length <= RATE) sound(s)
    })
    port?.start()
  } else if (m.type === 'expect') {
    expected = m
    engine?.expect(m.phrases, m.names ?? [])
  } else if (m.type === 'crowd') {
    crowd = m.until
  } else if (m.type === 'teach') {
    teaching = m.on
  } else if (m.type === 'deaf') {
    deaf = m.on
    // What was being said as it began is not gone on with after it.
    ears = null
  }
})
