// Whether somebody speaks while Mayorly does (MAYOR-94), by what is left of the sound once its own voice has been taken out
// (echo.ts). Something of it always is: what the speakers bend, what rings on for longer than the filter knows. So this
// learns, pitch by pitch, how much of its voice is left at the most, and weighs what is more than that by a small table
// learned from made-up rooms (near-model.json, scripts/voice-near). What speaks for somebody is added up: a person goes
// on for as long as they speak, what was left of its own is over in a moment.
//
// When it may be somebody Mayorly speaks softer (floor.ts), and then this supposes that it was nobody: as much of its
// voice may be left as just was. Its own falls with that and is no more than supposed; a person's does not. Pure numbers.
import { transform } from './echo'
import { RATE, WINDOW } from './listener'
import MODEL from './near-model.json'
import { bandsOf } from './own'

/** The pitches words are in, in Hz. */
export const EDGES = [200, 320, 450, 600, 800, 1050, 1350, 1700, 2150, 2750, 3500, 4500, 6000]
const BANDS = EDGES.length - 1
/** A room rings on: this much less a window, in dB. */
const RINGS = 3
/** Louder than the loud end of the room by this. */
const OVER_ROOM = 3
const LOUD_END = 0.9
/** The quietest a room is taken for, and how it is told: what was said just before is no part of it (own.ts). */
const ROOM = -72
const JUST_SAID = 78
const ENOUGH = 14
/** The windows before it began to talk that tell how loud the room is. */
export const roomOf = (before: Float32Array[]): Float32Array[] => before.slice(0, Math.max(ENOUGH, before.length - JUST_SAID))
/** What is left at first of what it says in the same pitch, and of all of it, in dB: a bent speaker makes sounds of its own. */
const AT_FIRST = { same: -4, all: -16 }
/** What was learned is right nine times in ten: it goes up for more at once, and down slowly. In dB a window, for the first second and after. */
const RIGHT = 0.9
const LEARNS = { first: 5, after: 1.2 }
const FIRST = 30
/** What a window may speak for somebody and against, at the most. */
const FOR = 5
const AGAINST = 4
/** From here on somebody may be speaking; it takes this much to be sure without its speaking softer first; and this much once it does. */
const MAYBE = 2.2
const SURE = 20
const SURE_THEN = 7
/** Its voice is held down in what the words are read from, as far as it can be told from the rest: never more than so much, as amplitude, or a voice beside it goes with it. */
const LEAST = 0.12
/** Of what may be left nine times in ten, so much is there in the middle. */
const USUAL = 0.5

const HALF = WINDOW / 2
const SINE = Float64Array.from({ length: WINDOW }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / WINDOW))
/** Which of the pitches a part of a window's spectrum belongs to. */
const PITCH = Uint8Array.from({ length: HALF + 1 }, (_, k) => Math.max(0, EDGES.findIndex((hz) => (k * RATE) / WINDOW < hz) - 1))
for (let k = Math.ceil((EDGES[BANDS] * WINDOW) / RATE); k <= HALF; k++) PITCH[k] = BANDS - 1
const fft = transform(WINDOW)
const power = (x: number) => 10 ** (x / 10)
const db = (e: number) => 10 * Math.log10(e + 1e-12)
const within = (x: number, least: number, most: number) => Math.max(least, Math.min(most, x))

/** How much of its voice is left, against the same pitch and against all of it, in dB. */
export interface Shares { same: Float64Array; all: Float64Array }
/** What was learned of what speaks for somebody: two layers, the first by rows. */
export interface Table { W: number[]; B: number[]; V: number[]; c: number }
/** The same for the next time, and for how many windows it was learned. */
export interface Left extends Shares { windows: number }

export class Near {
  /** Its own voice as it comes back, ringing on, and all of it together. */
  private readonly own = new Float64Array(BANDS).fill(-120)
  private loud = -120
  private rest: Float64Array = new Float64Array(BANDS)
  private readonly room: Float64Array
  /** How loud the room was before, for the log. */
  readonly beside: number
  private readonly left: Left
  /** How much speaks for somebody by now, and how much did at the most. */
  private sum = 0
  most = 0
  /** For so many windows. */
  since = 0
  /** How much was left of its voice in each window it was loud in, against that, in dB. */
  private readonly parts: number[] = []
  /** The most that was left meanwhile, against its voice. */
  private readonly was: Shares = { same: new Float64Array(BANDS).fill(-Infinity), all: new Float64Array(BANDS).fill(-Infinity) }
  /** What may be left if it was nobody, and what speaks for somebody all the same. */
  private supposed: { left: Shares; sum: number } | null = null
  protected readonly table: Table = MODEL
  /** The sound held down, half a window behind. */
  private readonly before = new Float64Array(HALF)
  private readonly on = new Float64Array(HALF)

  /** `before`: the windows before it began to talk, some seconds of them, which tell how loud the room is. `left`: what was learned the last time. */
  constructor(before: Float32Array[], left: Left | null = null) {
    const all = roomOf(before).map((w) => bandsOf(w, EDGES))
    const is = Array.from({ length: BANDS }, (_, b) => all.map((x) => x[b]).sort((x, y) => x - y)[Math.floor(all.length * LOUD_END)] ?? ROOM)
    this.room = Float64Array.from(is, (x) => Math.max(ROOM, x))
    this.beside = db(is.reduce((a, x) => a + power(x), 0))
    this.left = left ? { same: left.same.slice(), all: left.all.slice(), windows: left.windows } : { same: new Float64Array(BANDS).fill(AT_FIRST.same), all: new Float64Array(BANDS).fill(AT_FIRST.all), windows: 0 }
  }

  /** Whether it has heard enough of its own voice to say. */
  get knows(): boolean {
    return this.left.windows >= FIRST
  }
  get maybe(): boolean {
    return this.sum > MAYBE
  }
  get sure(): boolean {
    return this.sum > SURE || (this.supposed !== null && this.supposed.sum > SURE_THEN)
  }
  /** Nothing speaks for it any more. */
  get over(): boolean {
    return !this.sum && !this.supposed?.sum
  }
  /** How much is left of its voice in the moments nobody else can be heard in, against it, in dB: in one window of five. For the log; null while there is too little of it to say. */
  get least(): number | null {
    return this.parts.length < ENOUGH ? null : this.parts.sort((x, y) => x - y)[Math.floor(this.parts.length / 5)]
  }
  learned(): Left {
    return this.left
  }
  /** It is another room than the one what is left of its voice was learned in: that says nothing here. */
  anew(): void {
    this.left.same.fill(AT_FIRST.same)
    this.left.all.fill(AT_FIRST.all)
    this.left.windows = 0
    this.nobody(false)
  }

  /** The next window without its own voice, and that voice as it was taken out. */
  take(rest: Float32Array, own: Float32Array): void {
    this.rest = bandsOf(rest, EDGES)
    const o = bandsOf(own, EDGES)
    let e = 0
    let now = 0
    for (let b = 0; b < BANDS; b++) {
      this.own[b] = Math.max(this.own[b] - RINGS, o[b])
      e += power(this.own[b])
      now += power(o[b])
    }
    this.loud = db(e)
    if (db(now) > -60 && db(now) > this.loud - 1) this.parts.push(db(this.rest.reduce((a, x) => a + power(x), 0) / now))
    if (this.loud > -60) this.left.windows++
    if (!this.sum) {
      this.since = 0
      this.was.same.fill(-Infinity)
      this.was.all.fill(-Infinity)
    }
    this.sum = Math.max(0, this.sum + this.weigh(this.left))
    this.most = Math.max(this.most, this.sum)
    if (this.sum) {
      this.since++
      for (let b = 0; b < BANDS; b++) if (this.may(this.left, b) > this.room[b]) {
        const by = this.by(this.left, b)
        this.was[by][b] = Math.max(this.was[by][b], this.rest[b] - (by === 'same' ? this.own[b] : this.loud))
      }
    }
    // Somebody else's voice says nothing of what is left of its own.
    if (this.sum < MAYBE * 0.4) this.learn()
  }

  /** As much of its voice as may be left in a pitch, in dB, and which of the two shares says so. */
  private may = (s: Shares, b: number) => Math.max(this.own[b] + s.same[b], this.loud + s.all[b])
  private by = (s: Shares, b: number): 'same' | 'all' => (this.own[b] + s.same[b] >= this.loud + s.all[b] ? 'same' : 'all')
  /** What is there against what may be left, in dB. */
  private over_ = (s: Shares, b: number) => this.rest[b] - db(power(this.own[b] + s.same[b]) + power(this.loud + s.all[b]) + power(this.room[b] + OVER_ROOM))

  /** What the table goes by: how far each pitch stands over what may be left of its voice, and what its voice is just now. */
  protected look(s: Shares): Float64Array {
    const x = new Float64Array(2 * BANDS)
    for (let b = 0; b < BANDS; b++) {
      x[b] = within(this.over_(s, b) / 10, -1, 2)
      x[BANDS + b] = Math.max(-2, (this.own[b] - this.loud) / 20)
    }
    return x
  }
  /** How much this window speaks for somebody, or against it. */
  protected weigh(s: Shares): number {
    const x = this.look(s)
    let z = this.table.c
    this.table.V.forEach((v, j) => {
      let a = this.table.B[j]
      for (let i = 0; i < x.length; i++) a += this.table.W[j * x.length + i] * x[i]
      if (a > 0) z += v * a
    })
    return within(z, -AGAINST, FOR)
  }

  private learn() {
    const step = this.knows ? LEARNS.after : LEARNS.first
    for (let b = 0; b < BANDS; b++) {
      if (this.may(this.left, b) <= this.room[b] + OVER_ROOM) continue
      const over = this.over_(this.left, b)
      const by = this.by(this.left, b)
      this.left[by][b] = within(this.left[by][b] + (over > 0 ? RIGHT * step * Math.min(1, over / 3) : (RIGHT - 1) * step), -40, by === 'same' ? 3 : -6)
    }
  }

  /** It speaks softer by now, and that is what is heard: supposing that nobody has spoken yet, what is there still? */
  suppose(): void {
    if (!this.supposed) {
      const up = (by: 'same' | 'all') => this.left[by].map((x, b) => Math.max(x, Math.min(this.was[by][b], by === 'same' ? 6 : -3)))
      this.supposed = { left: { same: up('same'), all: up('all') }, sum: 0 }
    }
    const s = this.supposed
    s.sum = Math.max(0, s.sum + this.weigh(s.left))
  }

  /** It was nobody. `own`: it was its own voice, of which as much may be left again. */
  nobody(own: boolean): void {
    if (own && this.supposed) for (const by of ['same', 'all'] as const) this.left[by].set(this.supposed.left[by].map((x, b) => Math.min(x, this.left[by][b] + 6)))
    this.supposed = null
    this.sum = 0
  }

  /** The window just taken with what may be left of its own voice held down in it, for the words to be read from: half a window later than it came. `there`: that voice is in there at all. */
  held(rest: Float32Array, there = true): Float32Array {
    const gain = Float64Array.from({ length: BANDS }, (_, b) => (there ? Math.max(LEAST, Math.sqrt(Math.max(0, 1 - USUAL * power(this.may(this.left, b) - this.rest[b])))) : 1))
    const out = new Float32Array(WINDOW)
    for (const at of [0, HALF]) {
      const re = new Float64Array(WINDOW)
      const im = new Float64Array(WINDOW)
      for (let i = 0; i < HALF; i++) {
        re[i] = this.before[i] * SINE[i]
        re[HALF + i] = rest[at + i] * SINE[HALF + i]
        this.before[i] = rest[at + i]
      }
      fft(re, im)
      for (let k = 0; k <= HALF; k++) {
        const g = gain[PITCH[k]]
        re[k] *= g
        im[k] *= g
        if (k > 0 && k < HALF) {
          re[WINDOW - k] *= g
          im[WINDOW - k] *= g
        }
      }
      fft(re, im, true)
      for (let i = 0; i < HALF; i++) {
        out[at + i] = this.on[i] + re[i] * SINE[i]
        this.on[i] = re[HALF + i] * SINE[HALF + i]
      }
    }
    return out
  }
}
