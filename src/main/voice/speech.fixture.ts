import { RATE, WINDOW } from './listener'

// Something like speech for the tests of who is speaking: syllables of a voice with a pitch of its own, each loud in
// other bands, with pauses. Made of numbers, the same every time; how the real thing fares is measured elsewhere
// (docs/voice.md, Out loud).

const random = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647

/** So many seconds of it, its loudest at `db` under full. */
export function speech(seed: number, seconds: number, db: number): Float32Array {
  const next = random(seed * 7919 + 1)
  const out = new Float32Array(Math.round(seconds * RATE))
  const pitch = 95 + 25 * (seed % 6)
  for (let at = 0; at < out.length;) {
    const n = Math.round((0.12 + 0.12 * next()) * RATE)
    const pause = next() < 0.2 ? Math.round(0.12 * RATE) : Math.round(0.02 * RATE)
    // Two places where this vowel is loud.
    const [a, b] = [300 + 500 * next(), 1100 + 1700 * next()]
    const loud = 0.5 + 0.5 * next()
    for (let i = 0; i < n && at + i < out.length; i++) {
      let v = 0
      for (let h = 1; h * pitch < 3800; h++) {
        const hz = h * pitch
        v += (Math.exp(-(((hz - a) / 160) ** 2)) + 0.6 * Math.exp(-(((hz - b) / 260) ** 2)) + 0.02) * Math.sin((2 * Math.PI * hz * i) / RATE + h)
      }
      out[at + i] = v * loud * Math.sin((Math.PI * i) / n)
    }
    at += n + pause
  }
  return level(out, db)
}

/** The same with a pitch that glides, as a voice's does, and a hiss where two syllables meet: a voice of one pitch goes together with itself at every one of its periods. */
export function spoken(seed: number, seconds: number, db: number): Float32Array {
  const next = random(seed * 6151 + 3)
  const out = new Float32Array(Math.round(seconds * RATE))
  const low = 100 + 20 * (seed % 6)
  let phase = 0
  let pitch = low
  for (let at = 0; at < out.length;) {
    const n = Math.round((0.12 + 0.14 * next()) * RATE)
    const hiss = Math.round(0.05 * RATE)
    const [a, b, to] = [300 + 500 * next(), 1100 + 1700 * next(), low * (0.8 + 0.7 * next())]
    const from = pitch
    for (let i = 0; i < n && at + i < out.length; i++) {
      pitch = from + ((to - from) * i) / n
      phase += (2 * Math.PI * pitch) / RATE
      let v = 0
      for (let h = 1; h * pitch < 3800; h++) v += (Math.exp(-(((h * pitch - a) / 160) ** 2)) + 0.6 * Math.exp(-(((h * pitch - b) / 260) ** 2)) + 0.02) * Math.sin(phase * h + h * h)
      out[at + i] = v * Math.sin((Math.PI * i) / n)
    }
    for (let i = 0; i < hiss && at + n + i < out.length; i++) out[at + n + i] = (next() - 0.5) * 0.8 * Math.sin((Math.PI * i) / hiss)
    at += n + hiss + (next() < 0.2 ? Math.round(0.12 * RATE) : 0)
  }
  return level(out, db)
}

/** Its loudest window made this loud. */
export function level(x: Float32Array, db: number): Float32Array {
  let top = 0
  for (let i = 0; i + WINDOW <= x.length; i += WINDOW) top = Math.max(top, Math.sqrt(x.subarray(i, i + WINDOW).reduce((a, v) => a + v * v, 0) / WINDOW))
  const g = 10 ** (db / 20) / (top + 1e-9)
  return x.map((v) => v * g)
}

/** A room's own noise. */
export function noise(seed: number, seconds: number, db: number): Float32Array {
  const next = random(seed)
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => (next() - 0.5) * Math.sqrt(12) * 10 ** (db / 20))
}

/** The same later, and quieter, with a tail: what a room gives back of it. */
export function returned(x: Float32Array, ms: number, db: (second: number) => number, tail = 0.25): Float32Array {
  const next = random(99)
  const out = new Float32Array(x.length)
  const late = Math.round((ms * RATE) / 1000)
  const taps: [number, number][] = [[0, 1]]
  for (let i = 60; i < tail * RATE; i += 90 + Math.round(next() * 60)) taps.push([i, (next() - 0.5) * 0.5 * Math.exp((-6.9 * i) / (tail * RATE))])
  for (const [t, g] of taps) for (let i = 0; i + late + t < x.length; i++) out[i + late + t] += x[i] * g
  return out.map((v, i) => v * 10 ** (db(i / RATE) / 20))
}

export const plus = (...all: Float32Array[]) => all[0].map((v, i) => all.reduce((a, x, k) => (k ? a + (x[i] ?? 0) : a), v))
/** Put at so many seconds into so many. */
export function placed(x: Float32Array, at: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(seconds * RATE))
  out.set(x.subarray(0, out.length - Math.round(at * RATE)), Math.round(at * RATE))
  return out
}
export const windowsOf = (x: Float32Array) => Array.from({ length: Math.floor(x.length / WINDOW) }, (_, i) => x.subarray(i * WINDOW, (i + 1) * WINDOW))
