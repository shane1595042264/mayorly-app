// What the microphone hears, cut into utterances and turned into words (MAYOR-82, docs/voice.md). There is no wake
// word, so this runs all day: the voice detector on every window, the recognizer only on what was said, once
// it stops. It decides nothing: whoever is given an utterance asks shared/voice.ts whether it is a command.
//
// It is cut in two ways at once. By the detector, from one pause of the room to the next. And by loudness: a stream
// or a film that talks on is speech to the detector however quiet it is, and leaves no pause around a command, so
// what stands well over the talk around it is a piece by itself too. That one counts only if it may stand alone
// (`apart`), or a word one stresses would; in a room where nobody else talks there is never one. Of one saying that
// both have cut the detector's is the better where nobody's talk ran into it, since loudness leaves off a soft end.
//
// The engine is behind an interface: sherpa-onnx in the app (engine.ts), a stand-in in the tests.

/** Samples a second, one channel: what the models were made for. */
export const RATE = 16_000
/** The detector's window: 32 ms. */
export const WINDOW = 512
/** Speech for this long is speech, and quiet for this long is a pause: the detector's own two settings (engine.ts). */
export const SPEECH_MS = 100
export const PAUSE_MS = 160
/** What is taken before the detector's start and after its end: it misses the "s" of "switch". */
const LEAD_MS = 250
const TAIL_MS = 120
export const AROUND_WORDS_MS = LEAD_MS + TAIL_MS
/** Longer than any command: talk, a film. Not turned into words at all. */
export const LONG_MS = 9_000
/** But for what so far reads as a longer request, a question or a word to somebody: that may take this long. */
export const LONGEST_MS = 30_000
/** Quiet that ends one of those. */
const LONG_PAUSE_MS = 600

/** The talk around: what the detector heard in the last seconds. So many windows of it must be there to go by, a second and a half. */
const AROUND_MS = 6_000
const ENOUGH = 45
/** A voice this much louder than the loudest of it, in dB, is one over it, and goes on for as long as it is this much louder. */
const OVER_DB = 8
/** While only "wake up" counts so much is enough: nothing else can come of it. */
const OVER_ASLEEP_DB = 3
const STILL_DB = 1
/** The last windows before that are its own beginning: the "s" of "switch" is no louder than the talk. */
const ONSET = 5
/** Louder for less than this is a syllable. */
const SYLLABLE_MS = 180
/** How much of the talk around is given to compare with, in windows: two seconds. */
const COMPARED = 60
/** The two cuts began on the same words when the detector's begins no earlier than this before the louder one. */
const TOGETHER_MS = 500
/** How long a louder voice waits for the detector's piece to end, which has its soft last sounds too. A stream that talks on after it never lets it. */
const HEARD_OUT_MS = 1_200

export interface Words {
  text: string
  /** How sure the recognizer is of them, 0 to 1. */
  sure: number
  /** The same as it comes from the model: the pieces of words, and what they scored in all. */
  pieces: number
  score: number
}

export interface Engine {
  /** Takes the next window; whether somebody is speaking. */
  speaking(window: Float32Array): boolean
  words(samples: Float32Array, free?: boolean): Promise<Words>
}

/** Something said between two pauses. */
export interface Utterance extends Words {
  /** How long it took to say, the quiet before it since the last words, and how long ago it ended, in ms. */
  ms: number
  quiet: number
  lag: number
  /** It stood over other talk, by its loudness. */
  over: boolean
  samples: Float32Array
}

export interface ListenerDeps {
  engine: Engine
  /** How long it stays quiet after these words before they are all that was said: "switch" may go on "to the dishes". */
  wait(text: string): number
  /** Whether words are by themselves what is listened for. */
  meant(words: Words): boolean
  /** Whether what was said so far may go on for longer than a command does. */
  goesOn?(words: Words): boolean
  /** Whether these, louder than the talk around them for so many ms, may stand without it. That talk comes as sound. */
  apart(words: Words, around: Float32Array, ms: number): boolean
  /** Nothing but "wake up" is waited for, over whatever plays. */
  asleep?(): boolean
  heard(u: Utterance): void
  /** Somebody talked for too long for it to be anything for Mayorly: from so many samples ago to so many ago. */
  talked?(from: number, to: number): void
  /** The recognizer failed on something said. */
  failed?(err: unknown): void
}

const inMs = (samples: number) => (samples * 1000) / RATE
const inSamples = (ms: number) => Math.round((ms * RATE) / 1000)
const loudness = (w: Float32Array) => 10 * Math.log10(w.reduce((a, x) => a + x * x, 0) / w.length + 1e-9)

/** One way of cutting, and what is being said by it, or was said and waits for its pause to last. */
interface Cut {
  on: boolean
  said: {
    from: number
    to: number
    /** What it is so far, once worked out; and what it was at the pause before, when more has been said since. */
    words: Words | null
    before: Words | null
    turn: number
    /** Longer than any command, or shorter: thrown away. */
    no: boolean
    /** Of a louder voice: its words may stand alone. */
    apart: boolean
  } | null
}

export class Listener {
  /** Samples taken in so far: the clock here. And those of them that were listened to. */
  private now = 0
  private listened = 0
  /** The last few seconds, by the sample's number. */
  private readonly ring = new Float32Array(inSamples(LONGEST_MS + AROUND_MS + 3_000))
  private part = new Float32Array(WINDOW)
  private filled = 0
  /** By the detector, and by loudness. */
  private readonly all: Cut = { on: false, said: null }
  private readonly over: Cut = { on: false, said: null }
  /** The talk around, window by window, but for what was said over it: when each ended, by both clocks, and how loud it was; and the loudest of them. */
  private around: { at: number; by: number; level: number }[] = []
  private room = -Infinity
  /** The window before, and how many there were since the louder voice was last heard. */
  private level = -Infinity
  private under = 0
  private turn = 0
  /** When the last words ended. */
  private last = -Infinity

  constructor(private readonly deps: ListenerDeps) {}

  /** Somebody is speaking, or what they said is not worked out yet. */
  get busy(): boolean {
    return this.all.on || this.over.on || !!this.all.said || !!this.over.said
  }

  /** Sound as it comes, in pieces of any length. `deaf`: quiet given in its place, which says nothing of who talks in the room. */
  feed(samples: Float32Array, deaf = false): void {
    for (let i = 0; i < samples.length;) {
      const n = Math.min(WINDOW - this.filled, samples.length - i)
      this.part.set(samples.subarray(i, i + n), this.filled)
      this.filled += n
      i += n
      if (this.filled < WINDOW) return
      this.filled = 0
      this.window(this.part, deaf)
    }
  }

  private window(w: Float32Array, deaf: boolean): void {
    const at = this.now % this.ring.length
    const head = Math.min(WINDOW, this.ring.length - at)
    this.ring.set(w.subarray(0, head), at)
    this.ring.set(w.subarray(head), 0)
    this.now += WINDOW
    if (!deaf) this.listened += WINDOW
    const on = this.deps.engine.speaking(w)
    this.follow(this.all, on)
    this.follow(this.over, this.louder(on ? loudness(w) : -Infinity))
  }

  /** Whether somebody is speaking over the talk around them, by this window's loudness; it has none while nobody speaks. */
  private louder(db: number): boolean {
    // Of two windows the quieter one counts: a bang is one.
    const level = Math.min(db, this.level)
    this.level = db
    if (this.over.said) {
      this.under = level > this.room + STILL_DB ? 0 : this.under + 1
      return this.under < (this.over.on ? inSamples(PAUSE_MS) / WINDOW : 1)
    }
    while (this.around.length && this.around[0].by < this.listened - inSamples(AROUND_MS)) this.around.shift()
    const before = this.around.slice(0, -ONSET)
    this.room = before.reduce((a, x) => Math.max(a, x.level), -Infinity)
    if (before.length >= ENOUGH && level > this.room + (this.deps.asleep?.() ? OVER_ASLEEP_DB : OVER_DB)) {
      this.around = before
      this.under = 0
      return true
    }
    if (db > -Infinity) this.around.push({ at: this.now, by: this.listened, level })
    return false
  }

  private follow(c: Cut, on: boolean): void {
    if (on && !c.on) this.starts(c)
    else if (!on && c.on) this.pauses(c)
    c.on = on
    if (!on) this.settle(c)
  }

  private starts(c: Cut): void {
    // Going on after a short pause: what was worked out so far is not all of it.
    if (c.said) {
      c.said.before = c.said.words ?? c.said.before
      c.said.words = null
      c.said.apart = false
      c.said.turn = ++this.turn
      return
    }
    c.said = { from: this.now - inSamples(SPEECH_MS), to: this.now, words: null, before: null, turn: ++this.turn, no: false, apart: false }
  }

  private pauses(c: Cut): void {
    const said = c.said
    if (!said) return
    said.to = this.now - inSamples(PAUSE_MS)
    const ms = inMs(said.to - said.from)
    const most = said.before && this.deps.goesOn?.(said.before) ? LONGEST_MS : LONG_MS
    said.no = ms > most || (c === this.over && ms < SYLLABLE_MS)
    if (said.no) return
    const turn = said.turn
    this.deps.engine
      .words(this.cut(said.from - inSamples(LEAD_MS), said.to + inSamples(TAIL_MS)))
      .then((words) => {
        // Late, on a slow computer, it still says how it began.
        if (c.said === said && said.turn !== turn) said.before = words
        if (c.said?.turn !== turn) return
        said.apart = c === this.over && this.deps.apart(words, this.talk(), ms)
        said.words = words
      })
      .catch((err) => {
        if (c.said?.turn === turn) c.said = null
        this.deps.failed?.(err)
      })
  }

  /** Quiet: over, once it has lasted as long as what was said asks for. */
  private settle(c: Cut): void {
    const said = c.said
    if (!said || !this.better(c)) return
    const quiet = inMs(this.now - said.to)
    if (said.no) {
      if (quiet < LONG_PAUSE_MS) return
      if (c === this.all) {
        this.last = said.to
        this.deps.talked?.(this.now - said.from, this.now - said.to)
      }
      c.said = null
      return
    }
    if (!said.words || quiet < this.deps.wait(said.words.text)) return
    // A louder voice in it is heard out first.
    if (c === this.all && this.over.said?.apart) return
    c.said = null
    // A cough or a door is no words, and leaves the quiet around it as it was. A stressed word is still being said, by the other cut.
    if (!said.words.text.trim() || (c === this.over && !said.apart)) return
    // One of the two hears it, never both.
    this.all.said = this.over.said = null
    const u: Utterance = { ...said.words, ms: Math.round(inMs(said.to - said.from)), quiet: Math.round(inMs(said.from - this.last)), lag: quiet, over: c === this.over, samples: this.cut(said.from - inSamples(LEAD_MS), said.to + inSamples(TAIL_MS)) }
    this.last = said.to
    this.deps.heard(u)
  }

  /** Whether this is the cut to go by, or the other may yet turn out to have the same words, and all of them. */
  private better(c: Cut): boolean {
    const [all, over] = [this.all.said, this.over.said]
    if (!all || !over || all.no) return true
    if (this.all.on) return c === this.all || all.from <= over.from - inSamples(TOGETHER_MS) || this.now - over.to >= inSamples(HEARD_OUT_MS)
    if (all.words && !this.deps.meant(all.words)) return true
    // By itself a command, or not looked at yet.
    if (all.words) over.apart = false
    return c === this.all
  }

  /** The last of the talk around, one window after another. */
  private talk(): Float32Array {
    const last = this.around.slice(-COMPARED).filter((a) => a.at - WINDOW >= this.now - this.ring.length)
    const out = new Float32Array(last.length * WINDOW)
    last.forEach((a, i) => out.set(this.cut(a.at - WINDOW, a.at), i * WINDOW))
    return out
  }

  /** The sound between two moments, as far back as it is kept. */
  private cut(from: number, to: number): Float32Array {
    const start = Math.max(0, from, this.now - this.ring.length)
    const out = new Float32Array(Math.max(0, Math.min(to, this.now) - start))
    for (let i = 0; i < out.length;) {
      const at = (start + i) % this.ring.length
      const n = Math.min(out.length - i, this.ring.length - at)
      out.set(this.ring.subarray(at, at + n), i)
      i += n
    }
    return out
  }
}
