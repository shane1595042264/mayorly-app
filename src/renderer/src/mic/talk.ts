// What Mayorly says out loud (MAYOR-88), played in the microphone's own page. Its voice comes out of the speakers and
// back into the microphone, and somebody may answer before it is done. So Chromium's own echo canceller is at work for as
// long as it talks, on a second opening of the same microphone (all day it would cost power for nothing), and the same
// sound goes into the tap beside what is heard, at the same moment, for the voice process to compare (main/voice/own.ts).
import type { FromMic, ToMic } from '../../../main/voice/wire'

/** The microphone as it is open now. */
export interface OpenMic {
  ctx: AudioContext
  tap: AudioNode
  /** Its sound, on the tap's first input. */
  raw: AudioNode
  /** What this computer plays is taken out of it all the time already. */
  clean: boolean
  /** The same microphone once more, with that taken out. */
  again(): Promise<MediaStream>
}

/** Between two pieces, before the first, and how fast it goes silent, in seconds. */
const GAP = 0.22
const LEAD = 0.05
const FADE = 0.012
/** Speakers far behind (AirPlay is two seconds late) are waited for, but for this much, which the voice process looks back anyway: more than there is would put the sound before what it is held against. */
const BEHIND = 0.15
/** The room has let go of it after so long. */
const RING = 0.5
/** The canceller stays for so long after it: the answer comes, or it goes on. In ms. */
const KEEP_MS = 10_000

export const cancels = (stream: MediaStream) => {
  // "all" and "browser" are newer than TypeScript's list.
  const by = stream.getAudioTracks()[0]?.getSettings().echoCancellation as boolean | string | undefined
  return by !== undefined && by !== false
}

interface Talk {
  id: number
  mic: OpenMic
  play: AudioContext
  out: GainNode
  /** The same for the tap alone. A source that is always at work holds its input open between two pieces. */
  shadow: GainNode
  hold: ConstantSourceNode
  /** The tap's clock against the speakers', once it is running. */
  apart: number | null
  /** The next piece begins no sooner. */
  at: number
  sources: AudioBufferSourceNode[]
  timers: number[]
  /** Pieces that are still to be played, and whether there are more to come. */
  left: number
  all: boolean
  over: boolean
}

export function talker(o: { says(m: FromMic): void; mic(): OpenMic | null }) {
  let now: Talk | null = null
  /** Its number: the last of its sound is still on the way when it is over. */
  let last = 0
  let clean: { mic: OpenMic; stream: MediaStream; source: MediaStreamAudioSourceNode } | null = null
  let opening = 0
  let keep = 0

  /** Back to the microphone as it is. */
  function dirty() {
    opening++
    window.clearTimeout(keep)
    if (!clean) return
    const { mic, stream, source } = clean
    clean = null
    source.disconnect()
    for (const t of stream.getTracks()) t.stop()
    if (mic === o.mic()) mic.raw.connect(mic.tap, 0, 0)
  }
  async function cleaned(mic: OpenMic) {
    window.clearTimeout(keep)
    if (mic.clean || clean?.mic === mic) return
    dirty()
    const mine = ++opening
    // Refused or gone: it goes on with the sound as it is, and is slower to believe that somebody spoke.
    const stream = await mic.again().catch(() => null)
    if (!stream) return
    if (mine !== opening || mic !== o.mic() || !cancels(stream)) return stream.getTracks().forEach((t) => t.stop())
    const source = mic.ctx.createMediaStreamSource(stream)
    source.connect(mic.tap, 0, 0)
    mic.raw.disconnect(mic.tap, 0, 0)
    clean = { mic, stream, source }
    stream.getAudioTracks()[0].onended = dirty
  }

  /** The sound of it is over: the speakers, the tap's second input. */
  function gone(t: Talk) {
    for (const x of t.timers) window.clearTimeout(x)
    t.hold.stop()
    t.shadow.disconnect()
    void t.play.close().catch(() => {})
    if (now === t) now = null
  }
  function done(t: Talk, cut: boolean) {
    if (t.over) return
    t.over = true
    o.says({ type: 'said', id: t.id, cut })
    // What has been given to the speakers is still on its way out of them, and then rings on in the room.
    t.timers.push(window.setTimeout(() => gone(t), ((t.play.outputLatency || 0) + RING) * 1000))
    window.clearTimeout(keep)
    keep = window.setTimeout(dirty, KEEP_MS)
  }
  function hush() {
    const t = now
    if (!t || t.over) return
    for (const x of t.timers.splice(0)) window.clearTimeout(x)
    t.out.gain.setTargetAtTime(0, t.play.currentTime, FADE)
    t.shadow.gain.setTargetAtTime(0, t.mic.ctx.currentTime, FADE)
    for (const s of t.sources) s.stop(s.context.currentTime + 6 * FADE)
    done(t, true)
  }

  function begin(id: number) {
    if (now) {
      hush()
      gone(now)
    }
    last = id
    const mic = o.mic()
    if (!mic) return o.says({ type: 'said', id, cut: true })
    const play = new AudioContext({ latencyHint: 'interactive' })
    const out = play.createGain()
    out.connect(play.destination)
    const shadow = mic.ctx.createGain()
    shadow.connect(mic.tap, 0, 1)
    const hold = new ConstantSourceNode(mic.ctx, { offset: 0 })
    hold.connect(shadow)
    hold.start()
    now = { id, mic, play, out, shadow, hold, apart: null, at: 0, sources: [], timers: [], left: 0, all: false, over: false }
    void cleaned(mic)
  }
  async function piece(i: number, rate: number, sound: Int16Array) {
    const t = now
    if (!t || t.over) return
    t.left++
    await t.play.resume()
    if (now !== t || t.over) return
    const buffer = new AudioBuffer({ length: Math.max(1, sound.length), sampleRate: rate, numberOfChannels: 1 })
    buffer.copyToChannel(Float32Array.from(sound, (x) => x / 32768), 0)
    t.apart ??= t.mic.ctx.currentTime - t.play.currentTime
    const at = Math.max(t.at, t.play.currentTime + LEAD)
    t.at = at + buffer.duration + GAP
    const late = Math.max(0, (t.play.outputLatency || 0) - BEHIND)
    for (const [ctx, to, when] of [[t.play, t.out, at], [t.mic.ctx, t.shadow, at + t.apart + late]] as const) {
      const s = ctx.createBufferSource()
      s.buffer = buffer
      s.connect(to)
      s.start(when)
      t.sources.push(s)
      if (ctx === t.play) s.onended = () => {
        t.left--
        ended(t)
      }
    }
    t.timers.push(window.setTimeout(() => o.says({ type: 'says', id: t.id, i }), (at - t.play.currentTime) * 1000))
  }
  const ended = (t: Talk) => {
    if (t.all && !t.left) done(t, false)
  }

  return {
    take(m: ToMic) {
      if (m.type === 'talk') return begin(m.id)
      if (now?.id !== m.id) return
      if (m.type === 'hush') return hush()
      if (m.type === 'piece') return void piece(m.i, m.rate, m.sound)
      now.all = true
      ended(now)
    },
    /** Somebody speaks into it. */
    hush,
    /** The microphone is closed or another is opened: nothing can be said meanwhile. */
    lost() {
      const t = now
      hush()
      if (t) gone(t)
      if (clean) clean = (clean.stream.getTracks().forEach((x) => x.stop()), null)
      opening++
      window.clearTimeout(keep)
    },
    /** What goes with a piece of the tap's sound. */
    about: (): { clean: boolean; of: number } => ({ clean: !!clean || !!o.mic()?.clean, of: now?.id ?? last }),
  }
}
