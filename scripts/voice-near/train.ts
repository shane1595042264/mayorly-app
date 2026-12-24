// Learns src/main/voice/near-model.json: what speaks for somebody else in what is left of the sound once Mayorly's own
// voice has been taken out of it (src/main/voice/near.ts). Run it again after a change to echo.ts or near.ts, on a Mac:
//
//   npx esbuild scripts/voice-near/train.ts --bundle --platform=node --outfile=/tmp/near.cjs && node /tmp/near.cjs --write
//
// The Mac's voices say the lines into files (`say -o`; nothing is heard, and nothing recorded). They are played in rooms
// made of numbers, through speakers that bend what is loud: one voice is Mayorly's, and others speak into it. Five to
// ten minutes; without --write it only says how good what it learned is, on voices it never heard. That is no proof: the
// whole voice process in such rooms is measured apart (docs/voice.md, Its own voice), and then the log on a real desk.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Echo, transform, type Room } from '../../src/main/voice/echo'
import { RATE, WINDOW } from '../../src/main/voice/listener'
import { EDGES, Near, type Left, type Shares, type Table } from '../../src/main/voice/near'

const SAYS = process.env.NEAR_SAYS ?? join(tmpdir(), 'mayorly-voice-near')
const ROOMS = Number(process.env.ROOMS ?? 140)

// ---- who says what ----

const OWN = ['Samantha', 'Daniel', 'Karen', 'Moira', 'Fred', 'Reed (English (US))', 'Flo (English (UK))', 'Aman']
const QUESTIONS = [
  'Which one?', 'Did you mean, switch to the website?', 'Clear Buy milk, eggs and bread?', 'One, wash the dishes.', 'Two, call the dentist.', "Three, Baldur's Gate three.",
  'Four, call Dana about the lease.', 'Five, review the lease renewal.', 'One, buy socks and a new pair of shoes.', 'Two, prepare the slides for Monday.', 'Three, the stream with Mike.',
  'Four, water the plants.', 'Two, email the landlord about the heating.', 'Three, vocabulary, thirty words.', 'One, IEM twelve eight.',
]
const PEOPLE = ['Samantha', 'Karen', 'Rishi', 'Moira', 'Aman', 'Eddy (English (US))', 'Flo (English (US))', 'Reed (English (UK))', 'Sandy (English (US))', 'Daniel', 'Kathy', 'Ralph', 'Grandma (English (UK))', 'Rocko (English (US))']
const ANSWERS = ['first one', 'yes, first one', 'hey, first one', 'hey, first one, dude', 'the first one', 'second one', 'hey, the second one', 'third one', 'one', 'two', 'number three', 'never mind', 'stop', 'the dishes']
const TALK = ['I think we should switch to a different restaurant tonight.', "Keep going, you're almost there, of course.", 'The clothes are dry, and the workout was brutal.', "What's on TV tonight? I love this show.", 'Wait a minute, whose is this?', 'Let me finish my resume first.']
/** Never heard while it learns: two of Mayorly's voices, and three of the people. */
const UNHEARD = { own: ['Daniel', 'Flo (English (UK))'], people: ['Karen', 'Reed (English (UK))', 'Ralph'] }

const sounds = new Map<string, Float32Array>()
function says(voice: string, text: string): Float32Array {
  const file = join(SAYS, `${voice} ${text}`.replace(/[^\w]+/g, '-') + '.wav')
  let x = sounds.get(file)
  if (x) return x
  if (!existsSync(file)) execFileSync('say', ['-v', voice, '-o', file, `--data-format=LEI16@${RATE}`, text])
  const b = readFileSync(file)
  let at = 12
  while (b.toString('ascii', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4) + (b.readUInt32LE(at + 4) % 2)
  x = Float32Array.from({ length: Math.min(b.length - at - 8, b.readUInt32LE(at + 4)) >> 1 }, (_, i) => b.readInt16LE(at + 8 + 2 * i) / 32768)
  sounds.set(file, x)
  return x
}

// ---- rooms ----

let seed = 1
const chance = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
const gauss = () => Math.sqrt(-2 * Math.log(chance() + 1e-9)) * Math.cos(2 * Math.PI * chance())
const between = (a: number, b: number) => a + (b - a) * chance()
const pick = <T>(of: T[]) => of[Math.floor(chance() * of.length)]
const secs = (n: number) => Math.round(n * RATE)
const amp = (db: number) => 10 ** (db / 20)
const joined = (parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0)
  return out
}
/** Its loudest window, and that made so loud. */
function loudest(x: Float32Array): number {
  let top = 0
  for (let i = 0; i + WINDOW <= x.length; i += WINDOW) top = Math.max(top, x.subarray(i, i + WINDOW).reduce((a, v) => a + v * v, 0) / WINDOW)
  return Math.sqrt(top) + 1e-9
}
const level = (x: Float32Array, db: number) => ((g) => x.map((v) => v * g))(amp(db) / loudest(x))
/** A laptop's speaker: little below 220 Hz, and what is loud is held down and bent. */
function speaker(x: Float32Array, bend: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * 220) / RATE)
  let [low, was, loud] = [0, 0, 0]
  return x.map((v) => {
    low = a * (low + v - was)
    was = v
    loud = Math.max(Math.abs(low), loud * 0.9994)
    const y = low * Math.min(1, (0.12 / Math.max(loud, 1e-4)) ** (0.35 * Math.min(1, bend)))
    return Math.tanh(1.6 * bend * y + 0.25 * bend * y * y) / (1.6 * bend)
  })
}
/** The way from the speaker to the microphone beside it: the desk, and a room that rings for so many seconds. */
function way(rings: number): Float32Array {
  const h = new Float32Array(secs(rings))
  for (let i = 40; i < h.length; i += 1 + Math.floor(chance() * 5)) h[i] = gauss() * Math.exp((-6.9 * i) / h.length)
  const all = Math.sqrt(h.reduce((a, v) => a + v * v, 0))
  const out = h.map((v) => (v / all) * 0.5)
  for (const [i, v] of [[0, 1], [3, 0.5], [9, -0.35], [17, 0.22]]) out[i] = v
  return out
}
function through(x: Float32Array, h: Float32Array, late: number): Float32Array {
  const n = 2 ** Math.ceil(Math.log2(x.length + h.length))
  const fft = transform(n)
  const [a, b, c, d] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)]
  a.set(x)
  c.set(h)
  fft(a, b)
  fft(c, d)
  for (let k = 0; k < n; k++) [a[k], b[k]] = [a[k] * c[k] - b[k] * d[k], a[k] * d[k] + b[k] * c[k]]
  fft(a, b, true)
  return x.map((_, i) => (i < late ? 0 : a[i - late]))
}

interface Talk { room: number; played: Float32Array; mic: Float32Array; before: Float32Array[]; spans: [number, number][]; test: boolean }
/** Six things said in one room: the first alone, for the filter, one more alone, and four with somebody. */
function talks(room: number): Talk[] {
  seed = 7000 + room * 13
  const own = OWN[room % OWN.length]
  const [bend, rings, late, echo, noise] = [pick([0.2, 0.6, 1, 1.5, 2.2]), pick([0.15, 0.25, 0.4, 0.55]), secs(between(0.012, 0.2)), between(-30, -8), between(-72, -52)]
  const film = chance() < 0.25 ? between(-58, -42) : null
  const [here, there] = [way(rings), way(rings)]
  // Somebody walks about, or a clock of its own runs a little faster.
  const [moves, faster] = [pick([0, 0, 0.07, 0.2]), chance() < 0.15 ? between(-6e-5, 6e-5) : 0]
  const others = (n: number) => {
    const out = [new Float32Array(0)]
    for (let at = 0; at < n;) {
      const x = joined([level(says(pick(PEOPLE), pick(TALK)), film! + between(-5, 0)), new Float32Array(secs(between(0, 0.5)))])
      out.push(x)
      at += x.length
    }
    return joined(out).subarray(0, n)
  }
  let gain = 0
  return Array.from({ length: 6 }, (_, i) => {
    const gap = new Float32Array(secs(0.4))
    const played = level(joined([gap, ...Array.from({ length: 5 }, () => [says(own, pick(QUESTIONS)), gap]).flat(), gap]), -14)
    // Softer for a while, as it is when somebody may be speaking.
    if (chance() < 0.4) for (let n = 0; n < 2; n++) {
      const from = secs(between(0.5, played.length / RATE - 1.5))
      let g = 1
      for (let k = from; k < Math.min(played.length, from + secs(1)); k++) {
        const soft = k < from + secs(0.65)
        g += ((soft ? 0.18 : 1) - g) * (1 - Math.exp(-1 / ((soft ? 0.008 : 0.06) * RATE)))
        played[k] *= g
      }
    }
    const out = speaker(played, bend)
    const at = Math.max(0, late + Math.round(between(-150, 150)))
    let back = through(out, here, at)
    if (moves) {
      const other = through(out, there, at)
      back = back.map((v, k) => v + moves * Math.sin((2 * Math.PI * k) / RATE / 4 + room) * other[k])
    }
    const off = chance()
    back = back.map((_, k) => ((t) => back[Math.floor(t)] * (1 - (t % 1)) + (back[Math.floor(t) + 1] ?? 0) * (t % 1))(Math.min(back.length - 1, k * (1 + faster) + off)))
    gain ||= amp(echo) / loudest(back)
    let slow = 0
    const quiet = (n: number) => Float32Array.from({ length: n }, () => ((slow = 0.97 * slow + 0.25 * gauss()) * 0.6 + gauss() * 0.4) * amp(noise))
    const mic = quiet(back.length).map((v, k) => v + back[k] * gain)
    const before = quiet(20 * RATE)
    if (film !== null) for (const x of [mic, before]) others(x.length).forEach((v, k) => (x[k] += v))
    const spans: [number, number][] = []
    const who = PEOPLE[(room * 5 + i * 3) % PEOPLE.length]
    if (i > 1) for (const s of chance() < 0.5 ? [between(0.8, 6)] : [between(0.8, 3), between(4.2, 7)]) {
      const x = level(says(who, pick(ANSWERS)), between(-44, -24))
      const from = secs(s)
      if (from + x.length > mic.length) continue
      x.forEach((v, k) => (mic[from + k] += v))
      const heard = 0.06 * Math.max(...x.map(Math.abs))
      spans.push([from + x.findIndex((v) => Math.abs(v) > heard), from + x.findLastIndex((v) => Math.abs(v) > heard)])
    }
    const windows = (x: Float32Array) => Array.from({ length: Math.floor(x.length / WINDOW) }, (_, k) => x.subarray(k * WINDOW, (k + 1) * WINDOW))
    return { room, played, mic, before: windows(before), spans, test: UNHEARD.own.includes(own) || (i > 1 && UNHEARD.people.includes(who)) }
  })
}

// ---- what it learns from ----

const DIM = 2 * (EDGES.length - 1)
const HIDDEN = 12
const kept = { x: [] as Float32Array[], y: [] as number[] }

/** The real thing, told who speaks: it learns of its own voice only while nobody does. */
class Told extends Near {
  now: 'somebody' | 'nobody' | 'edge' = 'nobody'
  keep = false
  protected override weigh(s: Shares): number {
    if (this.keep && this.knows && this.now !== 'edge') {
      kept.x.push(Float32Array.from(this.look(s)))
      kept.y.push(this.now === 'somebody' ? 1 : 0)
    }
    return this.now === 'nobody' ? -4 : 5
  }
}
class Judge extends Near {
  constructor(before: Float32Array[], left: Left | null, protected override readonly table: Table) {
    super(before, left)
  }
}
/** Goes through a talk as the floor does; `each` with the window's number, from a few after its voice was found in the sound. */
function goes(t: Talk, room: Room | null, by: Near, each: (n: number) => void): Echo {
  const echo = new Echo(room)
  let found = 0
  for (let n = 0; (n + 1) * WINDOW <= t.mic.length; n++) {
    const [a, b] = [n * WINDOW, (n + 1) * WINDOW]
    const { left, own } = echo.take(t.mic.subarray(a, b), t.played.subarray(a, b))
    if (echo.late === null) continue
    if (++found > 5) each(n)
    by.take(left, own)
  }
  return echo
}
const speaks = (t: Talk, n: number) => t.spans.some(([a, b]) => (n + 1) * WINDOW > a + WINDOW && n * WINDOW < b)
const nearly = (t: Talk, n: number) => t.spans.some(([a, b]) => (n + 1) * WINDOW > a && n * WINDOW < b + 12 * WINDOW)

function train(): Table {
  const net = { W: Float64Array.from({ length: HIDDEN * DIM }, () => gauss() * 0.2), B: new Float64Array(HIDDEN).fill(0.1), V: Float64Array.from({ length: HIDDEN }, () => gauss() * 0.3), c: Float64Array.of(-1) }
  const like = () => Object.fromEntries(Object.entries(net).map(([k, v]) => [k, new Float64Array(v.length)])) as typeof net
  const [m, q, g] = [like(), like(), like()]
  const [EPOCHS, BATCH] = [6, 64]
  const order = kept.y.map((_, i) => i)
  let step = 0
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(chance() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    const rate = 0.004 * (1 - epoch / EPOCHS) + 0.0002
    for (let at = 0; at + BATCH <= order.length; at += BATCH) {
      for (const v of Object.values(g)) v.fill(0)
      for (let k = at; k < at + BATCH; k++) {
        const [x, y] = [kept.x[order[k]], kept.y[order[k]]]
        const h = net.B.map((b, j) => Math.max(0, x.reduce((a, v, i) => a + net.W[j * DIM + i] * v, b)))
        const z = h.reduce((a, v, j) => a + net.V[j] * v, net.c[0])
        const e = (1 / (1 + Math.exp(-z)) - y) * (y ? 2 : 1)
        g.c[0] += e
        h.forEach((v, j) => {
          g.V[j] += e * v
          if (!v) return
          g.B[j] += e * net.V[j]
          for (let i = 0; i < DIM; i++) g.W[j * DIM + i] += e * net.V[j] * x[i]
        })
      }
      step++
      const f = (Math.sqrt(1 - 0.999 ** step) / (1 - 0.9 ** step)) * rate
      for (const p of ['W', 'B', 'V', 'c'] as const) for (let i = 0; i < net[p].length; i++) {
        const x = g[p][i] / BATCH + (p === 'W' || p === 'V' ? 1e-4 * net[p][i] : 0)
        m[p][i] = 0.9 * m[p][i] + 0.1 * x
        q[p][i] = 0.999 * q[p][i] + 0.001 * x * x
        net[p][i] -= (f * m[p][i]) / (Math.sqrt(q[p][i]) + 1e-8)
      }
    }
  }
  const short = (x: Float64Array) => [...x].map((v) => +v.toFixed(3))
  return { W: short(net.W), B: short(net.B), V: short(net.V), c: +net.c[0].toFixed(3) }
}

mkdirSync(SAYS, { recursive: true })
const tests: { t: Talk; room: Room | null; left: Left }[] = []
for (let r = 0; r < ROOMS; r++) {
  let [room, left]: [Room | null, Left | null] = [null, null]
  for (const [i, t] of talks(r).entries()) {
    const by: Told = new Told(t.before, left)
    by.keep = !t.test
    const echo = goes(t, room, by, (n) => (by.now = speaks(t, n) ? 'somebody' : nearly(t, n) ? 'edge' : 'nobody'))
    // What a room is known by comes from the first thing said there.
    if (i === 0) [room, left] = [echo.room(), structuredClone(by.learned())]
    else if (t.test && left) tests.push({ t, room, left })
  }
}
console.log(`${ROOMS} rooms, ${kept.y.length} windows, somebody in ${kept.y.filter(Boolean).length}`)
const table = train()
let [seconds, doubts, all, found] = [0, 0, 0, 0]
for (const { t, room, left } of tests) {
  const by = new Judge(t.before, left, table)
  const hit = new Set<number>()
  let since = 0
  goes(t, room, by, (n) => {
    const at = t.spans.findIndex(([a, b]) => (n + 1) * WINDOW > a && n * WINDOW < b + 4 * WINDOW)
    if (at >= 0) return void (by.maybe && hit.add(at))
    seconds += WINDOW / RATE
    if (by.maybe && !since) doubts++
    since = by.maybe ? since + 1 : 0
    // As the floor does with a doubt that comes to nothing.
    if (since > 17) by.nobody(false)
  })
  all += t.spans.length
  found += hit.size
}
console.log(`on voices it never heard: ${found} of ${all} noticed, and ${((doubts * 60) / seconds).toFixed(1)} doubts a minute over nothing`)
if (process.argv.includes('--write')) writeFileSync('src/main/voice/near-model.json', `${JSON.stringify(table)}\n`)
