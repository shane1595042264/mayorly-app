// How loud each model is given the sound. What the microphone gives is as loud as whoever spoke was near: 40 dB less from
// across a kitchen. Nothing makes it louder on its way here (mic.ts), so it is done here, for each as it needs it.
//
// The detector is at its best with a voice whose loudest is about 20 dB under full. Of voices 30 dB quieter it finds half,
// and one 10 dB quieter holds it on for half a second after its last word, which is half a second more to wait for an
// answer (docs/voice.md). It is given the sound as it comes, so what is loudest is followed: down at once, up slowly.
//
// The recognizer and the voice print are given something said as a whole, so it is brought to one loudness as a whole.
import { WINDOW } from './listener'

/** Where a voice's loudest window is brought to for the detector: -25 dB. Louder, it misses more short words; quieter, it lets go later. */
const VOICE = 10 ** (-25 / 20)
/** Somebody quieter may speak next: what was loudest counts for less with every window, 15 dB a second. */
const FALLS = 10 ** (-0.48 / 20)
/** The loudest window of what the other two are given: -20 dB. */
const SAID = 10 ** (-20 / 20)

const loudness = (w: Float32Array) => {
  let e = 0
  for (let i = 0; i < w.length; i++) e += w[i] * w[i]
  return Math.sqrt(e / Math.max(1, w.length))
}
const fill = (out: Float32Array, w: Float32Array, by: number) => {
  for (let i = 0; i < w.length; i++) out[i] = Math.max(-1, Math.min(1, w[i] * by))
  return out
}

/** For the detector, window by window. */
export class Lift {
  private loudest = 0
  private readonly out = new Float32Array(WINDOW)

  /** The next window, made louder by `most` at the most: as much as brings the room itself to where it is no voice yet (mic-tap.js). */
  take(w: Float32Array, most: number): Float32Array {
    this.loudest = Math.max(loudness(w), this.loudest * FALLS)
    return fill(this.out, w, Math.min(most, VOICE / Math.max(this.loudest, 1e-6)))
  }
}

/** Some windows at once, as loud as the detector wants a voice. */
export function raised(windows: Float32Array[], most: number): Float32Array[] {
  const by = Math.min(most, VOICE / Math.max(1e-6, ...windows.map(loudness)))
  return windows.map((w) => fill(new Float32Array(w.length), w, by))
}

/** How loud something said was at its loudest. */
export function loudest(samples: Float32Array): number {
  let top = 0
  for (let i = 0; i < samples.length; i += WINDOW) top = Math.max(top, loudness(samples.subarray(i, i + WINDOW)))
  return top
}

/** Something said, as loud as anything else that is. */
export function evened(samples: Float32Array): Float32Array {
  const top = loudest(samples)
  return top > 0 ? fill(new Float32Array(samples.length), samples, SAID / Math.max(top, 1e-6)) : samples
}
