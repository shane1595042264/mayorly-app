import { STRIKES, type Rect, type Strike } from '../../../shared/impact'
import { easeIn, easeOut, fill, foam, hash, mix, night, part, pose, rgba, speedLines, veil, WHITE, type Draw, type Geo, type P } from './impactDraw'
import { CRACK, onFrame, planOf, type Channel, type Contact, type Plan, type Run } from './strike'

// Lightning as it is drawn (MAYOR-110, 114): what hud/strike.ts has grown, in flat tones with hard edges. The screen goes
// dark, the leader feels its way down, dim; it touches, and all of it lights up; then the current runs on through what it
// hit, comes down again a few times, thinner, and cools into beads. The whole screen flashes once and never again: what
// comes after lights only the bolt, since a screen that flashes several times a second is a danger to some.
//
// Two canvases draw one strike: `lightning` behind the words, `current` a small one over them, for what goes from letter
// to letter. Speed: all channels of one tone are one path and one fill, so a strike of forty branches costs what one does.

type Ctx = CanvasRenderingContext2D

export const LIGHTNING_MS = 1100

const plans = new WeakMap<Geo, Plan>()
/** The strike of this moment on this screen: grown once, at the first frame. */
export function strikeOf(g: Geo): Plan {
  let plan = plans.get(g)
  if (!plan) plans.set(g, (plan = planOf(strikeFor(g), skyOf(g))))
  return plan
}

const own = (g: Geo) => Math.abs(g.home.x) < 1 && Math.abs(g.home.y) < 1 && Math.abs(g.home.width - g.W) < 1
/** Another screen has a bolt of its own, from the same storm. */
export function strikeFor(g: Geo): Strike {
  const s = g.strike ?? { kind: STRIKES[Math.floor(hash(g.seed) * STRIKES.length)], seed: 1 + Math.floor(hash(g.seed + 1) * 2 ** 31), from: 0.05 + 0.9 * hash(g.seed + 2) }
  if (own(g)) return s
  const k = hash(g.home.x * 0.013 + g.home.y * 0.0071 + s.seed * 1e-6)
  return { kind: STRIKES[Math.floor(k * STRIKES.length)], seed: s.seed ^ Math.floor(k * 2 ** 30), from: 0.05 + 0.9 * hash(k * 77) }
}
const skyOf = (g: Geo) => ({
  home: { x: 0, y: 0, width: g.W, height: g.H },
  letters: own(g) ? (g.letters ?? []) : [],
  pointer: g.pointer ?? null,
  frames: g.frames ?? [],
  tomato: own(g) ? ([g.ox, g.oy] as P) : null,
})

/** How bright a channel is at `t`: 1 as current goes through, falling away after. */
function glow(c: { beats: readonly { at: number; power: number }[]; fades: number }, t: number): number {
  let most = 0
  for (const b of c.beats) if (t >= b.at) most = Math.max(most, b.power * Math.exp(-(t - b.at) / c.fades))
  return most
}

interface Shape { points: P[]; width: number[]; head: number }

/** A channel as it stands at `t`: its corners shaken a little at each pose, the way between them jagged, as far as its tip has got. */
function shapeOf(c: Channel, t: number, u: number): Shape {
  const n = c.luck * 0.37 + (pose(t, 50) % 5) * 13.1
  const points: P[] = []
  const width: number[] = []
  const last = c.path.length - 1
  const grown = t >= c.there ? 1 : Math.max(0, (t - c.born) / Math.max(1, c.there - c.born))
  // By whole steps, as a leader goes.
  const upto = grown >= 1 ? last : Math.ceil(grown * last)
  for (let i = 0; i < upto; i++) {
    const [a, b] = [c.path[i], c.path[i + 1]]
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const long = Math.max(0.01, Math.hypot(dx, dy))
    const pieces = Math.min(6, Math.max(1, Math.round(long / (u * 0.0115))))
    for (let k = 0; k < pieces; k++) {
      const f = k / pieces
      const h = hash(n + i * 7.31 + k * 2.17) - 0.5
      const off = (k ? Math.min(u * 0.011, long * 0.3) : i ? u * 0.0034 : 0) * h * 2
      points.push([a[0] + dx * f - (dy / long) * off, a[1] + dy * f + (dx / long) * off])
      const s = (i + f) / Math.max(1, last)
      const taper = c.shape === 'fork' ? Math.pow(1 - s, 0.75) : c.shape === 'arc' ? 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.12 + 0.76 * s)) : 1 - 0.32 * s
      width.push(c.wide * taper * (0.55 + 0.9 * hash(n * 0.7 + i * 3.7 + k * 9.1)))
    }
  }
  points.push(c.path[upto])
  width.push(c.shape === 'fork' || upto < last ? 0 : c.wide * 0.5)
  return { points, width, head: points.length - 1 }
}

/** Its outline into the path being made: out along one side and back along the other. */
function lay(ctx: Ctx, s: Shape, from: number, to: number, fat: number, pointed = false) {
  if (to - from < 1) return
  const back: P[] = []
  for (let i = from; i <= to; i++) {
    const [p, q, r] = [s.points[Math.max(0, i - 1)], s.points[i], s.points[Math.min(s.points.length - 1, i + 1)]]
    const d = Math.max(0.5, Math.hypot(r[0] - p[0], r[1] - p[1]))
    const w = pointed && (i === from || i === to) ? 0 : s.width[i] * fat
    const [nx, ny] = [(-(r[1] - p[1]) / d) * w, ((r[0] - p[0]) / d) * w]
    if (i === from) ctx.moveTo(q[0] + nx, q[1] + ny)
    else ctx.lineTo(q[0] + nx, q[1] + ny)
    back.push([q[0] - nx, q[1] - ny])
  }
  for (let i = back.length - 1; i >= 0; i--) ctx.lineTo(back[i][0], back[i][1])
  ctx.closePath()
}

/** Every shape in one path, `fat` times as wide as it is; one that has nearly cooled is a row of beads. */
function paint(ctx: Ctx, all: readonly { s: Shape; k: number; beads: number; luck: number }[], fat: number, colour: string, least = 0) {
  ctx.beginPath()
  for (const { s, k, beads, luck } of all) {
    if (k <= least) continue
    if (beads >= 1) lay(ctx, s, 0, s.head, fat * k)
    else for (let i = 0; i < s.head; i++) if (hash(luck + i * 3.3) < 0.08 + 0.9 * beads) lay(ctx, s, i, Math.min(s.head, i + 2 + (i % 3)), fat * k, true)
  }
  ctx.fillStyle = colour
  ctx.fill()
}

/** Current round a frame: a piece of it runs from the hit both ways, and small arcs stand where it has just been. */
function runShapes(run: Run, t: number, u: number): { s: Shape; k: number; beads: number; luck: number }[] {
  const gone = (t - run.at) * run.speed
  if (gone <= 0) return []
  const [head, tail] = [Math.min(run.upto, gone), Math.max(0, gone - run.long)]
  const n = run.luck + (pose(t, 42) % 6) * 17.3
  const into = run.inward ? -1 : 1
  const out: { s: Shape; k: number; beads: number; luck: number }[] = []
  for (const side of [1, -1]) {
    const at = (d: number, off: number): P => {
      const { p, out: o } = onFrame(run.rect, run.from + side * d)
      return [p[0] + o[0] * off * into, p[1] + o[1] * off * into]
    }
    if (tail < head - 1) {
      const step = u * 0.0125
      const many = Math.max(2, Math.min(70, Math.ceil((head - tail) / step)))
      const s: Shape = { points: [], width: [], head: many }
      for (let i = 0; i <= many; i++) {
        const d = tail + ((head - tail) * i) / many
        s.points.push(at(d, u * (0.003 + 0.013 * Math.pow(hash(n + side * 3 + i * 5.7), 2))))
        s.width.push(u * 0.0052 * Math.pow(i / many, 0.7) * (0.5 + 0.9 * hash(n + i * 2.9)) * (i === many ? 0.4 : 1))
      }
      out.push({ s, k: 1, beads: 1, luck: run.luck })
    }
    // Prongs that stand up off it where it has passed.
    for (let d = u * 0.05; d < Math.min(head, run.upto); d += u * 0.07) {
      const age = t - run.at - d / run.speed
      const h = hash(run.luck + side * 11 + d)
      if (age < 0 || age > 90 + 150 * h || h < 0.3) continue
      const long = u * (0.016 + 0.05 * hash(n + d * 1.7))
      const lean = (hash(n + d * 0.9) - 0.5) * long
      const [a, b, c] = [at(d, 0), at(d + lean * 0.7, long * 0.5), at(d + lean, long)]
      out.push({ s: { points: [a, b, c], width: [u * 0.0032, u * 0.002, 0], head: 2 }, k: 1, beads: 1, luck: 0 })
    }
  }
  return out
}

/** Sparks from where it hit: out, down, and once off the ground. */
function sparks(ctx: Ctx, c: Contact, t: number, u: number, floor: number, lip: string, white: string) {
  const many = Math.round((c.on === 'letter' ? 13 : 9) * (0.5 + c.power))
  const at = (k: number, ms: number): P => {
    const q = ms / 1000
    const way = -Math.PI / 2 + (hash(c.luck + k * 5.9) - 0.5) * (c.on === 'edge' && c.y > floor - 4 ? 2.4 : 5.6)
    const fast = u * (0.25 + 0.85 * hash(c.luck + k * 8.1)) * (0.6 + 0.5 * c.power)
    const [vx, vy] = [Math.cos(way) * fast, Math.sin(way) * fast]
    const pull = u * 2.7
    const y = c.y + vy * q + (pull * q * q) / 2
    const x = c.x + vx * q
    if (y <= floor || c.y > floor - 2) return [x, Math.min(y, floor)]
    // When it met the ground, and what is left of its fall goes up again.
    const tc = (-vy + Math.sqrt(Math.max(0, vy * vy + 2 * pull * (floor - c.y)))) / pull
    const [up, since] = [-0.42 * (vy + pull * tc), q - tc]
    return [x, Math.min(floor, floor + up * since + (pull * since * since) / 2)]
  }
  for (const [colour, odd] of [[lip, 0], [white, 1]] as const) {
    ctx.beginPath()
    for (let k = 0; k < many; k++) {
      if ((k % 3 === 0 ? 1 : 0) !== odd) continue
      const life = 240 + 420 * hash(c.luck + k * 2.3)
      const age = t - c.at
      if (age < 0 || age >= life) continue
      const [p, q] = [at(k, Math.max(0, age - 26)), at(k, age)]
      const d = Math.max(0.5, Math.hypot(q[0] - p[0], q[1] - p[1]))
      const w = u * 0.0026 * (1 - age / life)
      const [nx, ny] = [(-(q[1] - p[1]) / d) * w, ((q[0] - p[0]) / d) * w]
      ctx.moveTo(p[0], p[1])
      ctx.lineTo(q[0] + nx, q[1] + ny)
      ctx.lineTo(q[0] + ((q[0] - p[0]) / d) * w * 2, q[1] + ((q[1] - p[1]) / d) * w * 2)
      ctx.lineTo(q[0] - nx, q[1] - ny)
      ctx.closePath()
    }
    ctx.fillStyle = colour
    ctx.fill()
  }
}

/** The hit itself for two drawings: a ragged star, and small arcs that feel about it for a while. */
function burst(ctx: Ctx, c: Contact, t: number, u: number, colour: string, white: string) {
  const age = t - c.at
  if (age < 0) return
  if (age < 80) {
    const n = pose(age, 40)
    const size = u * (0.036 + 0.04 * c.power) * (n ? 0.72 : 1)
    for (const [k, tone] of [[1, colour], [0.52, white]] as const) {
      const points: P[] = []
      const many = 9 + (c.luck % 5)
      for (let i = 0; i < many * 2; i++) {
        const a = ((i + 0.6 * (hash(c.luck + i * 3.1 + n * 7) - 0.5)) / (many * 2)) * Math.PI * 2 + c.luck
        const r = size * k * (i % 2 ? 0.26 : 0.55 + 0.75 * hash(c.luck + i * 1.7 + n * 5))
        points.push([c.x + Math.cos(a) * r, c.y + Math.sin(a) * r])
      }
      fill(ctx, points, tone)
    }
  }
}
function feelers(c: Contact, t: number, u: number): { s: Shape; k: number; beads: number; luck: number }[] {
  const age = t - c.at
  const till = 170 + 210 * c.power
  if (age < 30 || age > till) return []
  const n = c.luck + pose(age, 48) * 9.7
  return [0, 1, 2, 3].flatMap((i) => {
    if (hash(n + i * 4.1) < 0.25 + (0.5 * age) / till) return []
    const a = hash(n + i * 2.3) * Math.PI * 2
    const long = u * (0.03 + 0.06 * hash(n + i * 6.1)) * (0.6 + 0.5 * c.power)
    const points: P[] = [[c.x, c.y]]
    for (let k = 1; k <= 4; k++) {
      const turn = a + (hash(n + i * 11 + k * 3.7) - 0.5) * 1.7
      const p = points[k - 1]
      points.push([p[0] + (Math.cos(turn) * long) / 4, p[1] + (Math.sin(turn) * long) / 4])
    }
    return [{ s: { points, width: [u * 0.0026, u * 0.0034, u * 0.0026, u * 0.0018, 0], head: 4 }, k: 1, beads: 1, luck: 0 }]
  })
}

export const lightning: Draw = (ctx, t, g) => {
  if (t >= LIGHTNING_MS) return false
  const u = g.H
  const plan = strikeOf(g)
  const lip = foam(g.rgb)
  const ink = night(g.rgb)
  const goes = 1 - easeIn(part(t, 720, 1080), 1.6)
  veil(ctx, g, 0.88 * easeOut(part(t, 0, 60)) * (1 - easeIn(part(t, 430, 1060), 1.4)))

  // What there is of it now: dim before the hit, bright as the current goes through, beads at the end.
  const shapes = plan.channels.flatMap((c) => {
    if (t < c.born) return []
    const l = t < c.lit ? 0.3 : glow(c, t) * goes
    if (t >= c.lit && l < 0.045) return []
    const k = t < c.lit ? 0.3 : 0.24 + 0.82 * l
    return [{ c, s: shapeOf(c, t, u), k, l, beads: t < c.lit ? 1 : Math.min(1, l / 0.24), luck: c.luck }]
  })
  const since = t - CRACK
  // The one flash: the screen in the bolt's light and the bolt cut out of it.
  if (since >= 0 && since < 45) {
    ctx.fillStyle = rgba(mix(g.rgb, WHITE, 0.72), 0.7)
    ctx.fillRect(0, 0, g.W, g.H)
    const hit = plan.contacts.find((c) => c.at >= CRACK - 1) ?? { x: g.W / 2, y: g.H / 2 }
    speedLines(ctx, { ...g, home: { x: 0, y: 0, width: g.W, height: g.H } }, hit.x, hit.y, 84, g.seed, 0.85, ink)
    const whole = shapes.map((x) => ({ ...x, k: x.c.shape === 'trunk' ? 1.05 : 1, beads: 1 }))
    paint(ctx, whole, 2, rgba(ink, 0.95))
    paint(ctx, whole, 0.8, rgba(WHITE, 1))
    for (const c of plan.contacts) if (Math.abs(c.at - CRACK) < 30) burst(ctx, { ...c, at: CRACK }, t, u, rgba(ink, 0.95), rgba(WHITE, 1))
    return true
  }
  const hit = plan.contacts.find((c) => c.at >= CRACK - 1)
  if (hit && since >= 45 && since < 100) speedLines(ctx, { ...g, home: { x: 0, y: 0, width: g.W, height: g.H } }, hit.x, hit.y, 84, g.seed + 5, 0.5 * (1 - part(since, 45, 100)) + 0.12, lip)

  // What the eye keeps of the first one.
  const kept = part(t, CRACK + 45, 640)
  if (since >= 45 && kept < 1) {
    const first = plan.channels.filter((c) => c.lit <= CRACK && (c.shape === 'trunk' || c.wide > u * 0.004)).map((c) => ({ s: shapeOf(c, c.lit, u), k: 1, beads: 1, luck: c.luck }))
    paint(ctx, first, 1.5 - 0.5 * kept, rgba(mix(g.rgb, ink, 0.4), 0.42 * Math.pow(1 - kept, 1.2)))
  }

  const more = [...plan.runs.flatMap((r) => runShapes(r, t, u)), ...plan.contacts.flatMap((c) => (c.on === 'letter' ? [] : feelers(c, t, u)))]
  // A soft light round the strongest, in two steps and no blur.
  const strong = shapes.filter((x) => x.c.shape !== 'fork' && t >= x.c.lit && x.l > 0.12)
  paint(ctx, strong, 5.6, rgba(g.rgb, 0.1))
  paint(ctx, strong, 3.3, rgba(g.rgb, 0.18))
  const all = [...shapes, ...more]
  paint(ctx, all, 1.75, rgba(g.rgb, goes))
  paint(ctx, all, 1.15, rgba(lip, goes))
  paint(ctx, all, 0.62, rgba(WHITE, goes), 0.27)
  // The tips of a leader on its way down are its brightest.
  if (t < CRACK + 200) {
    const tips = shapes.filter((x) => t < x.c.there && t < x.c.lit)
    for (const { c, s } of tips) {
      const [x, y] = s.points[s.head]
      const size = u * (c.shape === 'trunk' ? 0.0075 : 0.0036)
      fill(ctx, [[x, y - size * 1.5], [x + size, y], [x, y + size * 1.5], [x - size, y]], rgba(WHITE, 1))
    }
  }
  for (const c of plan.contacts) {
    if (c.on !== 'letter') burst(ctx, c, t, u, rgba(g.rgb, 1), rgba(WHITE, 1))
    sparks(ctx, c, t, u, g.H, rgba(lip, goes), rgba(WHITE, goes))
  }
  return true
}

/** The part of the page the current over the words needs: them, and room round them for it. */
export function currentBox(g: Geo): Rect | null {
  const l = g.letters ?? []
  if (!l.length || !own(g)) return null
  const room = g.H * 0.075
  const [x, y] = [Math.min(...l.map((r) => r.x)) - room, Math.min(...l.map((r) => r.y)) - room]
  return { x: Math.floor(x), y: Math.floor(y), width: Math.ceil(Math.max(...l.map((r) => r.x + r.width)) + room - x), height: Math.ceil(Math.max(...l.map((r) => r.y + r.height)) + room - y) }
}

/** Over the words: the current from letter to letter, what crawls over each for a while after, and the hits on them. */
export const current: Draw = (ctx, t, g) => {
  const plan = strikeOf(g)
  const letters = g.letters ?? []
  if (t >= LIGHTNING_MS || !letters.length) return false
  if (t >= CRACK && t < CRACK + 45) return true
  const u = g.H
  const lip = foam(g.rgb)
  const out: { s: Shape; k: number; beads: number; luck: number }[] = []
  /** Between two places, bent at two more, another way at each pose. */
  const thread = (a: P, b: P, n: number, wide: number) => {
    const d = Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]))
    const [nx, ny] = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d]
    const many = Math.min(9, Math.max(3, Math.round(d / (u * 0.012))))
    const s: Shape = { points: [], width: [], head: many }
    for (let i = 0; i <= many; i++) {
      const f = i / many
      const off = i && i < many ? (hash(n + i * 4.3) - 0.5) * Math.min(d * 0.55, u * 0.03) : 0
      s.points.push([a[0] + (b[0] - a[0]) * f + nx * off, a[1] + (b[1] - a[1]) * f + ny * off])
      s.width.push(wide * (i && i < many ? 0.6 + 0.8 * hash(n + i * 7.7) : 0.25))
    }
    out.push({ s, k: 1, beads: 1, luck: 0 })
  }
  const spot = (i: number, n: number): P => {
    const l = letters[i]
    // On the letter's own box where its ink is: the line's height has room above and below.
    return [l.x + l.width * (0.12 + 0.76 * hash(n)), l.y + l.height * (0.2 + 0.62 * hash(n + 3.3))]
  }
  for (let i = 0; i < letters.length; i++) {
    const z = plan.zaps[i]
    const age = t - z
    const stays = 110 + 190 * hash(plan.force * 91 + i * 3.7)
    const n = i * 17.3 + pose(t, 46) * 5.9 + plan.force * 100
    if (age >= -12 && age < stays) {
      thread(spot(i, n), spot(i, n + 9), n + 1, u * 0.0026)
      const next = i + 1 < letters.length && Math.abs(plan.zaps[i + 1] - z) < 90 ? i + 1 : -1
      if (next > 0 && Math.abs(letters[next].y - letters[i].y) < letters[i].height * 0.6) thread(spot(i, n + 21), spot(next, n + 33), n + 2, u * 0.0036)
    } else if (age >= stays && t < 860 && hash(n * 1.31) < 0.1 * (1 - part(t, 380, 860))) {
      // Now and then one that has not let go of it yet.
      const j = Math.min(letters.length - 1, i + 1 + Math.floor(3 * hash(n)))
      if (Math.abs(letters[j].y - letters[i].y) < letters[i].height * 0.6) thread(spot(i, n + 5), spot(j, n + 7), n + 4, u * 0.0022)
    }
  }
  for (const c of plan.contacts) if (c.on === 'letter') out.push(...feelers(c, t, u))
  const goes = 1 - easeIn(part(t, 720, 1080), 1.6)
  paint(ctx, out, 2.3, rgba(g.rgb, 0.9 * goes))
  paint(ctx, out, 0.95, rgba(WHITE, goes))
  for (const c of plan.contacts) if (c.on === 'letter') burst(ctx, c, t, u, rgba(g.rgb, 1), rgba(mix(lip, WHITE, 0.6), 1))
  return true
}
