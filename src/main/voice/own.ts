// Whose voice it is while Mayorly talks (MAYOR-88). It asks its questions out loud and the microphone stays open, so
// that you may answer before it is done: what it says itself must neither be taken for an answer nor for somebody who
// begins to speak. This is for where Chromium takes out all that the computer plays (mic.ts, `ownSound`): how much of it
// that leaves differs by speaker, room and moment, and in the first second it is little. And for its first moments
// anywhere, until it is known where its voice comes back. From then on echo.ts takes it out, and near.ts listens to the
// rest; into headphones, where nothing comes back, near.ts listens to the sound as it is.
//
// What is played is known here, window by window. So this learns, band by band, how loud the room gives it back, and
// calls somebody else what is louder than that can be, and louder than the room was before. Pure numbers.
import { RATE, WINDOW } from './listener'

/** The bands words are in, in Hz. */
const EDGES = [250, 400, 600, 850, 1150, 1550, 2050, 2800, 3800]
const BANDS = EDGES.length - 1
/** It comes back so many windows after it was played, at the most: half a second, a Bluetooth speaker's delay and all. */
const LATEST = 15
/** The shortest delay that fits this well, against the one that fits best. */
const FIRST = 0.6
/** A room rings on: this much less a window, in dB. */
const RINGS = 3
/** What comes back swings by this much around what was learned. */
const SWING = 7
/** Louder than the loud end of the room by this. */
const OVER_ROOM = 4.5
/** Nothing is played: quieter than this, in dB under full. */
const SILENT = -75
/**
 * How much it takes: so many bands of the eight at once, or it is a creak, in so many of the last windows; and how fast
 * what was learned is let go of while less comes back, in dB a window: at `first`, while nothing is known yet and all of
 * it is thought to come back, and after. Tried on 36 talks through made-up rooms: neither
 * way did it take itself for somebody. With most of its voice taken out by Chromium it hears a voice beside it in 140 ms
 * and one from across a kitchen in 225; without that it is slow to believe one, and only a loud one stops it.
 */
const TAKEN_OUT = { bands: 2, voice: 4, of: 6, first: 2, letsGo: 1.5 }
const LEFT_IN = { bands: 3, voice: 6, of: 9, first: 0.6, letsGo: 0.6 }

/**
 * How loud a room is, by its loud end: a film or a stream that was on already swings far around its mean, and is nobody
 * who speaks into this. By the mean one cut off 10 to 12 questions of 12, by this 2 to 4, and those went on a second
 * later. In windows, what was said just before it, the last two and a half seconds, is no part of the room.
 */
const LOUD_END = 0.9
const JUST_SAID = 78
const ENOUGH = 14

/**
 * More than came back the last time it spoke, in dB: a room and its speakers stay as they are, and so does the canceller,
 * nearly. But never less than this much: that time it may have spoken into headphones, or with the sound turned down.
 */
const AS_BEFORE = 3
const AT_LEAST = -25

/** The quietest a room is taken for: one of which nothing is known, or a microphone that lets nothing through until there is a sound, its own hiss then too. */
const ROOM = -72

const HANN = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
const db = (e: number) => 10 * Math.log10(e + 1e-12)

/** In place, `re` and `im` as long as a window. */
const REV = new Uint16Array(WINDOW)
const COS = Float64Array.from({ length: WINDOW / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / WINDOW))
const SIN = Float64Array.from({ length: WINDOW / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / WINDOW))
for (let i = 0, bits = Math.log2(WINDOW); i < WINDOW; i++) for (let b = 0; b < bits; b++) if (i & (1 << b)) REV[i] |= 1 << (bits - 1 - b)

const re = new Float64Array(WINDOW)
const im = new Float64Array(WINDOW)
/** How loud each band of a window is, in dB under full. */
export function bandsOf(w: Float32Array, edges = EDGES): Float64Array {
  for (let i = 0; i < WINDOW; i++) {
    re[REV[i]] = w[i] * HANN[i]
    im[i] = 0
  }
  for (let half = 1; half < WINDOW; half *= 2) {
    const step = WINDOW / 2 / half
    for (let at = 0; at < WINDOW; at += 2 * half) for (let k = 0; k < half; k++) {
      const [c, s, i, j] = [COS[k * step], SIN[k * step], at + k, at + k + half]
      const x = re[j] * c + im[j] * s
      const y = im[j] * c - re[j] * s
      re[j] = re[i] - x
      im[j] = im[i] - y
      re[i] += x
      im[i] += y
    }
  }
  const bin = (hz: number) => Math.round((hz * WINDOW) / RATE)
  return Float64Array.from({ length: edges.length - 1 }, (_, b) => {
    let e = 0
    for (let k = bin(edges[b]); k < bin(edges[b + 1]); k++) e += re[k] * re[k] + im[k] * im[k]
    return db((e * 16) / (3 * WINDOW * WINDOW))
  })
}

export class Own {
  /** The bands of what was played, the newest first. */
  private played: Float64Array[] = []
  /** How much of each band comes back, in dB, at the loudest it has lately been. */
  private readonly back = new Float64Array(BANDS).fill(0)
  /** Whether that is known of a band, or only thought. */
  private readonly known: boolean[] = []
  /** For each delay how well what was heard goes with what was played, to find the delay by. */
  private readonly fits = new Float64Array(LATEST + 1)
  private heard: number[] = []
  private late = 2
  private readonly last: boolean[] = []
  private by: typeof TAKEN_OUT = LEFT_IN
  private readonly room: Float64Array
  /** The most of each band that came back once Chromium took it out, while nobody else spoke. */
  readonly most = new Float64Array(BANDS).fill(-Infinity)

  /**
   * `before`: the windows before it began to talk, some seconds of them, which tell how loud the room is. `lately`: `most` of the time
   * before; without that all of it is thought to come back at first, and somebody who speaks just as it begins is taken
   * for its echo.
   */
  constructor(before: Float32Array[], private lately: Float64Array | null = null) {
    const all = before.slice(0, Math.max(ENOUGH, before.length - JUST_SAID)).map((w) => bandsOf(w))
    this.room = Float64Array.from({ length: BANDS }, (_, b) => Math.max(ROOM, all.map((x) => x[b]).sort((x, y) => x - y)[Math.floor(all.length * LOUD_END)] ?? ROOM))
  }

  /** The next window heard, and what was played in it; `clean`: Chromium has taken that out of it. Whether somebody else speaks, by the last few of them. */
  take(heard: Float32Array, played: Float32Array, clean: boolean): boolean {
    this.by = clean ? TAKEN_OUT : LEFT_IN
    const by = this.by
    if (clean && this.lately) {
      this.lately.forEach((x, b) => (this.back[b] = Math.min(this.back[b], x === -Infinity ? 0 : Math.max(AT_LEAST, x + AS_BEFORE))))
      this.lately = null
    }
    const h = bandsOf(heard)
    this.played.unshift(bandsOf(played))
    this.played.length = Math.min(this.played.length, 2 * LATEST + 8)
    this.delay(h)
    let louder = 0
    const more: [number, number][] = []
    for (let b = 0; b < BANDS; b++) {
      let own = -Infinity
      for (let k = 0; k < LATEST; k++) own = Math.max(own, (this.played[Math.max(0, this.late - 1) + k]?.[b] ?? -Infinity) - RINGS * Math.max(0, k - 2))
      if (h[b] > Math.max(own > SILENT ? own + this.back[b] + SWING : -Infinity, this.room[b] + OVER_ROOM)) louder++
      if (own > SILENT + 15) more.push([b, h[b] - own])
    }
    const else_ = louder >= by.bands
    for (const [b, is] of more) {
      if (clean && !else_) this.most[b] = Math.max(this.most[b], is)
      if (is > this.back[b]) {
        // Somebody else's voice says nothing of how its own comes back.
        if (!else_) this.back[b] = is
        this.known[b] = true
      } else this.back[b] = Math.max(is, this.back[b] - (this.known[b] ? by.letsGo : by.first))
    }
    this.last.push(else_)
    if (this.last.length > LEFT_IN.of) this.last.shift()
    return this.count() >= by.voice
  }
  private count = () => this.last.slice(-this.by.of).filter(Boolean).length
  /** Half as much as it takes: somebody may be about to. */
  get maybe(): boolean {
    return this.count() >= this.by.voice / 2
  }

  /** Whether this is louder than the room was before it began to talk, in as many bands as a voice is. */
  stirs(heard: Float32Array): boolean {
    return bandsOf(heard).filter((x, b) => x > this.room[b] + OVER_ROOM).length >= LEFT_IN.bands
  }

  /** How many windows late it comes back: where the two loudnesses go together best. */
  private delay(h: Float64Array) {
    const all = (b: Float64Array | undefined) => (b ? db(b.reduce((a, x) => a + 10 ** (x / 10), 0)) : -120)
    this.heard.unshift(all(h))
    this.heard.length = Math.min(this.heard.length, 2)
    if (this.heard.length < 2) return
    const rise = this.heard[0] - this.heard[1]
    for (let k = 0; k <= LATEST; k++) {
      const [a, b] = [all(this.played[k]), all(this.played[k + 1])]
      const was = Math.max(-20, Math.min(20, Math.max(a, -60) - Math.max(b, -60)))
      this.fits[k] = 0.99 * this.fits[k] + was * Math.max(-20, Math.min(20, rise))
    }
    // Syllables follow each other as evenly as steps, so that one too late may fit nearly as well as the right one, and
    // for a moment better. The first that fits is it: taken for too short it still covers what comes, for too long not.
    const best = Math.max(...this.fits)
    if (best > 400) this.late = this.fits.findIndex((x) => x > best * FIRST)
  }
}
