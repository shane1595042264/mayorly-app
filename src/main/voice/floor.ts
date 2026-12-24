// Who has the floor while Mayorly says something out loud (MAYOR-88). Its own voice comes back in the microphone, so
// it is taken out of the sound here (echo.ts), and until somebody else is heard the listener gets quiet in place of the
// rest: what it says itself is never cut into words at all.
//
// Somebody who speaks into it is heard in two steps, as between people (MAYOR-94). What may be somebody (near.ts) makes
// it speak softer at once. Its own voice falls with that and a person's does not, so a moment later it is known which
// it was: it stops, and the listener is given the sound from where they began, or it goes on as before. Pure but for
// what it is given to call.
import { Echo, type Room } from './echo'
import { RATE, WINDOW } from './listener'
import { Near, type Left } from './near'
import { Own } from './own'

/** The windows before it began, which tell how loud the room is: twenty seconds of them, so that what somebody has just said is a small part. */
const BEFORE = 625
/** How far back the sound is kept, in windows: a voice is known for one after two in ten of a second, and begins softly. */
const KEPT = 11
/** And before the first sign of somebody: the first sound of "first" is hardly louder than the room. */
const BEFORE_IT = 6
/** Somebody it was not sure of may be the beginning of somebody it soon is: kept from there for a second and a half. */
const AGAIN = 47
/** The speakers are softer a moment after they were told, and the room lets go of what they said before: so many windows. */
const SETTLES = 5
/** And after so many more, half a second in all, it is known whether somebody speaks. */
const DOUBTS = 12
/** Its voice has just been found in the sound: so many windows until the filter fits. */
const FITS = 5
/** Of what it said so much is kept to know its voice by, in windows: three seconds. */
const VOICED = 94
/** That is asked for of things said until so long after it, in windows: two seconds. */
const LATE = 62

export interface FloorDeps {
  /** The next window for the listener; `nothing`: there is only quiet in it. */
  feed(w: Float32Array, nothing: boolean): void
  /** Whether there is a voice in these, by the detector: keys and a door are loud enough for somebody as well. */
  voiced(windows: Float32Array[]): boolean
  /** Somebody may be speaking into it: it is to say it softer meanwhile. Or it was nobody. */
  softer(on: boolean): void
  /** Somebody spoke into it, so many windows after it began. */
  over(windows: number): void
  /** Somebody may have said something short into it, which was over before that could be told: these windows. */
  perhaps(windows: Float32Array[]): void
}

/** How its voice came back while it said something, in dB, for the log: how loud it was heard at the most, in a room how loud, how much of it was left at best once it was taken out (near.ts, `least`), and how late it came, in ms (null: it was not found, or Chromium had taken it out already). */
export interface Returned {
  windows: number
  back: number
  room: number
  least: number | null
  late: number | null
  clean: boolean
  /** How often it came back at another place or another loudness from one moment to the next: the computer was busy, or somebody turned the speakers. */
  slips: number
  /** How often it thought that somebody might be speaking, how much spoke for somebody at the most, and whether somebody did. */
  doubts: number
  most: number
  near: boolean
}

/** What is known of a room and its speakers, for the next time. */
export interface Learned { room: Room; left: Left }

interface Talk {
  of: number
  clean: boolean
  own: Own
  echo: Echo
  by: Near
  held: Float32Array[]
  windows: number
  /** And of those since its voice was found in the sound. */
  found: number
  near: boolean
  /** It has been softer for so many windows. */
  soft: number | null
  /** The window from which on there was a voice it was not sure of. */
  from: number | null
  told: Returned
}
const loud = (w: Float32Array) => 10 * Math.log10(w.reduce((a, x) => a + x * x, 0) / w.length + 1e-12)

export class Floor {
  /** By their number, and how many there were. */
  private before: { n: number; w: Float32Array }[] = []
  private n = 0
  private talk: Talk | null = null
  /** Of what was spoken into last: it knows how loud the room is without anybody. */
  private spoken: Own | null = null
  /** What it said last, and for how long that is of interest yet. */
  private voiced: Float32Array[] = []
  private late = 0
  /** How much of its voice came back the last time. Null when it stopped that time, which may have been for itself: speakers turned up are more than it knew, and it would stop at every question from then on. */
  private returned: Float64Array | null = null
  /** What it knows of the room and its speakers, and of what is left of its voice there. */
  private room: Room | null = null
  private left: Left | null = null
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
    this.room = null
    this.left = null
  }

  /** What it knows of them by now, and what was known the last time Mayorly ran. */
  learned(): Learned | null {
    return this.room && this.left && { room: this.room, left: this.left }
  }
  knew({ room, left }: Learned): void {
    if (this.room) return
    this.room = room
    this.left = left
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

  /**
   * The next window heard, and what was played in it, while something is: which of the things it says, and whether
   * Chromium has taken it out. Gives how its voice came back, once it is over.
   */
  take(w: Float32Array, own: Float32Array | null, of = 0, clean = false): Returned | null {
    this.n++
    const over = this.talk && (!own || this.talk.of !== of) ? this.ends() : null
    if (!own) {
      if (this.late > 0) this.late--
      this.before.push({ n: this.n, w })
      if (this.before.length > BEFORE) this.before.shift()
      this.o.feed(w, false)
      return over
    }
    this.talk ??= this.begins(of, clean)
    const t = this.talk
    this.late = LATE
    t.windows++
    if (own.some((x) => Math.abs(x) > 0.003)) {
      this.voiced.push(own)
      if (this.voiced.length > VOICED) this.voiced.shift()
    }
    let { left, own: back } = t.clean ? { left: w, own } : t.echo.take(w, own)
    // Where it comes back is not known yet, or it does not: into headphones, or Chromium has taken it out.
    const found = !t.clean && t.echo.late !== null
    if (t.echo.slips > t.told.slips) {
      // What spoke for somebody was its own voice, from another place.
      t.told.slips = t.echo.slips
      t.by.nobody(false)
      if (t.soft !== null) this.o.softer(false)
      t.soft = null
    }
    if (found) {
      t.found++
      t.by.take(left, back)
      left = t.by.held(left)
    }
    if (t.near) {
      this.o.feed(left, false)
      return over
    }
    if (!found || !t.by.since) t.told.back = Math.max(t.told.back, loud(w))
    const knows = t.by.knows && t.found > FITS
    const sure = found ? knows && t.by.sure : t.own.take(w, own, t.clean)
    const maybe = found ? knows && t.by.maybe : t.own.maybe
    t.held.push(left)
    if (maybe && t.soft === null) {
      t.soft = 0
      t.told.doubts++
      this.o.softer(true)
    }
    if (t.soft !== null && ++t.soft > SETTLES && found) t.by.suppose()
    if (sure && this.o.voiced(t.held)) {
      t.near = t.told.near = true
      t.soft = null
      this.spoken = t.own
      this.o.over(t.windows)
      for (const x of t.held.splice(0)) this.o.feed(x, false)
      return over
    }
    if (t.soft !== null && (t.soft >= SETTLES + DOUBTS || (t.soft > SETTLES + 2 && (found ? t.by.over : !maybe)))) {
      t.soft = null
      // Keys and doors say nothing of its own voice.
      const voice = this.o.voiced(t.held)
      if (found) t.by.nobody(voice)
      if (voice) {
        this.o.perhaps([...t.held])
        t.from ??= t.windows - t.held.length
      }
      this.o.softer(false)
    }
    if (t.from !== null && t.windows - t.from > AGAIN) t.from = null
    for (const keep = Math.max(KEPT, found ? t.by.since + BEFORE_IT : 0, t.from === null ? 0 : t.windows - t.from); t.held.length > keep; ) {
      t.held.shift()
      this.o.feed(this.nothing, true)
    }
    return over
  }

  private begins(of: number, clean: boolean): Talk {
    const before = this.before.map((x) => x.w)
    this.voiced = []
    return {
      of,
      clean,
      own: new Own(before, this.returned),
      echo: new Echo(this.room),
      by: new Near(before, this.left),
      held: [],
      windows: 0,
      found: 0,
      near: false,
      soft: null,
      from: null,
      told: { windows: 0, back: -120, room: -120, least: null, late: null, clean, slips: 0, doubts: 0, most: 0, near: false },
    }
  }

  /** The room has let go of it. What is held back holds nothing of it any more, and may be how somebody begins. */
  private ends(): Returned {
    const t = this.talk!
    this.talk = null
    this.returned = t.near ? null : t.own.most
    if (!t.clean && t.echo.late !== null) {
      this.room = t.echo.room()
      this.left = t.by.learned()
    }
    if (t.soft !== null) this.o.softer(false)
    if (!t.near) for (const x of t.held) this.o.feed(x, false)
    return { ...t.told, windows: t.windows, room: t.by.beside, least: t.by.least, most: Math.round(t.by.most), late: t.echo.late === null ? null : (t.echo.late * 1000) / RATE }
  }
}
