import { dice } from '../hud/strike'

// All times are milliseconds. The two held poses land on whole frames at 60 Hz.
export const FRAME = 1000 / 60
export const COMBO_MS = 900
export const HOLD_MS = 4000
export const STOP_MS = 9 * FRAME
export const CONTACT = 2 * FRAME
export const INVERT = 2 * FRAME
export const continues = (gap: number) => gap < COMBO_MS
// A long hold can outlast the combo. Give the last card time to land, too.
export const sweepIn = (elapsed: number) => Math.max(260, COMBO_MS - elapsed)

export function timing(gap: number) {
  const pace = Math.max(0, Math.min(1, (gap - 35) / 235))
  const freeze = Math.round(3 + 5 * pace) * FRAME
  const recoil = 5 * FRAME
  const flight = Math.round(6 + 8 * pace) * FRAME
  const release = CONTACT + INVERT + freeze
  return { freeze, flight, release, strike: release + recoil }
}

export const milestone = (n: number) => n === 10 || n === 25 || n === 50 || (n > 0 && n % 100 === 0)

export function score(n: number) {
  return { show: n >= 3, heat: Math.min(1, Math.max(0, (n - 3) / 22)), size: Math.min(68, 28 + 2.4 * n) }
}

// One seed per cap, including the other keys of a chord. Even adjoining seeds start
// in different sectors, so the same key pressed twice never strikes the same pose.
export function variation(seed: number) {
  const next = dice(seed)
  const turn = (seed * 137.508) % 360
  const tilt = next() * 10 - 5
  const squash = next() > 0.5 ? 1 : -1
  const side = next() * 144 - 72
  const lift = 48 + next() * 92
  const lines = Array.from({ length: 7 }, (_, i) => ({
    angle: turn + i * (360 / 7) + next() * 24,
    length: 0.19 + next() * 0.38,
    width: 2 + Math.floor(next() * 4),
  }))
  return { tilt, squash, side, lift, lines }
}

// A quadratic arc sampled for the compositor. Limit its bend near the edges so
// even a top corner key on a portrait display stays inside the window.
export function arc(dx: number, dy: number, { side, lift, tilt }: ReturnType<typeof variation>, margin: number) {
  const bend = Math.sign(side) * Math.min(Math.abs(side), margin)
  return Array.from({ length: 7 }, (_, i) => {
    const t = i / 6
    const bow = 4 * t * (1 - t)
    const x = dx * t + bend * bow
    const y = dy * t * t - Math.min(lift, margin) * bow
    return { x, y, scale: 1 - 0.62 * t, angle: (tilt + 12 * Math.sign(side)) * bow }
  })
}

export function poses(time: ReturnType<typeof timing>, { tilt, squash }: ReturnType<typeof variation>, scale: number) {
  const pressed = `rotate(${tilt}deg) scale(${1 + squash * 0.1}, ${0.86 - squash * 0.06})`
  return [
    { offset: 0, transform: `rotate(${-tilt * 2}deg) scale(${scale})` },
    { offset: CONTACT / time.strike, transform: pressed },
    { offset: time.release / time.strike, transform: pressed },
    { offset: (time.release + 2 * FRAME) / time.strike, transform: `rotate(${-tilt}deg) scale(1.06, 1.14)` },
    { offset: 1, transform: 'rotate(0deg) scale(1)' },
  ]
}
