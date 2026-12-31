// Synthesised cues, with nothing to load: the desktop's HUD and the phone both play these.
// Each one marks a state change you might not be looking at: a weapon-swap thud when the task on the
// desk changes, a clack for a pick being browsed, a two-note rise for a tomato. One AudioContext,
// made on first use; cues are off while sound is off.

import type { ImpactStyle } from '@core/index'
import { dice, type Storm } from '../hud/strike'

let ctx: AudioContext | null = null
let enabled = true

/** With nothing played for this long the sound rests: left running, it draws silence a hundred times a second for as long as Mayorly is open. Longer than any alarm, which ends after 15 s. */
const REST_MS = 30_000
let rest: ReturnType<typeof setTimeout> | null = null
/** Told to rest: its state says so only a moment later, and a cue in between must wake it. */
let resting = false

function restLater() {
  if (rest) clearTimeout(rest)
  rest = setTimeout(() => {
    rest = null
    if (ctx?.state !== 'running') return
    resting = true
    void ctx.suspend().catch(() => {})
  }, REST_MS)
}

export function setSoundEnabled(on: boolean) {
  enabled = on
}

export function ac(preview = false): AudioContext | null {
  if (!enabled && !preview) return null
  try {
    ctx ??= new AudioContext()
    if (resting || ctx.state === 'suspended') void ctx.resume()
    resting = false
    restLater()
    return ctx
  } catch {
    return null
  }
}

/**
 * Make the AudioContext before the first cue needs it, once the page is idle: making one holds the
 * main thread about a tenth of a second on a phone, which the first tap after launch paid, its sheet
 * and its burst a few frames late. Made outside a tap it starts suspended; the first cue resumes it.
 */
export function warmAudio() {
  const make = () => {
    if (!enabled || ctx) return
    try {
      ctx = new AudioContext()
      restLater()
    } catch {
      // No sound here; ac() tries again when a cue asks.
    }
  }
  if (typeof requestIdleCallback === 'function') requestIdleCallback(make, { timeout: 3000 })
  else setTimeout(make, 1500)
}

export function tone(a: BaseAudioContext, freq: number, at: number, dur: number, gain: number, type: OscillatorType = 'sine', to: AudioNode = a.destination) {
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, at)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.006)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(to)
  o.start(at)
  o.stop(at + dur + 0.02)
}

export function click(a: BaseAudioContext, at: number, gain: number, hz: number, to: AudioNode = a.destination) {
  const len = Math.floor(a.sampleRate * 0.03)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 6)
  const src = a.createBufferSource()
  src.buffer = buf
  const bp = a.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = hz
  bp.Q.value = 1.4
  const g = a.createGain()
  g.gain.value = gain
  src.connect(bp).connect(g).connect(to)
  src.start(at)
}

/** A pitch that falls as it fades: the body of a hit. */
function drop(a: BaseAudioContext, from: number, to: number, at: number, fall: number, dur: number, gain: number, type: OscillatorType, out: AudioNode) {
  const o = a.createOscillator()
  const g = a.createGain()
  o.type = type
  o.frequency.setValueAtTime(from, at)
  o.frequency.exponentialRampToValueAtTime(to, at + fall)
  g.gain.setValueAtTime(0, at)
  g.gain.linearRampToValueAtTime(gain, at + 0.003)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(out)
  o.start(at)
  o.stop(at + dur + 0.02)
}

/** Air pulled past the ear: noise through a band that rises (or falls), swelling into the moment it ends. */
function whoosh(a: BaseAudioContext, at: number, dur: number, gain: number, out: AudioNode, from = 500, to = 4200) {
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
  const src = a.createBufferSource()
  src.buffer = buf
  const bp = a.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 0.9
  bp.frequency.setValueAtTime(from, at)
  bp.frequency.exponentialRampToValueAtTime(to, at + dur)
  const g = a.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + dur * 0.85)
  g.gain.linearRampToValueAtTime(0, at + dur)
  src.connect(bp).connect(g).connect(out)
  src.start(at)
}

/** A curve that rounds a wave off instead of cutting it: drive pushes it into warm saturation, and nothing ever passes 1. */
function softClip(a: BaseAudioContext, drive: number): WaveShaperNode {
  const n = 1024
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive)
  }
  const ws = a.createWaveShaper()
  ws.curve = curve
  ws.oversample = '4x'
  return ws
}

/**
 * The bus the hit goes through: squeezed hard so it is dense and loud, lifted, then rounded off so its
 * peak sits just under full scale and nothing clips. The low end goes through its own saturation
 * first (`body`), whose overtones are what a laptop's small speakers can play of a 40 Hz thump.
 */
function punch(a: BaseAudioContext, level = 0.97): { out: AudioNode; body: AudioNode } {
  const comp = a.createDynamicsCompressor()
  comp.threshold.value = -26
  comp.knee.value = 4
  comp.ratio.value = 12
  comp.attack.value = 0.001
  comp.release.value = 0.16
  const lift = a.createGain()
  lift.gain.value = 2.1
  const limit = softClip(a, 1.6)
  const trim = a.createGain()
  trim.gain.value = level
  comp.connect(lift).connect(limit).connect(trim).connect(a.destination)
  const body = softClip(a, 2.4)
  body.connect(comp)
  return { out: comp, body }
}

/**
 * The task on the desk changed: a weapon swap. A short rising whoosh, then the hit: a sub thump that
 * falls from 95 to 30 Hz under a warmer layer an octave up (both saturated, so the depth reaches
 * small speakers), a knock of body, a bright transient and the metal lock a beat later, all through
 * one compressed, rounded bus. Half a second, most of it the low tail. Built against any context, so
 * it can be rendered offline to listen to (`renderSwitch`).
 */
export function switchCue(a: BaseAudioContext, t: number, level = 0.97) {
  const { out, body } = punch(a, level)
  whoosh(a, t, 0.09, 0.32, out)
  const hit = t + 0.085
  drop(a, 95, 30, hit, 0.26, 0.5, 1.0, 'sine', body)
  drop(a, 190, 60, hit, 0.2, 0.36, 0.55, 'sine', body)
  drop(a, 170, 75, hit, 0.07, 0.16, 0.45, 'triangle', body)
  click(a, hit, 1.0, 3200, out)
  click(a, hit + 0.055, 0.8, 1800, out)
  tone(a, 2349, hit + 0.055, 0.14, 0.06, 'triangle', out)
}

/**
 * Voice falls asleep: all sound is drawn in, a deep boom as the dark closes (hud/Impact.tsx, CLOSES), what it leaves in the
 * ears, and at the end the dark goes back into the tomato with a small sound of its own.
 */
export function asleepCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a)
  whoosh(a, t, 0.43, 0.42, out, 2600, 170)
  const hit = t + 0.43
  drop(a, 82, 27, hit, 0.7, 1.6, 0.5, 'sine', body)
  drop(a, 164, 62, hit, 0.4, 0.8, 0.42, 'sine', body)
  drop(a, 260, 90, hit, 0.1, 0.3, 0.4, 'triangle', body)
  click(a, hit, 0.55, 800, out)
  tone(a, 3136, hit + 0.03, 0.9, 0.007)
  whoosh(a, t + 1.78, 0.6, 0.05, out, 260, 1500)
  click(a, t + 2.38, 0.16, 1500, out)
}

/** Voice wakes: cracks run through the silence, faster and faster, it bursts like glass (BREAKS), and there is light. */
export function awakeCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a)
  drop(a, 80, 230, t + 0.08, 0.32, 0.36, 0.03, 'sine', out)
  for (const [i, at] of [0.13, 0.2, 0.255, 0.3, 0.335, 0.36, 0.38].entries()) click(a, t + at, 0.16 + 0.05 * i, 2600 + 620 * ((i * 3) % 7), out)
  const hit = t + 0.4
  drop(a, 120, 48, hit, 0.12, 0.3, 0.7, 'sine', body)
  for (const [i, hz] of [5200, 3400, 6900, 4400, 7800].entries()) click(a, hit + i * 0.021, 0.78 - 0.12 * i, hz, out)
  for (const [i, hz] of [2794, 3520, 4186, 5274].entries()) tone(a, hz, hit + 0.012 * i, 0.55 - 0.07 * i, 0.045)
  for (const [i, hz] of [523, 784, 1047].entries()) tone(a, hz, hit + 0.05 + 0.05 * i, 1.1, 0.13 - 0.025 * i, 'triangle')
}

/** Noise with a body: through a low pass that opens or closes, swelling for `rise` and gone at `dur`. `flutter` breaks it up, as thunder rolls. */
function roar(a: BaseAudioContext, at: number, dur: number, gain: number, out: AudioNode, from: number, to: number, rise = 0.01, flutter = 0) {
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const d = buf.getChannelData(0)
  let level = 1
  for (let i = 0; i < len; i++) {
    if (flutter && i % Math.floor(a.sampleRate * 0.045) === 0) level = 1 - flutter * Math.random()
    d[i] = (Math.random() * 2 - 1) * level
  }
  const src = a.createBufferSource()
  src.buffer = buf
  const lp = a.createBiquadFilter()
  lp.type = 'lowpass'
  lp.Q.value = 0.7
  lp.frequency.setValueAtTime(from, at)
  lp.frequency.exponentialRampToValueAtTime(to, at + dur)
  const g = a.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(gain, at + rise)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(lp).connect(g).connect(out)
  src.start(at)
}

// The big impacts' own sounds (hud/anime.ts has the moments they are timed to), over whatever the moment itself plays:
// a switch keeps its thud, a task done its ding, a block its alarm.

/**
 * Lightning, out of the bolt on the screen (hud/strike.ts, stormOf): the leader's steps crackle on their way down, the
 * crack comes with the hit and again with each stroke after it, the current ticks from letter to letter, and the thunder
 * is the path itself. Every piece of it is one clap, heard as much later as it is farther away, so a bolt that ran straight
 * at you is a blow and one that wandered off over the sky rolls and rolls. No two are alike because no two bolts are.
 */
export function boltCue(a: BaseAudioContext, t: number, storm: Storm) {
  const { out, body } = punch(a, 0.61)
  const r = dice(storm.seed ^ 0x2545f491)
  const between = (x: number, y: number) => x + (y - x) * r()
  // The voice of this one: how sharp, how deep, how dry.
  const [sharp, deep] = [between(0.7, 1.5), between(0.72, 1.35)]
  for (const [i, at] of storm.steps.entries()) click(a, t + at, (0.05 + 0.2 * (i / storm.steps.length)) * between(0.6, 1.2), 3600 * sharp + 4200 * r(), out)
  for (const [i, s] of storm.strokes.slice(0, 5).entries()) {
    const hit = t + s.at
    const k = s.power * (i ? 0.62 : 1)
    roar(a, hit, between(0.09, 0.2) * (i ? 0.7 : 1), 0.85 * k, out, 7600 * sharp, 1500 * sharp, 0.002)
    // Not one crack but a handful, as uneven as cloth torn.
    const tears = i ? 3 : 5 + Math.floor(r() * 4)
    for (let [n, at] = [0, 0]; n < tears; n++, at += between(0.006, 0.034)) click(a, hit + at, k * (0.95 - (0.6 * n) / tears) * between(0.7, 1), between(1700, 7400) * sharp, out)
    drop(a, 128 * deep, 36 * deep, hit, between(0.16, 0.34), between(0.34, 0.7) * (i ? 0.6 : 1), 0.58 * k, 'sine', body)
  }
  // The current through the words, a tick for each letter, up or down in pitch as it goes.
  const letters = storm.zaps.slice(0, 26)
  const [low, high] = r() < 0.5 ? [2300, 5200] : [5400, 2600]
  for (const [i, at] of letters.entries()) click(a, t + at, 0.13 * between(0.6, 1.2), (low + ((high - low) * i) / Math.max(1, letters.length)) * between(0.9, 1.1), out)
  // What is left on it hums for a moment.
  const last = Math.max(storm.zaps[storm.zaps.length - 1] ?? 0, storm.strokes[storm.strokes.length - 1]?.at ?? 0.175)
  hum(a, t + 0.19, Math.min(0.75, last - 0.19 + between(0.12, 0.3)), 0.05, between(84, 150), r, out)
  thunder(a, t + 0.18, storm, deep, body)
}

/** A torn hum, as of a wire with too much in it: a low saw through a high band, cut up at random. */
function hum(a: BaseAudioContext, at: number, dur: number, gain: number, hz: number, r: () => number, out: AudioNode) {
  if (dur < 0.05) return
  const o = a.createOscillator()
  o.type = 'sawtooth'
  o.frequency.value = hz
  const bp = a.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 0.8
  bp.frequency.value = 1500 + 2200 * r()
  const g = a.createGain()
  g.gain.setValueAtTime(0, at)
  for (let s = 0; s < dur; s += 0.018 + 0.03 * r()) g.gain.setTargetAtTime(gain * (r() < 0.3 ? 0.1 : 0.4 + 0.9 * r()) * (1 - s / dur), at + s, 0.004)
  g.gain.setTargetAtTime(0, at + dur, 0.01)
  o.connect(bp).connect(g).connect(out)
  o.start(at)
  o.stop(at + dur + 0.08)
}

/** How long a roll may go on. */
const ROLLS = 1.75
/** The claps of the whole path one after another, near ones sharp and far ones dull: a wave worked out sample by sample, once. */
function thunder(a: BaseAudioContext, at: number, storm: Storm, deep: number, out: AudioNode) {
  if (!storm.roll.length) return
  const rate = a.sampleRate
  const buf = a.createBuffer(1, Math.floor(rate * ROLLS), rate)
  const d = buf.getChannelData(0)
  const r = dice(storm.seed ^ 0x1f123bb5)
  const between = (x: number, y: number) => x + (y - x) * r()
  const first = storm.strokes[0]?.at ?? 0
  for (const [k, s] of storm.strokes.slice(0, 4).entries()) {
    for (const p of storm.roll) {
      // Each clap is a push and a pull of air; the farther it came, the longer it has grown.
      const long = Math.floor(rate * (0.0045 + 0.011 * p.late + 0.006 * r()) / deep)
      const from = Math.floor(rate * (s.at - first + p.late + 0.012 * r()))
      const loud = p.loud * s.power * (k ? 0.5 : 1) * (r() < 0.5 ? -1 : 1)
      for (let i = 0; i < long && from + i < d.length; i++) d[from + i] += loud * (1 - (2 * i) / long)
    }
  }
  // The clouds and the ground give it back, a few times, or the last clap would be followed by nothing at all.
  for (const [ms, k] of [[between(47, 83), 0.5], [between(110, 190), 0.42], [between(230, 340), 0.34]] as const) {
    const late = Math.floor((rate * ms) / 1000)
    for (let i = late; i < d.length; i++) d[i] += d[i - late] * k
  }
  // The air smooths it, more and more as it comes from farther, and it dies away, some sooner than others.
  const dies = between(0.2, 0.36)
  let [low, lower, most] = [0, 0, 0]
  for (let i = 0; i < d.length; i++) {
    const s = i / d.length
    const pass = 1 - Math.exp((-2 * Math.PI * (120 + 950 * Math.pow(1 - s, 3)) * deep) / rate)
    low += (d[i] - low) * pass
    lower += (low - lower) * pass
    d[i] = lower * Math.exp(-i / rate / dies) * Math.min(1, (1 - s) * 5)
    most = Math.max(most, Math.abs(d[i]))
  }
  if (!(most > 0)) return
  const src = a.createBufferSource()
  src.buffer = buf
  const g = a.createGain()
  g.gain.value = (0.62 * (0.8 + 0.25 * storm.force)) / most
  src.connect(g).connect(out)
  src.start(at)
}

/** Fire: air dragged round with the blade, the burst, and a crackle left burning. */
export function fireCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a, 0.72)
  whoosh(a, t + 0.05, 0.28, 0.42, out, 260, 2300)
  const hit = t + 0.33
  drop(a, 130, 42, hit, 0.24, 0.55, 0.62, 'sine', body)
  roar(a, hit - 0.04, 0.95, 0.42, out, 2600, 260, 0.05, 0.5)
  for (let i = 0; i < 11; i++) click(a, hit + 0.08 + 0.07 * i + 0.04 * Math.random(), 0.2 * (1 - i / 13), 1500 + 3200 * Math.random(), out)
}

/** The great wave: water drawn up along the screen, standing, and coming down in foam. */
export function waterCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a, 0.62)
  roar(a, t + 0.04, 0.6, 0.34, out, 320, 1900, 0.42)
  const hit = t + 0.56
  roar(a, hit, 1.15, 0.5, out, 5200, 420, 0.03, 0.25)
  drop(a, 88, 36, hit, 0.35, 0.7, 0.5, 'sine', body)
  for (let i = 0; i < 7; i++) tone(a, 620 + 900 * Math.random(), hit + 0.2 + 0.09 * i, 0.07, 0.018 * (1 - i / 9), 'sine', out)
}

/** Shadow: something low wakes under the floor, all else is drawn into it, and a cold note hangs over the name. */
export function shadowCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a, 0.72)
  whoosh(a, t, 0.38, 0.26, out, 1900, 150)
  for (const [hz, gain] of [[49, 0.5], [51.5, 0.42], [98.4, 0.22]] as const) {
    const o = a.createOscillator()
    const g = a.createGain()
    o.frequency.value = hz
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + 0.36)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7)
    o.connect(g).connect(body)
    o.start(t)
    o.stop(t + 1.75)
  }
  drop(a, 74, 30, t + 0.36, 0.4, 0.9, 0.5, 'sine', body)
  for (const [i, hz] of [1319, 1976].entries()) tone(a, hz, t + 0.4 + 0.08 * i, 1.1, 0.016 - 0.005 * i)
}

/** Another space: the room is pulled away, a bell the size of a sky, stillness, and it breaks like glass. */
export function domainCue(a: BaseAudioContext, t: number) {
  const { out, body } = punch(a, 0.75)
  whoosh(a, t + 0.02, 0.28, 0.4, out, 180, 3000)
  const hit = t + 0.3
  drop(a, 96, 38, hit, 0.4, 0.8, 0.5, 'sine', body)
  for (const [i, hz] of [110, 164.6, 233, 311, 466, 698].entries()) tone(a, hz, hit, 1.15 - 0.1 * i, 0.17 / (1 + 0.7 * i), 'sine', out)
  const falls = t + 1.25
  for (const [i, back] of [0.27, 0.2, 0.14, 0.09, 0.05, 0.02].entries()) click(a, falls - back, 0.14 + 0.05 * i, 2700 + 640 * ((i * 3) % 6), out)
  for (const [i, hz] of [5200, 3500, 6900, 4400, 7800, 3000].entries()) click(a, falls + i * 0.024, 0.62 - 0.09 * i, hz, out)
  for (const [i, hz] of [2794, 3520, 4186].entries()) tone(a, hz, falls + 0.014 * i, 0.5 - 0.07 * i, 0.03)
}

/** What each big impact brings. The others are seen, and the moment's own sound is all there is to hear. */
const BRINGS: Partial<Record<ImpactStyle, (a: BaseAudioContext, t: number, storm: Storm) => void>> = { lightning: boltCue, fire: fireCue, water: waterCue, shadow: shadowCue, domain: domainCue }

/** One of these as samples, for listening to it outside the app. */
export async function renderCue(cue: (a: BaseAudioContext, t: number) => void, seconds: number, sampleRate = 44100): Promise<AudioBuffer> {
  const off = new OfflineAudioContext(1, Math.ceil(sampleRate * seconds), sampleRate)
  cue(off, 0.01)
  return off.startRendering()
}

export const sfx = {
  /** The task on the desk changed (Alt+Q, a pick, an AI prompt, a stream, your League match): the swap thud. */
  /** Softer under a style that brings its own sound (`impact`, below): the two at full would be louder than there is. */
  switch(preview = false, style: ImpactStyle = 'off') {
    const a = ac(preview)
    if (!a) return
    switchCue(a, a.currentTime, BRINGS[style] ? 0.5 : undefined)
  },
  /** Mechanical clack: two transients and a low knock. A pick being browsed, a skip, a stop. */
  swap() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.5, 2400)
    click(a, t + 0.055, 0.35, 1600)
    tone(a, 110, t + 0.05, 0.09, 0.12, 'triangle')
  },
  open() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.25, 3200)
    tone(a, 660, t, 0.06, 0.04)
  },
  close() {
    const a = ac()
    if (!a) return
    click(a, a.currentTime, 0.18, 1800)
  },
  tomato() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    tone(a, 587, t, 0.16, 0.08)
    tone(a, 880, t + 0.11, 0.28, 0.07)
  },
  block() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    tone(a, 392, t, 0.22, 0.06, 'triangle')
    tone(a, 523, t + 0.09, 0.3, 0.05, 'triangle')
  },
  /** Something rings: a small bell struck twice, plainly not a block's end nor a coin. */
  ring(preview = false) {
    const a = ac(preview)
    if (!a) return
    const t = a.currentTime
    for (const at of [0, 0.34]) {
      for (const [f, gain, len] of [[880, 0.1, 0.9], [1318.5, 0.055, 0.7], [2637, 0.018, 0.35]] as const) tone(a, f, t + at, len, gain * (at ? 0.8 : 1))
      tone(a, 1760, t + at, 0.08, 0.03, 'triangle')
    }
  },
  /** An eye break is over: two soft bells, heard by someone looking out of the window. `away`: it is time for one, the same two going down. Its page knows no settings, so whoever shows it says whether it sounds. */
  eyes(away = false) {
    const a = ac(true)
    if (!a) return
    const t = a.currentTime
    for (const [f, at] of [[away ? 988 : 659, 0], [away ? 659 : 988, 0.26]] as const) {
      tone(a, f, t + at, 1.1, 0.09)
      tone(a, f * 2, t + at, 0.6, 0.025)
    }
  },
  /** Somebody put voice to sleep, or woke it. The page that shows it knows no settings, so whoever sends it there says whether it sounds. */
  asleep(preview = false) {
    const a = ac(preview)
    if (a) asleepCue(a, a.currentTime + 0.005)
  },
  awake(preview = false) {
    const a = ac(preview)
    if (a) awakeCue(a, a.currentTime + 0.005)
  },
  /** What a big impact brings, `late` ms into it. The page that shows it knows no settings, so whoever sends it says whether it sounds. */
  impact(style: ImpactStyle, late = 0, storm: Storm = { seed: 1, force: 1, strokes: [{ at: 0.175, power: 1 }], steps: [], zaps: [], roll: [] }) {
    const cue = BRINGS[style]
    const a = cue ? ac(true) : null
    // On the picture's clock: what a window that heard late has missed is over, and the hit is where it is seen.
    if (cue && a && late < 300) cue(a, Math.max(0, a.currentTime + 0.005 - late / 1000), storm)
  },
  tick() {
    const a = ac()
    if (!a) return
    click(a, a.currentTime, 0.12, 4200)
  },
  /** The pointer coming onto a card: a soft flick, a little different each time, as a card under a finger. */
  hover() {
    const a = ac()
    if (!a) return
    click(a, a.currentTime, 0.06, 2400 + Math.random() * 1100)
  },
  /** An entry cleared: one clean high ding with a soft tail. */
  clear() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.2, 5200)
    tone(a, 1318, t, 0.12, 0.05)
    tone(a, 1976, t + 0.04, 0.34, 0.045)
  },
  /** One coin landing on the counter; each one a little higher than the last. */
  coin(i: number) {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    const f = 1568 * Math.pow(2, Math.min(i, 7) / 12)
    tone(a, f, t, 0.07, 0.05, 'triangle')
    tone(a, f * 1.5, t + 0.03, 0.14, 0.035)
  },
  /** Something set down: a soft two-step up, for an item put up for sale. */
  place() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.2, 2600)
    tone(a, 784, t, 0.07, 0.035, 'triangle')
    tone(a, 1046, t + 0.06, 0.12, 0.03, 'triangle')
  },
  /** Something taken away: one low soft drop. */
  drop() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.18, 1400)
    tone(a, 294, t, 0.12, 0.04, 'triangle')
    tone(a, 220, t + 0.05, 0.16, 0.03, 'triangle')
  },
  /** A tap counted like a chip: a short bright blip that climbs a step with each tap in a quick run. */
  chip(i: number) {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    const f = 880 * Math.pow(2, Math.min(i, 12) / 12)
    click(a, t, 0.14, 3600)
    tone(a, f, t, 0.05, 0.04, 'triangle')
    tone(a, f * 2, t + 0.012, 0.06, 0.012)
  },
  /** Not enough coins: a short low double knock, a no that does not scold. */
  nope() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    tone(a, 196, t, 0.07, 0.06, 'triangle')
    tone(a, 165, t + 0.09, 0.1, 0.05, 'triangle')
  },
  /** A coin into the couch's slot: a bright clink as it leaves the purse, then, `land` seconds later, the thunk of it dropping in and a little rise. */
  insert(land = 0.36) {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    click(a, t, 0.22, 5600)
    tone(a, 2349, t, 0.05, 0.035, 'triangle')
    tone(a, 3520, t + 0.012, 0.09, 0.014)
    const d = t + land
    click(a, d, 0.4, 900)
    tone(a, 131, d, 0.14, 0.13, 'triangle')
    tone(a, 784, d + 0.05, 0.08, 0.035, 'triangle')
    tone(a, 1175, d + 0.11, 0.2, 0.035, 'triangle')
  },
  /** A coin leaving the counter for the couch; each one a little lower than the last. */
  coinOut(i: number) {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    const f = 1568 * Math.pow(2, -Math.min(i, 7) / 12)
    tone(a, f * 1.5, t, 0.07, 0.04, 'triangle')
    tone(a, f, t + 0.04, 0.16, 0.035)
  },
  /** A couch block paid for: the cash-in's run turned downward and softer, spent rather than banked. */
  spend() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    const run = [1568, 1318, 1046, 784]
    run.forEach((f, i) => tone(a, f, t + i * 0.07, 0.14, 0.035, 'triangle'))
    tone(a, 523, t + 0.3, 0.45, 0.03)
  },
  /** The harvest banked: a quick bright run up and a ring, the pocket-full-of-coins sound. */
  cashIn() {
    const a = ac()
    if (!a) return
    const t = a.currentTime
    const run = [1046, 1318, 1568, 2093]
    run.forEach((f, i) => tone(a, f, t + i * 0.055, 0.12, 0.045, 'triangle'))
    tone(a, 2093, t + 0.24, 0.5, 0.05)
    tone(a, 3136, t + 0.26, 0.4, 0.02)
  },
}
