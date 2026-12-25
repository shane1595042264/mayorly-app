import type { Rect, Strike } from '../../../shared/impact'

// Lightning, grown anew each time (MAYOR-114). What grows is a stepped leader, as in the sky: it leaves the top of the
// screen, feels its way down in short uneven steps, throws out branches that die in the air or hit an edge, and finds
// something that conducts: a letter of the words, the pointer, a window, the tomato, the ground. Then the current runs:
// from letter to letter, round a frame, on to the next thing. A strike is worked out once, as paths and moments, from
// its seed and from what stands on the screen; hud/lightning.ts draws it, hud/Impact.tsx moves the letters by it, and
// lib/sfx.ts makes its thunder out of the same path. Pure: no clock, no page, no random but the seed.

export type P = [number, number]

/** The first bolt is there: the hit, and thunder. */
export const CRACK = 175

export interface Beat { at: number; power: number }

/** One path the current takes: a trunk, a branch of it, or an arc from thing to thing. */
export interface Channel {
  path: P[]
  /** Half its width at the root. */
  wide: number
  /** When it leaves its root, and when its tip is where it goes. */
  born: number
  there: number
  /** Dim until now, feeling its way; then it carries. */
  lit: number
  /** Each time current goes through it. */
  beats: Beat[]
  /** How fast it cools after each. */
  fades: number
  shape: 'trunk' | 'fork' | 'arc'
  luck: number
}

export type Hit = 'letter' | 'frame' | 'pointer' | 'tomato' | 'edge'
/** Where it touches something: a burst, and sparks that fall. */
export interface Contact { x: number; y: number; at: number; power: number; on: Hit; luck: number }
/** Current round a frame, both ways from where it was hit, `upto` that far. */
export interface Run { rect: Rect; from: number; at: number; speed: number; upto: number; long: number; inward: boolean; luck: number }

export interface Plan {
  channels: Channel[]
  contacts: Contact[]
  runs: Run[]
  /** When the current reaches each letter. */
  zaps: number[]
  /** The letters a bolt itself struck, and when. */
  struck: { letter: number; at: number; power: number }[]
  /** Every time the sky lights up. */
  strokes: Beat[]
  /** The way the hit pushes the screen, and how hard (about 1). */
  push: P
  force: number
}

export interface Sky {
  home: Rect
  letters: readonly Rect[]
  pointer: P | null
  frames: readonly Rect[]
  /** Null on a screen without it. */
  tomato: P | null
}

/** Random numbers of one strike: the same seed, the same row of them. */
export function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const TAU = Math.PI * 2
const wrap = (a: number) => a - TAU * Math.round(a / TAU)
const far = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1])
const between = (r: () => number, a: number, b: number) => a + (b - a) * r()
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
/** Mostly near 0, either way. */
const bell = (r: () => number) => r() + r() + r() - 1.5

export const lengthOf = (path: readonly P[]) => path.reduce((n, p, i) => (i ? n + far(path[i - 1], p) : 0), 0)

/** How rough this one is, and how it throws branches: every strike has a temper of its own. */
interface Temper { rough: number; branchy: number; wind: number; u: number; r: () => number }

/**
 * From `a` to `b` by steps nobody could foretell: mostly short, now and then a long one, each turning a little from the
 * one before and sometimes sharply. Far away it hardly knows where it is going; the nearer, the surer.
 */
export function grow(a: P, b: P, m: Temper, start?: number): P[] {
  const { r, u } = m
  const all = Math.max(1, far(a, b))
  const path: P[] = [a]
  let [x, y] = a
  let way = start ?? Math.atan2(b[1] - y, b[0] - x) + bell(r) * 0.7 * m.rough
  for (let i = 0; i < 90; i++) {
    const left = far([x, y], b)
    if (left < u * 0.034) break
    const near = 1 - Math.min(1, left / all)
    const aim = Math.atan2(b[1] - y, b[0] - x)
    way += wrap(aim - way) * (0.2 + 0.55 * near * near) + bell(r) * 0.62 * m.rough
    if (r() < 0.12) way += (r() < 0.5 ? -1 : 1) * between(r, 0.5, 1.1) * m.rough
    const loose = 1.25 - 0.75 * near
    way = aim + clamp(wrap(way - aim), -loose, loose)
    const step = Math.min(left * 0.72, u * (0.014 + 0.046 * Math.pow(r(), 2)) * (r() < 0.1 ? 2 : 1))
    x += Math.cos(way) * step
    y += Math.sin(way) * step
    path.push([x, y])
  }
  path.push(b)
  return path
}

/** A branch: it leaves the way it was thrown, bends toward the ground, and has no place to go. */
function stray(a: P, way: number, long: number, m: Temper): P[] {
  const { r, u } = m
  const path: P[] = [a]
  let [x, y] = a
  for (let gone = 0; gone < long; ) {
    const step = Math.min(long - gone + 1, u * (0.012 + 0.034 * r()))
    way += wrap(Math.PI / 2 - way) * 0.045 + bell(r) * 0.55 * m.rough + m.wind * 0.02
    x += Math.cos(way) * step
    y += Math.sin(way) * step
    gone += step
    path.push([x, y])
  }
  return path
}

/** A path as far as the screen goes, and where it met the edge. */
function cut(path: P[], box: Rect): { path: P[]; edge: P | null } {
  const inside = ([x, y]: P) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height
  for (let i = 1; i < path.length; i++) {
    if (inside(path[i]) || !inside(path[i - 1])) continue
    let [p, q] = [path[i - 1], path[i]]
    for (let k = 0; k < 12; k++) {
      const mid: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
      if (inside(mid)) p = mid
      else q = mid
    }
    return { path: [...path.slice(0, i), p], edge: p }
  }
  return { path, edge: null }
}

/** How far round a frame a point of its edge is, from the upper left corner to the right. */
export function around(box: Rect, [x, y]: P): number {
  const [w, h] = [box.width, box.height]
  const [dx, dy] = [clamp(x - box.x, 0, w), clamp(y - box.y, 0, h)]
  const sides: [number, number][] = [[dy, dx], [w - dx, w + dy], [h - dy, w + h + (w - dx)], [dx, 2 * w + h + (h - dy)]]
  return sides.reduce((a, b) => (b[0] < a[0] ? b : a))[1]
}

/** The point that far round it, and which way is out. */
export function onFrame(box: Rect, s: number): { p: P; out: P } {
  const [w, h] = [box.width, box.height]
  const all = 2 * (w + h)
  let d = ((s % all) + all) % all
  if (d < w) return { p: [box.x + d, box.y], out: [0, -1] }
  d -= w
  if (d < h) return { p: [box.x + w, box.y + d], out: [1, 0] }
  d -= h
  if (d < w) return { p: [box.x + w - d, box.y + h], out: [0, 1] }
  return { p: [box.x, box.y + h - (d - w)], out: [-1, 0] }
}

export function planOf(strike: Strike, sky: Sky): Plan {
  const r = dice(strike.seed)
  const { home, letters } = sky
  const u = home.height
  const m: Temper = { r, u, rough: between(r, 0.7, 1.35), branchy: between(r, 0.45, 1.3), wind: bell(r) }
  const force = between(r, 0.75, 1.25)
  const thick = u * (0.0065 + 0.005 * force)
  const plan: Plan = { channels: [], contacts: [], runs: [], zaps: letters.map(() => Infinity), struck: [], strokes: [], push: [0, 1], force }
  const top = (f: number): P => [home.x + home.width * clamp(f, 0.02, 0.98), home.y - u * 0.01]
  const floor = home.y + home.height
  const ground = (x: number): P => [clamp(x, home.x + u * 0.03, home.x + home.width - u * 0.03), floor]
  const luck = () => Math.floor(r() * 1e4)
  const inHome = ([x, y]: P) => x >= home.x && x <= home.x + home.width && y >= home.y && y <= floor

  const touch = ([x, y]: P, at: number, power: number, on: Hit) => {
    plan.contacts.push({ x, y, at, power, on, luck: luck() })
    if (on === 'edge') plan.runs.push({ rect: home, from: around(home, [x, y]), at, speed: u * between(r, 0.0022, 0.0042), upto: u * between(r, 0.1, 0.4) * power, long: u * 0.12, inward: true, luck: luck() })
  }

  /** Branches off a path, and theirs off them. They leave as the tip goes by and grow no longer than it does. */
  const branch = (c: Channel, amount: number, depth: number, till: number) => {
    const all = Math.max(1, lengthOf(c.path))
    let [gone, side, had] = [0, r() < 0.5 ? -1 : 1, 0]
    for (let i = 1; i + 1 < c.path.length && plan.channels.length < 46; i++) {
      gone += far(c.path[i - 1], c.path[i])
      const f = gone / all
      if (f < 0.04 || f > 0.9 || r() > amount * (0.42 - 0.25 * f)) continue
      if (r() < 0.62) side = -side
      const [p, q] = [c.path[i - 1], c.path[i]]
      const way = Math.atan2(q[1] - p[1], q[0] - p[0]) + side * between(r, 0.28, 0.95)
      const long = u * (depth ? between(r, 0.03, 0.13) : 0.05 + 0.4 * Math.pow(r(), 1.7)) * (1 - 0.45 * f)
      const { path, edge } = cut(stray(q, way, long, m), home)
      if (path.length < 3) continue
      const born = c.born + (c.there - c.born) * f
      const there = Math.min(till + 12, born + (lengthOf(path) / all) * (c.there - c.born) * 1.15)
      const fork: Channel = {
        path, wide: c.wide * between(r, 0.32, 0.58) * (depth ? 0.8 : 1), born, there: Math.max(born + 10, there), lit: c.lit,
        // The first stroke goes through all of it, what comes after through less and less.
        beats: c.beats.map((b, k) => ({ at: b.at, power: b.power * (k ? 0.35 * r() : 0.95) })), fades: between(r, 55, 95), shape: 'fork', luck: luck(),
      }
      plan.channels.push(fork)
      had++
      if (edge) touch(edge, c.lit, 0.55, 'edge')
      if (depth < 1 && long > u * 0.12) branch(fork, amount * 1.5, depth + 1, till)
    }
    return had
  }

  /** A bolt out of the sky to `b`, there at `at`, and again at each of `more`. */
  const bolt = (a: P, b: P, at: number, power = 1, more: Beat[] = [], start?: number): Channel => {
    const path = grow(a, b, m, start).map(([x, y], i, l): P => (i === 0 || i === l.length - 1 ? [x, y] : [clamp(x, home.x + u * 0.01, home.x + home.width - u * 0.01), y]))
    const c: Channel = { path, wide: thick * (0.55 + 0.45 * power), born: Math.max(14, at - between(r, 118, 146)), there: at, lit: at, beats: [{ at, power }, ...more], fades: between(r, 105, 160), shape: 'trunk', luck: luck() }
    plan.channels.push(c)
    plan.strokes.push({ at, power }, ...more)
    branch(c, m.branchy * (0.6 + 0.4 * power), 0, at)
    return c
  }

  /** It jumps from thing to thing. */
  const arc = (a: P, b: P, at: number, ms: number, power = 0.6): number => {
    plan.channels.push({ path: grow(a, b, { ...m, rough: m.rough * 1.1 }), wide: thick * (0.3 + 0.35 * power), born: at, there: at + ms, lit: at, beats: [{ at: at + ms, power: 0.7 + 0.3 * power }], fades: between(r, 60, 100), shape: 'arc', luck: luck() })
    return at + ms
  }

  /** Over the words from one letter, both ways, a letter at a time. */
  const pace = clamp((letters.length ? 330 / letters.length : 0) * between(r, 0.65, 1.1), 7, 34)
  const current = (from: number, at: number) => letters.forEach((_, i) => (plan.zaps[i] = Math.min(plan.zaps[i], at + Math.abs(i - from) * pace)))
  const crown = (i: number): P => [letters[i].x + letters[i].width * between(r, 0.25, 0.75), letters[i].y + letters[i].height * 0.2]
  const foot = (i: number): P => [letters[i].x + letters[i].width * between(r, 0.3, 0.7), letters[i].y + letters[i].height * 0.84]
  const strikeLetter = (i: number, at: number, power: number) => {
    plan.struck.push({ letter: i, at, power })
    current(i, at)
  }
  const anyLetter = () => Math.min(letters.length - 1, Math.floor(r() * letters.length))
  const middle: P = letters.length
    ? [(Math.min(...letters.map((l) => l.x)) + Math.max(...letters.map((l) => l.x + l.width))) / 2, letters.reduce((n, l) => n + l.y + l.height / 2, 0) / letters.length]
    : [home.x + home.width / 2, home.y + home.height / 2]
  const last = () => plan.zaps.reduce((a, z, i) => (z > plan.zaps[a] ? i : a), 0)

  /** After it, once or a few times more, each weaker. */
  const again: Beat[] = []
  for (let [k, at, n] = [0, CRACK, Math.floor(r() * 3.6)]; k < n; k++) again.push({ at: (at += between(r, 78, 165)), power: between(r, 0.4, 0.85) * (1 - 0.14 * k) })

  // Things it can jump to, nearest the front first, none of them on top of the words.
  const pointer = sky.pointer && inHome(sky.pointer) ? sky.pointer : null
  const frames = sky.frames.filter((f) => f.width > u * 0.2 && inHome([f.x + f.width / 2, f.y + 2]) && f.y > home.y + u * 0.04)
  const others: { p: P; on: Hit }[] = []
  if (pointer && Math.abs(pointer[1] - middle[1]) + Math.abs(pointer[0] - middle[0]) > u * 0.18) others.push({ p: pointer, on: 'pointer' })
  if (sky.tomato && inHome(sky.tomato)) others.push({ p: sky.tomato, on: 'tomato' })

  /** What it hits when there are no words: whatever stands there, or the ground. */
  const target = (x: number): { p: P; on: Hit } => (others.length && r() < 0.7 ? others[Math.floor(r() * others.length)] : { p: ground(x), on: 'edge' })
  /** The end of it: from the words into the ground, or into something that stands about. */
  const leave = (i: number, at: number, to?: { p: P; on: Hit }) => {
    if (!letters.length) return
    const a = foot(i)
    const go = to ?? (others.length && r() < 0.45 ? others[others.length - 1] : { p: ground(a[0] + home.width * between(r, -0.24, 0.24)), on: 'edge' as const })
    const there = arc(a, go.p, at, between(r, 45, 80), 0.55)
    touch(go.p, there, 0.6, go.on)
  }

  const from = top(strike.from)
  const across = strike.from < 0.5 ? 1 : -1
  let main: Channel

  if (strike.kind === 'twin') {
    const [a, b] = letters.length ? [crown(across > 0 ? 0 : letters.length - 1), crown(across > 0 ? letters.length - 1 : 0)] : [ground(from[0]), target(home.x + home.width * (0.5 + across * 0.3)).p]
    main = bolt(from, a, CRACK, 1, again)
    const late = CRACK + between(r, 28, 95)
    bolt(top(1 - strike.from + between(r, -0.14, 0.14)), b, late, 0.9)
    touch(a, CRACK, 1, letters.length ? 'letter' : 'edge')
    touch(b, late, 0.9, letters.length ? 'letter' : 'edge')
    if (letters.length) {
      strikeLetter(across > 0 ? 0 : letters.length - 1, CRACK, 1)
      strikeLetter(across > 0 ? letters.length - 1 : 0, late, 0.9)
      // They meet somewhere in the middle, and it goes from there.
      const meet = last()
      plan.struck.push({ letter: meet, at: plan.zaps[meet], power: 0.8 })
      const [x, y] = [letters[meet].x + letters[meet].width / 2, letters[meet].y + letters[meet].height / 2]
      touch([x, y], plan.zaps[meet], 0.8, 'letter')
      leave(meet, plan.zaps[meet] + 8)
    }
  } else if (strike.kind === 'chain' && (others.length || frames.length)) {
    const corner = frames[0] ? { p: [clamp(frames[0].x + (r() < 0.5 ? 0 : frames[0].width), home.x + u * 0.01, home.x + home.width - u * 0.01), Math.max(home.y, frames[0].y)] as P, on: 'frame' as const } : null
    const first = others[0]?.on === 'pointer' || !corner ? others[0] : corner
    main = bolt(from, first.p, CRACK, 1, again)
    touch(first.p, CRACK, 1, first.on)
    if (letters.length) {
      const near = letters.reduce((a, l, i) => (far([l.x + l.width / 2, l.y], first.p) < far([letters[a].x + letters[a].width / 2, letters[a].y], first.p) ? i : a), 0)
      const i = r() < 0.7 ? near : anyLetter()
      const to: P = first.p[1] > middle[1] ? foot(i) : crown(i)
      const at = arc(first.p, to, CRACK + 6, between(r, 38, 62), 1)
      touch(to, at, 0.85, 'letter')
      strikeLetter(i, at, 0.9)
      const end = last()
      const next = others.find((o) => o !== first)
      leave(end, plan.zaps[end] + 10, next)
      if (next && r() < 0.6) {
        const at2 = plan.zaps[end] + 100
        const to2 = ground(next.p[0] + home.width * between(r, -0.2, 0.2))
        touch(to2, arc(next.p, to2, at2, 50, 0.4), 0.4, 'edge')
      }
    } else {
      const to = others.find((o) => o !== first)?.p ?? ground(first.p[0] + home.width * between(r, -0.3, 0.3))
      touch(to, arc(first.p, to, CRACK + 8, 60, 0.8), 0.7, 'edge')
    }
  } else if (strike.kind === 'crawler') {
    // Along under the clouds, from one side of the sky, up and down, and from it to the ground here and there.
    const y = () => home.y + u * between(r, 0.03, 0.17)
    const start: P = [across > 0 ? home.x - u * 0.02 : home.x + home.width + u * 0.02, y()]
    const reach = home.width * between(r, 0.72, 1.04)
    const path: P[] = [start]
    for (let k = 1; k <= 3; k++) path.push(...grow(path[path.length - 1], [start[0] + (across * reach * k) / 3, y()], m).slice(1))
    const done = CRACK - 62
    main = { path, wide: thick * 0.85, born: 14, there: done, lit: done, beats: [{ at: CRACK, power: 1 }, ...again], fades: between(r, 120, 170), shape: 'trunk', luck: luck() }
    plan.channels.push(main)
    branch(main, m.branchy * 0.75, 0, done)
    const n = 3 + Math.floor(r() * 3)
    const roots = Array.from({ length: n }, (_, k) => main.path[clamp(Math.round(((k + between(r, 0.2, 0.8)) / n) * (main.path.length - 1)), 1, main.path.length - 1)])
    const best = letters.length ? roots.reduce((a, p, i) => (Math.abs(p[0] - middle[0]) < Math.abs(roots[a][0] - middle[0]) ? i : a), 0) : Math.floor(r() * n)
    const left = [...others]
    for (const [k, root] of roots.entries()) {
      if (k === best) {
        const i = letters.length ? anyLetter() : -1
        const goal = i < 0 ? target(root[0]) : { p: crown(i), on: 'letter' as const }
        bolt(root, goal.p, CRACK, 0.95, again)
        touch(goal.p, CRACK, 1, goal.on)
        if (i >= 0) strikeLetter(i, CRACK, 1)
        continue
      }
      const at = CRACK + between(r, 8, 190)
      const thing = left.length && r() < 0.4 ? left.shift()! : { p: ground(root[0] + home.width * between(r, -0.16, 0.16)), on: 'edge' as const }
      bolt(root, thing.p, at, between(r, 0.35, 0.6))
      touch(thing.p, at, 0.5, thing.on)
    }
  } else if (strike.kind === 'rim') {
    // Round a frame: a window's, or the screen's own; and off its sides onto the words.
    const frame = frames.length && r() < 0.72 ? frames[0] : null
    const box = frame ?? home
    const all = 2 * (box.width + box.height)
    let at = CRACK
    let hit: P
    if (frame) {
      hit = [clamp(from[0] + home.width * between(r, -0.2, 0.2), box.x + box.width * 0.08, box.x + box.width * 0.92), box.y]
      main = bolt(from, hit, CRACK, 1, again)
      touch(hit, CRACK, 1, 'frame')
    } else {
      hit = [from[0], home.y]
      at = 22
      main = { path: [], wide: thick, born: 0, there: 0, lit: 0, beats: [], fades: 1, shape: 'trunk', luck: luck() }
      touch(hit, at, 0.7, 'frame')
    }
    const speed = frame ? (all / 2) / between(r, 190, 270) : u * between(r, 0.0125, 0.016)
    plan.runs.push({ rect: box, from: around(box, hit), at, speed, upto: frame ? all / 2 : all * 0.36, long: Math.min(all * 0.16, u * 0.42), inward: !frame, luck: luck() })
    // Off the sides where the words are, the near one first.
    const height = clamp(middle[1] + u * between(r, -0.16, 0.16), box.y + u * 0.02, box.y + box.height - u * 0.02)
    const sides = ([[box.x, height], [box.x + box.width, height]] as P[])
      .map((p) => { const d = Math.abs(around(box, p) - around(box, hit)); return { p, d: Math.min(d, all - d) } })
      .filter(({ p }) => inHome([clamp(p[0], home.x, home.x + home.width), p[1]]))
      .sort((a, b) => a.d - b.d)
    for (const [k, side] of sides.entries()) {
      const near = side.p[0] < middle[0]
      const i = near ? 0 : letters.length - 1
      const to: P = letters.length ? [near ? letters[i].x : letters[i].x + letters[i].width, letters[i].y + letters[i].height * between(r, 0.35, 0.65)] : [middle[0] + (near ? -1 : 1) * u * 0.08, middle[1]]
      const reaches = frame ? at + side.d / speed : Math.max(CRACK - 52, at + side.d / speed)
      const lands = frame ? reaches + 40 : Math.max(CRACK, Math.min(CRACK + 130 * k, reaches + 52))
      if (!frame && !k) {
        main = { path: grow(side.p, to, m), wide: thick, born: CRACK - 52, there: CRACK, lit: CRACK, beats: [{ at: CRACK, power: 1 }, ...again], fades: between(r, 110, 160), shape: 'trunk', luck: luck() }
        plan.channels.push(main)
        plan.strokes.push(...main.beats)
        branch(main, m.branchy * 0.8, 0, CRACK)
      } else arc(side.p, to, lands - 45, 45, 1)
      touch(to, lands, k ? 0.8 : 1, letters.length ? 'letter' : 'edge')
      if (letters.length) strikeLetter(i, lands, k ? 0.8 : 1)
    }
    if (letters.length && !plan.struck.length) strikeLetter(anyLetter(), CRACK + 40, 0.9)
    if (letters.length) leave(last(), plan.zaps[last()] + 12)
  } else {
    // One bolt that comes down again and again, now and then somewhere else.
    const i = letters.length ? anyLetter() : -1
    const goal = i < 0 ? target(from[0] + home.width * between(r, -0.3, 0.3)) : { p: crown(i), on: 'letter' as const }
    main = bolt(from, goal.p, CRACK, 1, again)
    touch(goal.p, CRACK, 1, goal.on)
    if (i >= 0) strikeLetter(i, CRACK, 1)
    for (const b of again) {
      if (i < 0 || r() < 0.35) {
        plan.struck.push(...(i < 0 ? [] : [{ letter: i, at: b.at, power: b.power }]))
        continue
      }
      // Down the same way as far as it goes, then to another letter.
      const k = anyLetter()
      const root = main.path[clamp(Math.floor(main.path.length * between(r, 0.45, 0.85)), 1, main.path.length - 1)]
      const to = crown(k)
      arc(root, to, b.at - 24, 24, b.power)
      touch(to, b.at, b.power, 'letter')
      plan.struck.push({ letter: k, at: b.at, power: b.power })
    }
    if (letters.length) {
      const end = last()
      leave(end, plan.zaps[end] + 8)
      if (r() < 0.5) leave(end > letters.length / 2 ? 0 : letters.length - 1, plan.zaps[end > letters.length / 2 ? 0 : letters.length - 1] + 14)
    }
  }
  // Whatever comes down across a window's upper edge runs along that edge a way, as down a wire.
  for (const c of plan.channels.filter((c) => c.shape === 'trunk')) {
    for (const f of frames) {
      if (plan.runs.some((q) => q.rect === f && Math.abs(q.at - c.lit) < 60)) continue
      const all = Math.max(1, lengthOf(c.path))
      let gone = 0
      for (let i = 1; i < c.path.length; i++) {
        const [p, q] = [c.path[i - 1], c.path[i]]
        const part = far(p, q)
        const k = (f.y - p[1]) / (q[1] - p[1] || 1e-6)
        const x = p[0] + (q[0] - p[0]) * k
        if (p[1] < f.y && q[1] >= f.y && x > f.x && x < f.x + f.width) {
          const at = c.lit + 4 + 10 * ((gone + part * k) / all)
          plan.runs.push({ rect: f, from: around(f, [x, f.y]), at, speed: u * between(r, 0.0034, 0.0062), upto: Math.min(f.width + f.height, u * between(r, 0.22, 0.85) * (0.5 + 0.5 * c.beats[0].power)), long: u * between(r, 0.14, 0.26), inward: false, luck: luck() })
          touch([x, f.y], at, 0.4, 'frame')
          break
        }
        gone += part
      }
    }
  }
  plan.strokes.sort((a, b) => a.at - b.at)
  const tail = main.path.length > 2 ? main.path : [from, middle]
  const [p, q] = [tail[Math.max(0, tail.length - 6)], tail[tail.length - 1]]
  const d = Math.max(1, far(p, q))
  plan.push = [(q[0] - p[0]) / d, (q[1] - p[1]) / d]
  return plan
}

/** What thunder is made of (lib/sfx.ts): the moments of the strike in seconds, and how far each piece of its path is, near or far, as heard. */
export interface Storm {
  seed: number
  force: number
  strokes: Beat[]
  /** The leader's steps, before the hit. */
  steps: number[]
  /** The current from letter to letter. */
  zaps: number[]
  /** Along the path: how late each piece is heard after the first (seconds), and how loud. */
  roll: { late: number; loud: number }[]
}

export function stormOf(plan: Plan, seed: number, u: number): Storm {
  const r = dice(seed ^ 0x5bd1e995)
  const trunks = plan.channels.filter((c) => c.shape === 'trunk' || (c.shape === 'fork' && lengthOf(c.path) > u * 0.12))
  // Heard from somewhere under it: the nearer, the more of a crack; the farther, the longer it rolls.
  const ears: P = [between(r, -0.6, 1.6) * u, u * between(r, 1.05, 1.7)]
  const stretch = between(r, 0.55, 1.25)
  const pieces: { d: number; loud: number }[] = []
  for (const c of trunks) {
    for (let i = 1; i < c.path.length; i++) {
      const [p, q] = [c.path[i - 1], c.path[i]]
      const [mx, my] = [(p[0] + q[0]) / 2 - ears[0], (p[1] + q[1]) / 2 - ears[1]]
      const d = Math.max(u * 0.1, Math.hypot(mx, my))
      const long = far(p, q)
      // A piece that lies across the way to the ear is heard as one clap, one that points at it as a rumble.
      const side = Math.abs((q[0] - p[0]) * my - (q[1] - p[1]) * mx) / Math.max(1, long * d)
      pieces.push({ d: d / u, loud: (long / u) * (0.25 + side) * (c.wide / u) * 90 })
    }
  }
  const nearest = Math.min(...pieces.map((p) => p.d), 9)
  const steps: number[] = []
  for (let at = between(r, 4, 26); at < CRACK - 8; at += between(r, 7, 40) * (1.25 - at / CRACK)) steps.push(at / 1000)
  return {
    seed, force: plan.force, steps,
    strokes: plan.strokes.map((s) => ({ at: s.at / 1000, power: s.power })),
    zaps: plan.zaps.filter((z) => Number.isFinite(z)).map((z) => z / 1000).sort((a, b) => a - b),
    roll: pieces.map((p) => ({ late: (p.d - nearest) * stretch, loud: p.loud / Math.pow(p.d, 0.8) })),
  }
}
