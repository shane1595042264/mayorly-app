import type { ImpactStyle } from '@core/index'
import type { Rect } from '../../../shared/impact'
import { foam, hash, HIT, night, part, rgba, shardsOf, trace, type Draw, type Geo } from './impactDraw'

// The big impacts (MAYOR-110): lightning, flame, great wave, shadow and domain. Drawn as cel animation is, in a
// few flat tones with hard edges: a dark beat first, one large shape, then what is left of it. All is measured in the
// screen's height. The bolt is laid out on the tomato's screen (`home`) and runs on over the others; the rest each
// screen has for itself. Pure of any clock: a frame is `t` alone, so two screens never differ.

type Rgb = [number, number, number]
type P = [number, number]
type Ctx = CanvasRenderingContext2D

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const WHITE: Rgb = [255, 255, 255]
/** This page's own screen. */
const here = (g: Geo): Rect => ({ x: 0, y: 0, width: g.W, height: g.H })
const easeOut = (x: number, k = 3) => 1 - Math.pow(1 - x, k)
const easeIn = (x: number, k = 2) => Math.pow(x, k)
/** Held poses, as drawings are: the number of the drawing at `t`, each on for `ms`. */
const pose = (t: number, ms: number) => Math.max(0, Math.floor(t / ms))

/** The dark a big impact plays in, thick enough to read on a white page. */
function veil(ctx: Ctx, g: Geo, a: number) {
  if (a <= 0) return
  ctx.fillStyle = rgba(night(g.rgb), a)
  ctx.fillRect(0, 0, g.W, g.H)
}

function fill(ctx: Ctx, points: readonly P[], colour: string) {
  if (points.length < 3) return
  ctx.beginPath()
  points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])))
  ctx.closePath()
  ctx.fillStyle = colour
  ctx.fill()
}

/** Lines of speed from the edges toward a point: long thin wedges, another set at each pose. */
function speedLines(ctx: Ctx, g: Geo, x: number, y: number, n: number, seed: number, a: number, colour: Rgb) {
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

/* ---------------------------------------------------------------- lightning */

/** The bolt has crossed: thunder (lib/sfx.ts, boltCue). */
export const CRACK = 175
interface Bolt { points: P[]; width: number[]; bends: number[] }
const bolts = new WeakMap<Geo, Map<string, Bolt>>()

/** A jagged path through `corners`, thick in the middle and thin at both ends. The corners stay; what is between them shivers from pose to pose. */
function bolt(corners: P[], thick: number, jag: number, seed: number): Bolt {
  const points: P[] = []
  const width: number[] = []
  const bends: number[] = []
  const lengths = corners.slice(1).map((c, i) => Math.hypot(c[0] - corners[i][0], c[1] - corners[i][1]))
  const total = Math.max(1, lengths.reduce((a, b) => a + b, 0))
  let gone = 0
  for (let i = 0; i + 1 < corners.length; i++) {
    const [a, b] = [corners[i], corners[i + 1]]
    const len = Math.max(1, lengths[i])
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]
    const steps = Math.max(2, Math.round(len / (jag * 7)))
    bends.push(points.length)
    for (let k = 0; k < steps; k++) {
      const f = k / steps
      const off = k === 0 ? 0 : jag * 2 * (hash(seed + i * 31 + k * 7.7) - 0.5)
      const s = (gone + len * f) / total
      points.push([a[0] + (b[0] - a[0]) * f + nx * off, a[1] + (b[1] - a[1]) * f + ny * off])
      width.push(thick * Math.min(1, 0.04 + s * 7) * Math.pow(1 - s, 0.35) * (0.5 + 0.9 * hash(seed + i * 17 + k * 3.1)))
    }
    gone += len
  }
  points.push(corners[corners.length - 1])
  width.push(0)
  bends.push(points.length - 1)
  return { points, width, bends }
}

/** Its outline: out along one side and back along the other. */
function outline(b: Bolt, from: number, to: number, fat: number, loose = false): P[] {
  const [left, right]: [P[], P[]] = [[], []]
  for (let i = from; i <= to; i++) {
    const [p, q, r] = [b.points[Math.max(0, i - 1)], b.points[i], b.points[Math.min(b.points.length - 1, i + 1)]]
    const d = Math.max(1, Math.hypot(r[0] - p[0], r[1] - p[1]))
    const [nx, ny] = [-(r[1] - p[1]) / d, (r[0] - p[0]) / d]
    const w = ((i === to && to < b.points.length - 1) || (loose && i === from) ? 0 : b.width[i]) * fat
    left.push([q[0] + nx * w, q[1] + ny * w])
    right.push([q[0] - nx * w, q[1] - ny * w])
  }
  return [...left, ...right.reverse()]
}

/** Where it turns: from the tomato across its screen and off the far side, two strokes on and one back, as a bolt is drawn. */
function route(g: Geo): P[] {
  const { home } = g
  const low = g.oy > home.y + home.height / 2
  const [fromY, toY] = [g.oy, home.y + home.height * (low ? 0.16 : 0.84)]
  const span = g.dir < 0 ? g.ox - home.x : home.x + home.width - g.ox
  const [X, Y] = [[0, 0.33, 0.25, 0.66, 0.57, 1.06], [0, 0.02, 0.5, 0.36, 0.92, 0.8]]
  const all = X.map((x, i): P => {
    const loose = i === 0 || i === X.length - 1 ? 0 : 1
    return [g.ox + g.dir * span * (x + 0.05 * loose * (hash(g.seed + i * 5.1) - 0.5)), fromY + (toY - fromY) * (Y[i] + 0.12 * loose * (hash(g.seed + i * 9.7) - 0.5))]
  })
  // And on, over the screens beyond.
  for (let i = 0; g.reachX > Math.abs(all[all.length - 1][0] - g.ox) + 40 && i < 24; i++) {
    const [x, y] = all[all.length - 1]
    all.push([x - g.dir * span * 0.09, y + home.height * (i % 2 ? -0.42 : 0.42)], [x + g.dir * span * 0.36, y + home.height * (i % 2 ? -0.3 : 0.3)])
  }
  return all
}

function boltsOf(g: Geo, at: number): { main: Bolt; forks: Bolt[] } {
  let had = bolts.get(g)
  if (!had) bolts.set(g, (had = new Map()))
  const u = g.home.height
  const get = (key: string, make: () => Bolt) => {
    const b = had.get(key) ?? make()
    had.set(key, b)
    return b
  }
  const corners = route(g)
  const main = get(`main ${at}`, () => bolt(corners, u * 0.021, u * 0.013, g.seed + at * 41))
  const forks: Bolt[] = []
  for (let i = 1; i + 1 < corners.length; i++) {
    for (let k = 0; k < 2; k++) {
      forks.push(get(`fork ${i} ${k} ${at}`, () => {
        // On the way it was going when it turned, and off it.
        const [a, b] = [corners[i - 1], corners[i]]
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (k ? -0.5 : 0.25) * (0.5 + hash(g.seed + i * 13 + k))
        const long = u * (0.16 + 0.24 * hash(g.seed + i * 19 + k * 5)) * (k ? 0.7 : 1)
        const turn = angle + (hash(g.seed + i * 23 + k) - 0.5) * 1.5
        const mid: P = [b[0] + Math.cos(angle) * long * 0.5, b[1] + Math.sin(angle) * long * 0.5]
        return bolt([b, mid, [mid[0] + Math.cos(turn) * long * 0.6, mid[1] + Math.sin(turn) * long * 0.6]], u * 0.0085, u * 0.009, g.seed + at * 7 + i * 3 + k)
      }))
    }
  }
  return { main, forks }
}

const lightning: Draw = (ctx, t, g) => {
  if (t >= 1050) return false
  const u = g.home.height
  const lip = foam(g.rgb)
  const ink = night(g.rgb)
  const lifts = 1 - easeIn(part(t, 400, 1000), 1.4)
  veil(ctx, g, 0.88 * easeOut(part(t, 0, 60)) * lifts)
  // The beat before: the tomato draws the light in.
  if (t < HIT + 30) {
    const q = part(t, 0, HIT)
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + hash(g.seed + i) * 0.7
      const [r0, r1] = [u * (0.2 - 0.15 * q) * (0.6 + 0.6 * hash(g.seed + i * 3)), u * 0.035]
      const b = bolt([[g.ox + Math.cos(angle) * r0, g.oy + Math.sin(angle) * r0], [g.ox + Math.cos(angle) * r1, g.oy + Math.sin(angle) * r1]], u * 0.004, u * 0.007, g.seed + i * 5 + pose(t, 33) * 11)
      fill(ctx, outline(b, 0, b.points.length - 1, 1), rgba(lip, 0.95))
    }
    return true
  }
  const crossed = part(t, HIT, CRACK)
  const { main, forks } = boltsOf(g, pose(t - CRACK, 60) % 4)
  const last = main.points.length - 1
  const head = Math.max(1, Math.round(easeOut(crossed, 1.6) * last))
  // Two drawings of the hit itself: the screen in the bolt's light with the bolt cut out of it, then the other way round.
  const since = t - CRACK
  if (since >= 0 && since < 45) {
    ctx.fillStyle = rgba(mix(g.rgb, WHITE, 0.72), 0.7)
    ctx.fillRect(0, 0, g.W, g.H)
    speedLines(ctx, g, g.home.x + g.home.width / 2, g.home.y + g.home.height / 2, 84, g.seed, 0.85, ink)
    fill(ctx, outline(main, 0, last, 1.7), rgba(ink, 0.95))
    fill(ctx, outline(main, 0, last, 0.75), rgba(WHITE, 1))
    return true
  }
  if (since >= 45 && since < 105) speedLines(ctx, g, g.home.x + g.home.width / 2, g.home.y + g.home.height / 2, 84, g.seed + 5, 0.55 * (1 - part(since, 45, 105)) + 0.2, lip)
  // It holds, then thins and comes apart, and what the eye keeps of it slides on behind.
  const thin = 1 - easeIn(part(t, 320, 700), 1.3)
  const ghost = part(t, CRACK + 30, 760)
  if (since >= 0 && ghost < 1) {
    const old = boltsOf(g, 0).main
    for (const [k, back] of [[0, 0.075], [1, 0.038]] as const) {
      ctx.save()
      ctx.translate(g.dir * u * back * (0.4 + easeOut(ghost)), u * back * 0.35 * ghost)
      fill(ctx, outline(old, 0, last, 1.5 - 0.5 * k), rgba(mix(g.rgb, ink, 0.45 - 0.3 * k), (0.34 + 0.2 * k) * Math.pow(1 - ghost, 1.3)))
      ctx.restore()
    }
  }
  if (thin > 0) {
    // A soft light round it, in three steps and no blur.
    for (const [fat, a] of [[5.2, 0.1], [3.2, 0.2]] as const) fill(ctx, outline(main, 0, head, fat * (0.4 + 0.6 * thin)), rgba(g.rgb, a * thin))
    if (since >= 0) for (const f of forks) {
      const on = Math.round(f.points.length * easeOut(part(since, 0, 60))) - 1
      if (on > 0) {
        fill(ctx, outline(f, 0, on, 1.9 * thin), rgba(g.rgb, 0.95 * thin))
        fill(ctx, outline(f, 0, on, 0.8 * thin), rgba(WHITE, 0.95 * thin))
      }
    }
    if (thin === 1 || since < 0) {
      fill(ctx, outline(main, 0, head, 1.75), rgba(g.rgb, 1))
      fill(ctx, outline(main, 0, head, 1.15), rgba(lip, 1))
      fill(ctx, outline(main, 0, head, 0.62), rgba(WHITE, 1))
    } else {
      // Splinters of it, each a sliver, fewer and fewer.
      for (let i = 0; i < last; i++) {
        if (hash(g.seed + i * 3.3) > 0.1 + 1.15 * thin) continue
        const to = Math.min(last, i + 2 + (i % 3))
        fill(ctx, outline(main, i, to, 1.7 * thin, true), rgba(g.rgb, thin))
        fill(ctx, outline(main, i, to, 0.8 * thin, true), rgba(WHITE, thin))
      }
    }
  }
  // Small arcs go on crawling where it turned, and sparks fly off.
  if (since >= 0) {
    for (const [i, at] of main.bends.entries()) {
      const [x, y] = main.points[at]
      if (t < 880 - 40 * i) {
        const n = pose(t, 55)
        const angle = hash(g.seed + i * 7 + n * 3) * Math.PI * 2
        const long = u * (0.05 + 0.07 * hash(g.seed + i + n))
        const b = bolt([[x, y], [x + Math.cos(angle) * long, y + Math.sin(angle) * long]], u * 0.0042, u * 0.007, g.seed + n * 13 + i)
        fill(ctx, outline(b, 0, b.points.length - 1, 1), rgba(lip, 0.9 * lifts))
      }
      for (let k = 0; k < 9; k++) {
        const life = 260 + 420 * hash(g.seed + i * 11 + k * 2.3)
        const q = since / life
        if (q >= 1) continue
        const angle = hash(g.seed + i * 29 + k * 5.9) * Math.PI * 2
        const fast = u * (0.1 + 0.3 * hash(g.seed + i * 3 + k * 8.1))
        const [d, d0] = [easeOut(q, 2.2) * fast, easeOut(Math.max(0, q - 0.09), 2.2) * fast]
        const drop = u * 0.16 * q * q
        const [cx, cy] = [Math.cos(angle), Math.sin(angle)]
        const half = u * 0.0024 * (1 - q)
        fill(ctx, [[x + cx * d0, y + cy * d0 + drop], [x + cx * d - cy * half, y + cy * d + cx * half + drop], [x + cx * (d + half * 2), y + cy * (d + half * 2) + drop], [x + cx * d + cy * half, y + cy * d - cx * half + drop]], rgba(k % 3 ? lip : WHITE, 1 - q * q))
      }
    }
  }
  return true
}

/* ------------------------------------------------------- flame and smoke: a field cut at a few levels */

/** Smooth noise, the same everywhere for the same place. */
const LATTICE = Float32Array.from({ length: 65536 }, (_, i) => hash(i * 1.37 + 0.71))
function noise(x: number, y: number): number {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const sx = fx * fx * (3 - 2 * fx)
  const a = (y0 & 255) << 8
  const b = ((y0 + 1) & 255) << 8
  const l = x0 & 255
  const m = (x0 + 1) & 255
  const top = LATTICE[a | l] + (LATTICE[a | m] - LATTICE[a | l]) * sx
  const low = LATTICE[b | l] + (LATTICE[b | m] - LATTICE[b | l]) * sx
  return top + (low - top) * fy * fy * (3 - 2 * fy)
}
const billows = (x: number, y: number) => 0.62 * noise(x, y) + 0.28 * noise(x * 2.1 + 9.2, y * 2.1 + 3.4) + 0.1 * noise(x * 4.3 + 1.7, y * 4.3 + 8.8)

/** Tongues of flame: sharp peaks with room between them. */
const tongues = (x: number, y: number) => {
  const a = 1 - Math.abs(2 * noise(x, y) - 1)
  const b = 1 - Math.abs(2 * noise(x * 2.3 + 5.1, y * 1.7 + 2.6) - 1)
  return a * a * (0.66 + 0.34 * b)
}

/** A value at each corner of a grid over this page, one cell past its edges all round. */
interface Field {
  cols: number
  rows: number
  cell: number
  v: Float32Array
  /** For the outline: where it leaves each edge of the grid for, and the edges it crosses. */
  next: Int32Array
  crossed: Int32Array
}
const fields = new WeakMap<Geo, Field>()
/** Coarse enough to work out anew each frame. */
function fieldOf(g: Geo): Field {
  let f = fields.get(g)
  if (!f) {
    const cell = Math.max(12, g.W / 118)
    const cols = Math.ceil(g.W / cell) + 3
    const rows = Math.ceil(g.H / cell) + 3
    const n = cols * rows
    fields.set(g, (f = { cols, rows, cell, v: new Float32Array(n), next: new Int32Array(2 * n).fill(-1), crossed: new Int32Array(2 * n) }))
  }
  return f
}
/** Where in the page a corner of the grid is. */
const along = (i: number, cell: number) => (i - 1) * cell

/**
 * All of the field above `level`, as one shape with a hard edge: marching squares, with the pieces of the outline
 * joined into loops and drawn as curves. Loops have a fifth of the lines the cells have, and a canvas painted
 * without a graphics card feels every one of them.
 */
function above(ctx: Ctx, f: Field, level: number, colour: string) {
  const { cols, rows, cell, v, next, crossed } = f
  const n = cols * rows
  // Nothing past the edges, so every outline closes, out of sight.
  for (let c = 0; c < cols; c++) v[c] = v[n - 1 - c] = -9
  for (let r = 0; r < rows; r++) v[r * cols] = v[r * cols + cols - 1] = -9
  let count = 0
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const i = r * cols + c
      const a = v[i] > level
      const b = v[i + 1] > level
      const d = v[i + cols + 1] > level
      const e = v[i + cols] > level
      if (a === b && b === d && d === e) continue
      // Its four edges, clockwise from the top: the outline goes from where the inside ends to where it begins again.
      const top = i
      const right = n + i + 1
      const low = i + cols
      const left = n + i
      if (a && !b) (next[top] = d ? right : e ? low : left), (crossed[count++] = top)
      if (b && !d) (next[right] = e ? low : a ? left : top), (crossed[count++] = right)
      if (d && !e) (next[low] = a ? left : b ? top : right), (crossed[count++] = low)
      if (e && !a) (next[left] = b ? top : d ? right : low), (crossed[count++] = left)
    }
  }
  const x = (edge: number) => {
    if (edge >= n) return along((edge - n) % cols, cell)
    const q = (level - v[edge]) / (v[edge + 1] - v[edge])
    return along((edge % cols) + q, cell)
  }
  const y = (edge: number) => {
    if (edge < n) return along(Math.floor(edge / cols), cell)
    const i = edge - n
    const q = (level - v[i]) / (v[i + cols] - v[i])
    return along(Math.floor(i / cols) + q, cell)
  }
  ctx.beginPath()
  for (let k = 0; k < count; k++) {
    const start = crossed[k]
    let to = next[start]
    if (to < 0) continue
    next[start] = -1
    const x0 = x(start)
    const y0 = y(start)
    let px = x(to)
    let py = y(to)
    const mx = (x0 + px) / 2
    const my = (y0 + py) / 2
    ctx.moveTo(mx, my)
    for (;;) {
      const on = next[to]
      if (on < 0) break
      next[to] = -1
      const nx = x(on)
      const ny = y(on)
      ctx.quadraticCurveTo(px, py, (px + nx) / 2, (py + ny) / 2)
      px = nx
      py = ny
      to = on
    }
    ctx.quadraticCurveTo(px, py, mx, my)
    ctx.closePath()
  }
  ctx.fillStyle = colour
  ctx.fill()
}

/** The slash has gone all the way round, and bursts (lib/sfx.ts, flameCue). */
export const BURST = 330

/** A blade of fire swung from the tomato over the whole screen: it burns along its outside, bursts, and leaves embers. */
const fire: Draw = (ctx, t, g) => {
  if (t >= 1500) return false
  const home = here(g)
  const u = home.height
  veil(ctx, g, 0.62 * easeOut(part(t, 0, 80)) * (1 - easeIn(part(t, 520, 1150), 1.3)))
  if (t < HIT) return true
  // A wide arc round a point below the screen, from the tomato's side to the other.
  const [cx, cy] = [home.x + home.width / 2, home.y + u * 1.12]
  const [rx, ry] = [Math.min(home.width * 0.47, u * 0.98), u * 0.8]
  const swung = easeOut(part(t, HIT, BURST), 2.2) * 1.12
  const burst = easeOut(part(t, BURST, 760), 2)
  const f = fieldOf(g)
  const scroll = t / 1000
  for (let r = 0, i = 0; r < f.rows; r++) {
    for (let c = 0; c < f.cols; c++, i++) {
      const px = (along(c, f.cell) - cx) / rx
      const py = (along(r, f.cell) - cy) / ry
      const d = Math.hypot(px, py)
      // 0 at the tomato's end of the swing, 1 at the other.
      let s = Math.atan2(-py, -g.dir * px) / Math.PI
      if (s < -0.5) s += 2
      const passed = swung - s
      if (passed <= 0 || s < -0.12 || d > 2.2 || d < 0.35) {
        f.v[i] = 0
        continue
      }
      const wide = 0.07 + 0.3 * Math.sin(Math.PI * Math.max(0, Math.min(1, 0.06 + s * 0.94)))
      const tip = Math.min(1, passed * 5)
      // Each lick leans back from the way the blade went.
      const lean = s * 15 + g.seed + (d - 1) * 9
      const lick = 0.3 * billows(s * 7 + g.seed, d * 3 - scroll * 5) + 0.85 * tongues(lean, d * 1.5 - scroll * 3.4)
      const out = d - 1 - 0.34 * burst * (0.35 + lick)
      const tall = wide * tip * (0.2 + 1.9 * lick) * (1 + 1.2 * burst)
      const edge = out >= 0 ? 1 - out / Math.max(0.001, tall) : 1 + out / (0.035 + 0.16 * burst)
      // What was lit first burns out first, in holes.
      f.v[i] = edge - 0.35 * passed * part(t, 260, 700) - 2.3 * easeIn(part(t, 430, 1080), 1.5) * (0.25 + billows(s * 16 - scroll, d * 9 - scroll * 3))
    }
  }
  // A blue flame burns white, not yellow, and goes out in violet, not red.
  const cold = g.rgb[2] > g.rgb[0]
  const hot = cold ? mix(g.rgb, [214, 240, 255], 0.6) : mix(g.rgb, [255, 226, 120], 0.55)
  above(ctx, f, 0.02, rgba(mix(g.rgb, cold ? [22, 8, 84] : [70, 0, 10], 0.55), 0.94))
  above(ctx, f, 0.24, rgba(g.rgb, 1))
  above(ctx, f, 0.48, rgba(hot, 1))
  above(ctx, f, 0.7, rgba(mix(hot, WHITE, 0.82), 1))
  // Embers, thrown off it as it passes and carried up.
  for (let i = 0; i < 90; i++) {
    const s = hash(g.seed + i * 3.1)
    const born = HIT + (BURST - HIT) * s + 60 * hash(g.seed + i)
    const life = 420 + 620 * hash(g.seed + i * 5.3)
    const q = (t - born) / life
    if (q <= 0 || q >= 1) continue
    const angle = Math.PI * s
    const k = 1.02 + (0.12 + 0.5 * hash(g.seed + i * 7.7)) * easeOut(q, 2.4)
    const sway = Math.sin(q * 7 + i) * u * 0.012
    const x = cx - g.dir * Math.cos(angle) * rx * k + sway
    const y = cy - Math.sin(angle) * ry * k - u * 0.16 * q * q
    const size = u * (0.0035 + 0.0075 * hash(g.seed + i * 9.1)) * (1 - q)
    fill(ctx, [[x, y - size * 1.7], [x + size, y], [x, y + size * 1.7], [x - size, y]], rgba(i % 3 ? hot : WHITE, 1))
  }
  return true
}

/** The smoke stands as high as it gets, the name up out of it (lib/sfx.ts, shadeCue). */
export const RISEN = 380

/** Black smoke climbs from the foot of the screen with a cold light along its edges, stands round the words, and sinks. */
const shadow: Draw = (ctx, t, g) => {
  if (t >= 1900) return false
  const home = here(g)
  const u = home.height
  const ink = night(g.rgb)
  const lip = foam(g.rgb)
  const up = easeOut(part(t, 0, RISEN), 2.6) * (1 - easeIn(part(t, 1180, 1880), 1.7))
  veil(ctx, g, 0.62 * up)
  const f = fieldOf(g)
  const scroll = t / 1000
  const mid = home.x + home.width / 2
  for (let r = 0, i = 0; r < f.rows; r++) {
    const y = (home.y + u - along(r, f.cell)) / u
    for (let c = 0; c < f.cols; c++, i++) {
      const x = (along(c, f.cell) - mid) / u
      // Taller at the sides, so the words stand in a hollow of it.
      const side = Math.min(1, Math.abs(x) / 0.8)
      const high = Math.max(0.001, up * (0.27 + 0.42 * Math.pow(side, 1.5)))
      const k = y / high
      // Nothing of it reaches this far.
      if (k > 2.6) {
        f.v[i] = -1
        continue
      }
      const bend = 0.045 * Math.sin(y * 8 - scroll * 5 + x * 3)
      // Calm at its foot, torn into tongues toward the top, and pieces of it come loose.
      const lick = 0.72 * tongues((x + bend) * 8.5 + g.seed, y * 2.1 - scroll * 2.7) + 0.4 * tongues((x - bend) * 17 + g.seed * 2, y * 3.6 - scroll * 3.9)
      f.v[i] = (1 - k + (lick - 0.36) * 1.9 * Math.min(1.25, 0.12 + k)) * 0.6
    }
  }
  above(ctx, f, -0.05, rgba(g.rgb, 0.3 * Math.min(1, up * 3)))
  above(ctx, f, 0, rgba(mix(g.rgb, WHITE, 0.3), Math.min(1, up * 3)))
  above(ctx, f, 0.045, rgba(mix(ink, g.rgb, 0.5), 0.98))
  above(ctx, f, 0.12, rgba(mix(ink, g.rgb, 0.2), 0.98))
  above(ctx, f, 0.24, rgba([3, 4, 9], 0.98))
  // Cold sparks drift up out of it.
  for (let i = 0; i < 46; i++) {
    const life = 700 + 800 * hash(g.seed + i * 2.9)
    const q = (t - 90 - 620 * hash(g.seed + i * 4.1)) / life
    if (q <= 0 || q >= 1) continue
    const x = home.x + home.width * hash(g.seed + i * 6.7) + Math.sin(q * 5 + i) * u * 0.02
    const y = home.y + u * (0.98 - 0.75 * q * (0.5 + 0.6 * hash(g.seed + i * 8.3)))
    const [w, h] = [u * 0.0018 * (1 + (i % 3)), u * (0.007 + 0.013 * hash(i + g.seed)) * (1 - q)]
    fill(ctx, [[x, y - h], [x + w, y], [x, y + h], [x - w, y]], rgba(i % 4 ? lip : WHITE, Math.min(1, (1 - q) * 2) * Math.min(1, up * 2)))
  }
  return true
}

/* ------------------------------------------------------------------- great wave */

/** The wave stands over the screen and breaks (lib/sfx.ts, waveCue). */
export const BREAKS_AT = 560

/** The brush's path: in along the foot of the screen from the tomato's side, up the far side, over and round into its curl. */
function wavePath(g: Geo): P[] {
  const home = here(g)
  const u = home.height
  const at = (x: number, y: number): P => [home.x + home.width * (g.dir < 0 ? 1 - x : x), home.y + u * y]
  const keys = [at(-0.12, 0.98), at(0.12, 0.9), at(0.34, 0.86), at(0.56, 0.78), at(0.74, 0.6), at(0.82, 0.38), at(0.75, 0.19), at(0.61, 0.15), at(0.5, 0.25), at(0.5, 0.38), at(0.585, 0.42), at(0.62, 0.35)]
  const out: P[] = []
  for (let i = 0; i + 1 < keys.length; i++) {
    const [a, b, c, d] = [keys[Math.max(0, i - 1)], keys[i], keys[i + 1], keys[Math.min(keys.length - 1, i + 2)]]
    for (let k = 0; k < 14; k++) {
      const f = k / 14
      const by = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * f + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * f * f + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * f * f * f)
      out.push([by(0), by(1)])
    }
  }
  out.push(keys[keys.length - 1])
  return out
}
const paths = new WeakMap<Geo, P[]>()

/** One stroke of water laid across the screen, in bands as a brush leaves them, that curls over and breaks into foam. */
const water: Draw = (ctx, t, g) => {
  if (t >= 1700) return false
  const home = here(g)
  const u = home.height
  veil(ctx, g, 0.55 * easeOut(part(t, 0, 90)) * (1 - easeIn(part(t, 900, 1500), 1.3)))
  if (t < HIT) return true
  let path = paths.get(g)
  if (!path) paths.set(g, (path = wavePath(g)))
  const n = path.length - 1
  const head = easeOut(part(t, HIT, BREAKS_AT), 1.9) * n
  const tail = easeIn(part(t, 720, 1420), 1.6) * n
  const inkColour = mix([6, 16, 44], g.rgb, 0.16)
  const lip = foam(g.rgb)
  // Broad where it rises, a point at both ends.
  const half = (i: number) => {
    const s = i / n
    return u * 0.17 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + s * 0.9)), 0.75) * Math.sqrt(Math.min(1, Math.max(0, head - i) / 11)) * Math.min(1, Math.max(0, i - tail) / 14)
  }
  const side = (i: number, k: number): P => {
    const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(n, i + 1)]]
    const d = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]))
    const w = half(i) * k
    return [path[i][0] + ((b[1] - a[1]) / d) * w * -g.dir, path[i][1] - ((b[0] - a[0]) / d) * w * -g.dir]
  }
  const [i0, i1] = [Math.max(0, Math.floor(tail)), Math.min(n, Math.ceil(head))]
  if (i1 - i0 > 2) {
    /** A band of the stroke from `a` to `b` across it (-1 its outside, 1 the inside of the curl), between two shares of its length. */
    const band = (a: number, b: number, from: number, to: number, colour: string, ripple = 0) => {
      const [f, e] = [Math.max(i0, Math.round(n * from)), Math.min(i1, Math.round(n * to))]
      if (e - f < 2) return
      const [one, two]: [P[], P[]] = [[], []]
      for (let i = f; i <= e; i++) {
        const taper = Math.min(1, (i - f) / 10, (e - i) / 10)
        const wob = ripple * Math.sin(i * 0.55 + t / 90 + a * 9)
        const m = (a + b) / 2
        one.push(side(i, m + (a - m) * taper + wob))
        two.push(side(i, m + (b - m) * taper + wob))
      }
      fill(ctx, [...one, ...two.reverse()], colour)
    }
    band(-1.06, 1.06, 0, 1, rgba(inkColour, 0.97))
    band(-0.96, 0.62, 0, 1, rgba(mix(g.rgb, inkColour, 0.5), 1))
    band(-0.9, 0.2, 0.03, 0.98, rgba(g.rgb, 1))
    band(-0.8, -0.28, 0.08, 0.95, rgba(mix(g.rgb, WHITE, 0.4), 1))
    // The dry lines of the brush.
    for (let k = 0; k < 11; k++) {
      const a = -0.86 + k * 0.165 + 0.05 * hash(k * 3.3)
      const from = 0.02 + 0.4 * hash(g.seed + k * 5.7)
      band(a, a + 0.035 + 0.03 * hash(k * 9), from, from + 0.35 + 0.35 * hash(g.seed + k * 2.1), rgba(k % 3 === 1 ? inkColour : lip, k % 3 === 1 ? 0.55 : 0.95), 0.012)
    }
    band(-1.02, -0.9, 0.05, 1, rgba(WHITE, 1))
  }
  // Foam: white rounds with a dark line behind them, gathering along the crest, thrown forward as it breaks.
  const drops: [number, number, number, number][] = []
  for (let i = 0; i < 118; i++) {
    const s = 0.4 + 0.6 * Math.pow(hash(g.seed + i * 3.9), 0.7)
    const k = Math.round(s * n)
    if (k > head || k < tail) continue
    const [x, y] = side(k, -1 - 0.1 * hash(i * 1.9))
    const q = part(t, BREAKS_AT - 60 + 90 * hash(i * 6.1), 1250 + 260 * hash(i * 2.7))
    const swell = Math.min(1, (head - k) / 8)
    const r = u * (0.008 + 0.024 * Math.pow(hash(g.seed + i * 7.3), 2)) * swell * (1 - easeIn(q, 2.2))
    const fly = easeOut(q, 1.7)
    const angle = -Math.PI / 2 - g.dir * (0.4 + 1.3 * hash(i * 4.7))
    const thrown = 0.1 + 0.34 * hash(i * 8.9)
    drops.push([x + Math.cos(angle) * u * thrown * fly, y + Math.sin(angle) * u * thrown * 0.7 * fly + u * 0.4 * q * q, r, i])
  }
  const round = (grow: number, colour: string, dx = 0, dy = 0) => {
    ctx.beginPath()
    for (const [x, y, r] of drops) {
      if (r <= 0.4 || r + grow <= 0) continue
      ctx.moveTo(x + dx + r + grow, y + dy)
      ctx.arc(x + dx, y + dy, r + grow, 0, Math.PI * 2)
    }
    ctx.fillStyle = colour
    ctx.fill()
  }
  round(u * 0.0038, rgba(inkColour, 0.95))
  round(0, rgba(mix(lip, g.rgb, 0.2), 1))
  round(-u * 0.0022, rgba(WHITE, 1), -g.dir * u * 0.0016, -u * 0.0022)
  return true
}

/* ---------------------------------------------------------------------- domain */

/** The other space has closed round the tomato, and when it breaks (lib/sfx.ts, domainCue). */
export const CLOSED = 300
export const FALLS = 1250

/** Another space opens out of the tomato over everything: a still floor under a ringed sky. Then it cracks and falls away. */
const domain: Draw = (ctx, t, g) => {
  if (t >= 2250) return false
  const home = here(g)
  const u = home.height
  const lip = foam(g.rgb)
  const deep = mix([10, 6, 28], g.rgb, 0.05)
  const glow = mix([58, 30, 104], g.rgb, 0.16)
  const [mx, my] = [home.x + home.width / 2, home.y + u * 0.5]
  const floor = home.y + u * 0.69
  const inside = (still: number) => {
    const sky = ctx.createLinearGradient(0, home.y, 0, floor)
    sky.addColorStop(0, rgba(mix(deep, [0, 0, 0], 0.3), 0.98))
    sky.addColorStop(0.45, rgba(mix(deep, glow, 0.45), 0.98))
    sky.addColorStop(1, rgba(glow, 0.98))
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, g.W, floor)
    ctx.fillStyle = rgba(mix(deep, [0, 0, 0], 0.55), 0.98)
    ctx.fillRect(0, floor, g.W, g.H - floor)
    // A black sun behind the words, its light licking out from round it.
    const sun = u * 0.235 * (0.8 + 0.2 * still)
    for (const [grow, colour, a] of [[0.075, g.rgb, 0.22], [0.045, g.rgb, 0.5], [0.02, lip, 0.95]] as const) {
      ctx.beginPath()
      for (let i = 0; i <= 96; i++) {
        const angle = (i / 96) * Math.PI * 2
        const flare = tongues(Math.cos(angle) * 2.6 + 7 + grow * 20, Math.sin(angle) * 2.6 + 7 - t / 900)
        const r = sun + u * grow * still * (0.35 + 1.5 * flare)
        i ? ctx.lineTo(mx + Math.cos(angle) * r, my + Math.sin(angle) * r) : ctx.moveTo(mx + Math.cos(angle) * r, my + Math.sin(angle) * r)
      }
      ctx.fillStyle = rgba(colour, a * still)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(mx, my, sun, 0, Math.PI * 2)
    ctx.fillStyle = rgba([4, 3, 10], still)
    ctx.fill()
    // Rings in the sky, each turning its own way, with gaps and marks.
    for (let k = 0; k < 5; k++) {
      const r = u * (0.35 + 0.11 * k) * (0.86 + 0.14 * still)
      const turn = (k % 2 ? -1 : 1) * (t / (2600 + 700 * k)) + k
      ctx.lineWidth = k === 1 ? u * 0.007 : u * 0.0022
      ctx.strokeStyle = rgba(k === 1 ? g.rgb : lip, (k === 1 ? 0.95 : 0.6) * still)
      ctx.beginPath()
      const pieces = 3 + k
      for (let i = 0; i < pieces; i++) {
        const a = turn + (i / pieces) * Math.PI * 2
        ctx.moveTo(mx + Math.cos(a) * r, my + Math.sin(a) * r)
        ctx.arc(mx, my, r, a, a + ((Math.PI * 2) / pieces) * (0.72 + 0.2 * hash(k * 3 + i)))
      }
      ctx.stroke()
      if (k % 2) continue
      ctx.beginPath()
      for (let i = 0; i < 36 + 12 * k; i++) {
        const a = -turn + (i / (36 + 12 * k)) * Math.PI * 2
        const long = u * (i % 6 ? 0.008 : 0.02)
        ctx.moveTo(mx + Math.cos(a) * (r + u * 0.008), my + Math.sin(a) * (r + u * 0.008))
        ctx.lineTo(mx + Math.cos(a) * (r + u * 0.008 + long), my + Math.sin(a) * (r + u * 0.008 + long))
      }
      ctx.stroke()
    }
    // The floor: black water, with the rings lying in it in broken strokes.
    ctx.fillStyle = rgba(mix(deep, [0, 0, 0], 0.55), 0.98)
    ctx.fillRect(0, floor, g.W, g.H - floor)
    ctx.fillStyle = rgba(lip, 0.9 * still)
    ctx.fillRect(0, floor - u * 0.0015, g.W, u * 0.003)
    for (let i = 0; i < 34; i++) {
      const q = Math.pow(hash(i * 3.7 + 2), 1.6)
      const y = floor + u * (0.008 + 0.29 * q)
      const long = u * (0.05 + 0.34 * hash(i * 5.9)) * (0.4 + q)
      const x = mx + (hash(i * 8.3) - 0.5) * u * (0.9 + 1.3 * q) + Math.sin(t / 400 + i) * u * 0.006
      ctx.fillStyle = rgba(i % 3 ? g.rgb : lip, (0.5 - 0.3 * q) * still)
      ctx.fillRect(x - long / 2, y, long, Math.max(1.5, u * 0.0035 * (0.5 + q)))
    }
    // Dust that hangs in the air.
    for (let i = 0; i < 70; i++) {
      const size = u * (0.0012 + 0.003 * hash(i * 2.3))
      ctx.fillStyle = rgba(i % 5 ? lip : WHITE, 0.75 * hash(i * 7.1) * still)
      ctx.fillRect(home.x + home.width * hash(i * 4.4 + 1), home.y + u * 0.68 * hash(i * 6.2 + 5) - (t / 1000) * u * 0.02 * hash(i), size, size)
    }
  }
  const still = easeOut(part(t, 160, 520), 2)
  if (t < FALLS) {
    const r = g.reach * easeIn(part(t, HIT * 0.4, CLOSED), 1.7) + (t > HIT * 0.4 ? 8 : 0)
    ctx.save()
    if (t < CLOSED) {
      ctx.beginPath()
      ctx.arc(g.ox, g.oy, r, 0, Math.PI * 2)
      ctx.clip()
    }
    inside(still)
    ctx.restore()
    if (t < CLOSED) {
      for (const [w, colour, a] of [[0.05, g.rgb, 0.5], [0.018, lip, 0.9], [0.007, WHITE, 1]] as const) {
        ctx.beginPath()
        ctx.arc(g.ox, g.oy, r, 0, Math.PI * 2)
        ctx.lineWidth = u * w * (0.4 + r / g.reach)
        ctx.strokeStyle = rgba(colour, a)
        ctx.stroke()
      }
    }
    const run = part(t, FALLS - 300, FALLS - 20)
    if (run > 0) {
      ctx.lineWidth = u * 0.0026
      for (const s of shardsOf(g)) {
        if (run * 1.05 < s.near) continue
        ctx.strokeStyle = rgba(WHITE, 0.9 * Math.min(1, (run * 1.05 - s.near) * 6))
        trace(ctx, s.points, 0, 0)
        ctx.stroke()
      }
    }
    return true
  }
  // It falls: pieces of that sky, lit along their edges.
  let alive = false
  for (const s of shardsOf(g)) {
    const from = FALLS + s.near * 150
    const q = part(t, from, from + 520 + 260 * s.luck)
    if (q >= 1) continue
    alive = true
    const flung = u * (0.03 + 0.14 * s.luck) * easeOut(q, 2)
    ctx.save()
    ctx.translate(s.x + s.dx * flung, s.y + s.dy * flung + u * 0.75 * q * q)
    ctx.rotate((s.luck - 0.5) * 1.6 * q)
    ctx.scale(1 - 0.35 * q, (1 - 0.35 * q) * Math.cos(q * 1.2 * s.luck))
    trace(ctx, s.points, s.x, s.y)
    ctx.fillStyle = rgba(s.y > floor ? mix(deep, [0, 0, 0], 0.55) : mix(deep, glow, 0.25 + 0.75 * s.luck), 0.97 * Math.pow(1 - q, 0.8))
    ctx.fill()
    ctx.strokeStyle = rgba(s.luck > 0.6 ? WHITE : lip, 0.9 * (1 - q))
    ctx.lineWidth = u * 0.0024
    ctx.stroke()
    ctx.restore()
  }
  return alive
}

export type AnimeStyle = Extract<ImpactStyle, 'lightning' | 'fire' | 'water' | 'shadow' | 'domain'>
export const ANIME: Record<AnimeStyle, Draw> = { lightning, fire, water, shadow, domain }
/** Each from its start to the last of it gone, and when its hit lands: the jolt, and the words with it. */
export const ANIME_LENGTH: Record<AnimeStyle, number> = { lightning: 1050, fire: 1500, water: 1700, shadow: 1900, domain: 2250 }
export const ANIME_HIT: Record<AnimeStyle, number> = { lightning: CRACK, fire: 250, water: 380, shadow: 200, domain: CLOSED }
