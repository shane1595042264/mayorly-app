import type { Rect, Strike } from '../../../shared/impact'

// What the impacts are drawn with (hud/Impact.tsx, hud/anime.ts): where everything is on this page, colours,
// and the shapes more than one of them uses. Pure: a canvas goes in, nothing is kept but what a run worked out.

/** When the switch sound's hit lands (lib/sfx.ts, switchCue): the waves leave the tomato with it. */
export const HIT = 85

export interface Geo {
  W: number
  H: number
  ox: number
  oy: number
  reach: number
  dir: 1 | -1
  reachX: number
  rgb: [number, number, number]
  walls: Wall[]
  /** The tomato's screen in this page's pixels: every page draws one bolt, one slash, one wave, laid out on that screen. */
  home: Rect
  /** Another every time it plays, the same on every screen. */
  seed: number
  /** Lightning: how it comes down this time, and what stands here for it to hit (hud/strike.ts). The letters are the words' own, once they are laid out. */
  strike?: Strike
  pointer?: [number, number] | null
  frames?: readonly Rect[]
  letters?: readonly Rect[]
}

/** An edge the wave crashes into: where it is, how far the tomato is from it, the tomato's mirror image in it, and which way is inward. */
export interface Wall {
  d: number
  mx: number
  my: number
  /** A point on the wall at `s` along it, `s` from 0 to its length. */
  at: (s: number) => [number, number]
  length: number
  nx: number
  ny: number
}

export type Draw = (ctx: CanvasRenderingContext2D, t: number, g: Geo) => boolean

/** How far `t` is from `a` to `b`, 0 to 1. */
export const part = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)))
/** Next to black, with a breath of the colour. */
export const night = ([r, g, b]: [number, number, number]): [number, number, number] => [4 + r * 0.05, 5 + g * 0.05, 9 + b * 0.07]

/** A piece of the dark: its corners, its middle, which way it flies, how near it is to the tomato (0 to 1 at the farthest corner). */
export interface Shard { points: [number, number][]; x: number; y: number; dx: number; dy: number; near: number; luck: number }
const RAYS = 23
const RINGS = [0, 0.1, 0.22, 0.38, 0.58, 0.82, 1.25]
const broken = new WeakMap<Geo, Shard[]>()
/** Cracks run out from the tomato and across one another; the pieces between them that this screen sees, the same every frame. */
export function shardsOf(g: Geo): Shard[] {
  const had = broken.get(g)
  if (had) return had
  const corner = (i: number, k: number): [number, number] => {
    const ray = i % RAYS
    // Far from even, or it looks like a spider's web and not like something that breaks.
    const angle = ((i + 0.7 * (hash(ray * 3.1 + 7) - 0.5) + (k ? 0.75 * (hash(ray * 5.7 + k * 11) - 0.5) : 0)) * Math.PI * 2) / RAYS
    const r = RINGS[k] * g.reach * (1 + 0.62 * (hash(ray * 8.3 + k * 4.9) - 0.5))
    return [g.ox + Math.cos(angle) * r, g.oy + Math.sin(angle) * r]
  }
  const all: Shard[] = []
  for (let k = 0; k + 1 < RINGS.length; k++) {
    for (let i = 0; i < RAYS; i++) {
      const points = [corner(i, k), corner(i, k + 1), corner(i + 1, k + 1), ...(k ? [corner(i + 1, k)] : [])]
      const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
      if (Math.max(...xs) < 0 || Math.min(...xs) > g.W || Math.max(...ys) < 0 || Math.min(...ys) > g.H) continue
      const [x, y] = [xs.reduce((a, v) => a + v, 0) / xs.length, ys.reduce((a, v) => a + v, 0) / ys.length]
      const d = Math.max(1, Math.hypot(x - g.ox, y - g.oy))
      all.push({ points, x, y, dx: (x - g.ox) / d, dy: (y - g.oy) / d, near: Math.min(1, RINGS[k]), luck: hash(i * 6.1 + k * 17.3) })
    }
  }
  broken.set(g, all)
  return all
}
export function trace(ctx: CanvasRenderingContext2D, points: [number, number][], x: number, y: number) {
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p[0] - x, p[1] - y) : ctx.moveTo(p[0] - x, p[1] - y)))
  ctx.closePath()
}

/** A bright drop at the tomato as the hit lands, swelling and fading: where the wave comes from. */
export function splash(ctx: CanvasRenderingContext2D, t: number, g: Geo, ms: number, size: number): boolean {
  if (t < 0) return false
  const p = t / ms
  if (p >= 1) return false
  const r = 12 + size * (1 - Math.pow(1 - p, 3))
  const grad = ctx.createRadialGradient(g.ox, g.oy, 0, g.ox, g.oy, r)
  grad.addColorStop(0, rgba(foam(g.rgb), 0.9 * (1 - p)))
  grad.addColorStop(0.5, rgba(g.rgb, 0.55 * (1 - p)))
  grad.addColorStop(1, rgba(g.rgb, 0))
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(g.ox, g.oy, r, 0, Math.PI * 2)
  ctx.fill()
  return true
}

/** The band between two radii round (cx, cy), filled with a gradient across it: only the band is painted. */
export function ring(ctx: CanvasRenderingContext2D, cx: number, cy: number, inner: number, outer: number, stops: [number, string][]) {
  if (outer <= 0) return
  const grad = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer)
  for (const [at, c] of stops) grad.addColorStop(at, c)
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(cx, cy, outer, 0, Math.PI * 2)
  if (inner > 0) ctx.arc(cx, cy, inner, 0, Math.PI * 2, true)
  ctx.fill('evenodd')
}

/** A number from 0 to 1 that is the same for the same input. */
export function hash(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

export function rgbOf(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [240, 174, 60]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** The colour washed most of the way to white: the foam on a crest. */
export const foam = ([r, g, b]: [number, number, number]): [number, number, number] => [r + (255 - r) * 0.6, g + (255 - g) * 0.6, b + (255 - b) * 0.6]

export const rgba = ([r, g, b]: [number, number, number], a: number) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Math.max(0, Math.min(1, a)).toFixed(3)})`

/* What cel animation is drawn with: flat tones, hard edges, held poses (hud/anime.ts, hud/lightning.ts). */

export type Rgb = [number, number, number]
export type P = [number, number]
type Ctx = CanvasRenderingContext2D

export const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
export const WHITE: Rgb = [255, 255, 255]
/** This page's own screen. */
export const here = (g: Geo): Rect => ({ x: 0, y: 0, width: g.W, height: g.H })
export const easeOut = (x: number, k = 3) => 1 - Math.pow(1 - x, k)
export const easeIn = (x: number, k = 2) => Math.pow(x, k)
/** Held poses, as drawings are: the number of the drawing at `t`, each on for `ms`. */
export const pose = (t: number, ms: number) => Math.max(0, Math.floor(t / ms))

/** The dark a big impact plays in, thick enough to read on a white page. */
export function veil(ctx: Ctx, g: Geo, a: number) {
  if (a <= 0) return
  ctx.fillStyle = rgba(night(g.rgb), a)
  ctx.fillRect(0, 0, g.W, g.H)
}

export function fill(ctx: Ctx, points: readonly P[], colour: string) {
  if (points.length < 3) return
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
  ctx.closePath()
  ctx.fillStyle = colour
  ctx.fill()
}

/** Lines of speed from the edges toward a point: long thin wedges, another set at each pose. */
export function speedLines(ctx: Ctx, g: Geo, x: number, y: number, n: number, seed: number, a: number, colour: Rgb) {
  const far = Math.hypot(g.home.width, g.home.height)
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    const angle = ((i + hash(seed + i * 3.7)) / n) * Math.PI * 2
    const from = far * (0.24 + 0.34 * hash(seed + i * 7.9))
    const half = (0.0016 + 0.0052 * hash(seed + i * 1.3)) * Math.PI
    ctx.moveTo(x + Math.cos(angle) * from, y + Math.sin(angle) * from)
    ctx.lineTo(x + Math.cos(angle - half) * far, y + Math.sin(angle - half) * far)
    ctx.lineTo(x + Math.cos(angle + half) * far, y + Math.sin(angle + half) * far)
    ctx.closePath()
  }
  ctx.fillStyle = rgba(colour, a)
  ctx.fill()
}
