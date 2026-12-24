// Who has the floor while Mayorly says something out loud (MAYOR-88). Its own voice comes back in the microphone, so
// until somebody else is heard the listener gets quiet in place of the sound: what it says itself is never cut into
// words at all. When somebody speaks into it (own.ts) it stops at once, and the listener is given the sound from a
// little before that, so that nothing they said is lost. Pure but for what it is given to call.
import { WINDOW } from './listener'
import { Own } from './own'

/** The windows before it began, which tell how loud the room is: twenty seconds of them, so that what somebody has just said is a small part. */
const BEFORE = 625
/** How far back the sound is kept: a voice is known for one after two in ten of a second, and begins softly. */
const KEPT = 11
/** Of what it said so much is kept to know its voice by, in windows: three seconds. */
const VOICED = 94
/** That is asked for of things said until so long after it, in windows: two seconds. */
const LATE = 62

export interface FloorDeps {
  /** The next window for the listener; `nothing`: there is only quiet in it. */
  feed(w: Float32Array, nothing: boolean): void
  /** Whether there is a voice in these, by the detector: keys and a door are loud enough for somebody as well. */
  voiced(windows: Float32Array[]): boolean
  /** Somebody spoke into it, so many windows after it began. */
  over(windows: number): void
}

export class Floor {
  /** By their number, and how many there were. */
  private before: { n: number; w: Float32Array }[] = []
  private n = 0
  private talk: { of: number; own: Own; held: Float32Array[]; windows: number; near: boolean } | null = null
  /** Of what was spoken into last: it knows how loud the room is without anybody. */
  private spoken: Own | null = null
  /** What it said last, and for how long that is of interest yet. */
  private voiced: Float32Array[] = []
  private late = 0
  /** How much of its voice came back the last time. Null when it stopped that time, which may have been for itself: speakers turned up are more than it knew, and it would stop at every question from then on. */
  private returned: Float64Array | null = null
  private readonly nothing = new Float32Array(WINDOW)

  constructor(private readonly o: FloorDeps) {}

  /** It is speaking, or the room has not let go of it yet, and nobody else has been heard. */
  get mine(): boolean {
    return !!this.talk && !this.talk.near
  }

  /** The windows from so many ago to so many ago were said to Mayorly: whoever says that is no part of the room, and may well speak into the question it brings. */
  said(from: number, to: number): void {
    this.before = this.before.filter((x) => x.n <= this.n - from || x.n > this.n - to)
  }

  /** Another microphone, or other speakers: how its voice comes back is not known any more. */
  forget(): void {
    this.returned = null
  }

  /** Something is still louder than the room was before somebody spoke into it, whether or not the detector takes it for speech. */
  stirs(w: Float32Array): boolean {
    return !!this.spoken?.stirs(w)
  }

  /** What it said last, while things said may still be it; null otherwise. */
  voice(): Float32Array | null {
    if (!this.voiced.length || (!this.talk && this.late <= 0)) return null
    const out = new Float32Array(this.voiced.length * WINDOW)
    this.voiced.forEach((w, i) => out.set(w, i * WINDOW))
    return out
  }

  /** The next window heard, and what was played in it, while something is: which of the things it says, and whether Chromium has taken it out. */
  take(w: Float32Array, own: Float32Array | null, of = 0, clean = false): void {
    this.n++
    if (this.talk && (!own || this.talk.of !== of)) this.ends()
    if (!own) {
      if (this.late > 0) this.late--
      this.before.push({ n: this.n, w })
      if (this.before.length > BEFORE) this.before.shift()
      return this.o.feed(w, false)
    }
    if (!this.talk) {
      this.talk = { of, own: new Own(this.before.map((x) => x.w), this.returned), held: [], windows: 0, near: false }
      this.voiced = []
    }
    const t = this.talk
    this.late = LATE
    t.windows++
    if (own.some((x) => Math.abs(x) > 0.003)) {
      this.voiced.push(own)
      if (this.voiced.length > VOICED) this.voiced.shift()
    }
    const near = t.own.take(w, own, clean)
    if (t.near) return this.o.feed(w, false)
    t.held.push(w)
    if (near && this.o.voiced(t.held)) {
      t.near = true
      this.spoken = t.own
      this.o.over(t.windows)
      for (const x of t.held.splice(0)) this.o.feed(x, false)
    } else if (t.held.length > KEPT) {
      t.held.shift()
      this.o.feed(this.nothing, true)
    }
  }

  /** The room has let go of it. What is held back holds nothing of it any more, and may be how somebody begins. */
  private ends(): void {
    const { held, near, own } = this.talk!
    this.talk = null
    this.returned = near ? null : own.most
    if (!near) for (const x of held) this.o.feed(x, false)
  }
}
