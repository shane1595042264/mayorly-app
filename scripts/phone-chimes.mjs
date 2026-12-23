// The phone's alarm sounds: short synthesised chimes written as WAV files into src/phone/public,
// which the phone build copies into the app, where the local notifications find them by name
// (notify.ts). iOS plays a notification sound only from a file inside the app, at most 30 s.
//
//   node scripts/phone-chimes.mjs
//
// Tones like the HUD's own cues in lib/sfx.ts: a struck bell (a fundamental and a few inharmonic
// partials, each decaying on its own), rising when focus ends and falling when a rest is over.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RATE = 44100

function bell(out, f, at, dur, gain) {
  const partials = [
    [1, 1, 1],
    [2.0, 0.42, 0.7],
    [2.76, 0.22, 0.5],
    [5.4, 0.08, 0.3],
  ]
  const start = Math.round(at * RATE)
  const n = Math.round(dur * RATE)
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / RATE
    const attack = Math.min(1, t / 0.004)
    let v = 0
    for (const [ratio, amp, decay] of partials) v += amp * Math.sin(2 * Math.PI * f * ratio * t) * Math.exp(-t / (decay * dur * 0.35))
    out[start + i] += gain * attack * v
  }
}

function render(notes, seconds) {
  const out = new Float32Array(Math.round(seconds * RATE))
  for (const [f, at, dur, gain] of notes) bell(out, f, at, dur, gain)
  let peak = 0
  for (const v of out) peak = Math.max(peak, Math.abs(v))
  const scale = peak > 0 ? 0.8 / peak : 1
  const buf = Buffer.alloc(44 + out.length * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + out.length * 2, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(out.length * 2, 40)
  out.forEach((v, i) => buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * scale)) * 32767), 44 + i * 2))
  return buf
}

const dir = join(import.meta.dirname, '..', 'src', 'phone', 'public')
mkdirSync(dir, { recursive: true })
// Focus done: three notes up (G5, C6, E6), the last left to ring.
writeFileSync(join(dir, 'focus-done.wav'), render([[784, 0, 0.9, 0.7], [1046.5, 0.16, 0.9, 0.7], [1318.5, 0.32, 1.6, 0.8]], 2.2))
// Rest over: two notes down and a low one (E6, C6, G5), a call back to the desk.
writeFileSync(join(dir, 'rest-over.wav'), render([[1318.5, 0, 0.8, 0.7], [1046.5, 0.18, 0.8, 0.7], [784, 0.36, 1.6, 0.9]], 2.2))
// The eye break: one soft pair down to look away (B5, E5), the same pair up to look back, as the computer's own cue (sfx.eyes).
writeFileSync(join(dir, 'eyes-away.wav'), render([[988, 0, 1.0, 0.6], [659, 0.26, 1.5, 0.7]], 2))
writeFileSync(join(dir, 'eyes-back.wav'), render([[659, 0, 1.0, 0.6], [988, 0.26, 1.5, 0.7]], 2))
console.log('phone-chimes: wrote the block ends and the eye break to', dir)
