// The microphone's sound as it comes (src/renderer/src/mic/mic.ts), 512 samples at a time while there is anything to
// hear. In a quiet room it is kept back and sent a second at once: all of it still gets there, and in order, but the
// voice process sleeps meanwhile and runs no detector on it, or it would be woken 31 times a second all day for nothing.
//
// Nothing makes the sound louder on its way (Chromium's gain control moves the microphone's own volume, for every
// app), so it also says how far this room's quiet is under what the detector knows, for the detector alone.
//
// While Mayorly says something out loud (talk.ts) what it plays comes in beside it, on the second input, and goes out with
// the same windows: the voice process has to know its voice from yours, window by window (src/main/voice/own.ts).
//
// A file of its own: a worklet's code cannot be part of a bundle. Held by src/main/voice/tap.test.ts.
const WINDOW = 512
/** So many windows are kept back in a quiet room: a second. */
const KEPT = 31
/** So many go out as they come after the last sound: two seconds, longer than any pause the listener waits for. */
const LIVE = 63
/** Louder than the room, as energy: 4 dB. */
const LOUDER = 2.5
/** The room is the quietest fifth of a second there was in the last ten. */
const SMOOTH = 6
const SECONDS = 10
/** Where the detector may find the room, as energy (-50 dB), and the most it is made louder: 40 dB. */
const ROOM = 10 ** -5
const MOST = 100

/** Out of the sound: what is lower than any voice, a desk, a street, the air. */
const F = (2 * Math.PI * 80) / sampleRate
const A0 = 1 + Math.sin(F) / Math.SQRT2
const [B0, A1, A2] = [(1 + Math.cos(F)) / 2 / A0, (-2 * Math.cos(F)) / A0, (1 - Math.sin(F) / Math.SQRT2) / A0]
/** Out of what is measured: all but where words are, 250 to 3000 Hz. */
const LOW = Math.exp((-2 * Math.PI * 250) / sampleRate)
const HIGH = 1 - Math.exp((-2 * Math.PI * 3000) / sampleRate)

class Tap extends AudioWorkletProcessor {
  /** `lift`: how much louder the detector was given this room by the one before, which knows it. */
  constructor(options) {
    super()
    const { lift } = (options && options.processorOptions) || {}
    this.kept = new Float32Array(WINDOW * KEPT)
    /** What was played meanwhile, and whether anything was joined to play it since the last piece went out. */
    this.own = new Float32Array(WINDOW * KEPT)
    this.talks = false
    /** Whole windows kept back, and samples in the one coming in. */
    this.held = 0
    this.n = 0
    this.live = LIVE
    this.x1 = this.x2 = this.y1 = this.y2 = 0
    this.low = this.high = this.before = this.energy = 0
    this.last = new Float64Array(SMOOTH).fill(Infinity)
    this.quietest = new Float64Array(SECONDS).fill(lift ? ROOM / (lift * lift) : Infinity)
    this.windows = 0
  }

  process(inputs) {
    const x = inputs[0] && inputs[0][0]
    if (!x) return true
    const own = inputs[1] && inputs[1][0]
    // From here on it is listened to live, whatever the room does.
    if (own) this.talks = true
    let at = this.held * WINDOW + this.n
    for (let i = 0; i < x.length; i++) {
      this.own[at] = own ? own[i] : 0
      const y = B0 * (x[i] - 2 * this.x1 + this.x2) - A1 * this.y1 - A2 * this.y2
      this.x2 = this.x1
      this.x1 = x[i]
      this.y2 = this.y1
      this.y1 = y
      this.low = LOW * (this.low + y - this.before)
      this.before = y
      this.high += HIGH * (this.low - this.high)
      this.energy += this.high * this.high
      this.kept[at++] = y
      if (++this.n < WINDOW) continue
      this.n = 0
      this.window(this.energy / WINDOW)
      this.energy = 0
      at = this.held * WINDOW
    }
    return true
  }

  /** One more window is whole, this loud. */
  window(energy) {
    this.held++
    const k = this.windows++
    this.last[k % SMOOTH] = energy
    const second = Math.floor((k * WINDOW) / sampleRate) % SECONDS
    if (second !== this.second) this.quietest[(this.second = second)] = Infinity
    this.quietest[second] = Math.min(this.quietest[second], this.last.reduce((a, e) => a + e, 0) / SMOOTH)
    const room = Math.min(...this.quietest)
    if (energy > room * LOUDER || this.talks) this.live = LIVE
    const quiet = this.live === 0
    if (!quiet) this.live--
    else if (this.held < KEPT) return
    const n = this.held * WINDOW
    this.port.postMessage({ sound: this.kept.slice(0, n), quiet, still: LIVE - 1 - this.live, lift: Math.min(MOST, Math.max(1, Math.sqrt(ROOM / room))), ...(this.talks ? { own: this.own.slice(0, n) } : {}) })
    this.held = 0
    this.talks = false
  }
}
registerProcessor('tap', Tap)
