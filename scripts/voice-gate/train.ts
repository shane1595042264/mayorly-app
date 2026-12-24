// Learns src/shared/gate-model.json from the lines beside this file: what keeps a room's talk from ever being sent.
//
//   npx esbuild scripts/voice-gate/train.ts --bundle --platform=node --alias:@core=./src/core --alias:@shared=./src/shared --outfile=/tmp/gate.cjs && node /tmp/gate.cjs [--write] [test.jsonl ...]
//
// The lines (lines/*.jsonl) were written for this, one JSON object each: `s` what was said, a task's name in [brackets]; `w`
// what it means, `none` for talk; `st` what the desk was doing. A line is one request or none (docs/voice.md, Any wording).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { foldSearch } from '../../src/core/index'
import { kindsOf, open, place, runsOf, type GateModel } from '../../src/shared/gate'
import { soundingLike } from '../../src/shared/sounds'

export interface Line { s: string; w: string; n?: string | string[] }
const HERE = process.env.GATE_LINES ?? 'scripts/voice-gate/lines'
const read = (file: string): Line[] => readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Line)

const ROUNDS = 30
const RATE = 0.35
const KEEP = 2e-5
/** So often a word was seen it is one it knows, and so often a run it has a weight. */
const SEEN = 3
const TWICE = 2
const SMALL = new Set('the a an my to for of and at with in on do it is me i you this that some about'.split(' '))

const telling = (text: string) => foldSearch(text).split(' ').filter((w) => w.length > 2 && !SMALL.has(w))
/** The words in a line's brackets, which tell a task as those of the person's own list will. */
const namesIn = (s: string) => [...s.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => telling(m[1]))
const plain = (s: string) => foldSearch(s.replace(/[[\]]/g, ''))
/** Its own voice, off or on, is with its hearing: few lines are of either, and every kind more is a weight more for each word. */
const kindOf = (l: Line) => (l.w === 'done-n' ? 'done' : l.w === 'two' ? 'go' : l.w === 'quiet' || l.w === 'talk' ? 'sleep' : l.w)

/** `listed`: the words of the task lists the lines were written over. Talk has some of them too, and words that sound like them. */
export function learn(lines: Line[], listed: string[] = []): GateModel {
  const count = new Map<string, number>()
  // A name is not a word to know: the next person's tasks are called otherwise.
  for (const l of lines) for (const w of new Set(foldSearch(l.s.replace(/\[[^\]]+\]/g, ' ')).split(' '))) count.set(w, (count.get(w) ?? 0) + 1)
  const words = [...count].filter(([w, n]) => w && n >= SEEN && !/\d/.test(w)).map(([w]) => w).sort()
  const known = new Set(words)
  const kinds = ['none', ...[...new Set(lines.map(kindOf))].filter((k) => k !== 'none').sort()]
  const runs = lines.map((l) => runsOf(plain(l.s), known, soundingLike(plain(l.s), [...namesIn(l.s), ...listed])))
  const often = new Map<string, number>()
  for (const r of runs.flat()) often.set(r, (often.get(r) ?? 0) + 1)
  const places = [...new Set([...often].filter(([, n]) => n >= TWICE).map(([r]) => place(r)))].sort((a, b) => a - b)
  const at = new Map(places.map((p, i) => [p, i]))
  const seen = lines.map((l, i) => ({ at: runs[i].filter((r) => often.get(r)! >= TWICE).map((r) => at.get(place(r))!), k: kinds.indexOf(kindOf(l)) }))
  // Each kind counts for as much as its square root says, or talk, which there is most of, would be the answer to everything.
  const many = kinds.map((_, k) => seen.filter((x) => x.k === k).length)
  const weigh = many.map((n) => Math.sqrt(Math.max(...many) / Math.max(1, n)))
  const w = kinds.map(() => new Float32Array(places.length))
  const sum = kinds.map(() => new Float32Array(places.length))
  let seed = 7
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let round = 0; round < ROUNDS; round++) {
    for (let i = seen.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [seen[i], seen[j]] = [seen[j], seen[i]] }
    const rate = RATE / (1 + round * 0.15)
    for (const { at, k } of seen) {
      // Some of its runs are left out each time, so that it leans on more than one of them.
      const some = at.filter(() => random() > 0.25)
      if (!some.length) continue
      const scores = w.map((x) => some.reduce((a, i) => a + x[i], 0))
      const top = Math.max(...scores)
      const parts = scores.map((s) => Math.exp(s - top))
      const all = parts.reduce((a, b) => a + b, 0)
      for (let c = 0; c < w.length; c++) {
        const g = ((c === k ? 1 : 0) - parts[c] / all) * weigh[k] * rate / Math.sqrt(some.length)
        for (const i of some) w[c][i] += g - KEEP * w[c][i]
      }
    }
    if (round >= ROUNDS / 2) w.forEach((x, c) => x.forEach((v, i) => (sum[c][i] += v)))
  }
  const most = Math.max(...sum.map((x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)))
  const weights = new Int8Array(places.length * kinds.length)
  sum.forEach((x, c) => x.forEach((v, i) => (weights[c * places.length + i] = Math.round((v / most) * 127))))
  return { kinds, words, places: Buffer.from(Uint16Array.from(places).buffer).toString('base64'), weights: Buffer.from(weights.buffer).toString('base64'), scale: most / 127 / (ROUNDS / 2) }
}

/** Of the requests, how many get through at each line drawn, and of the talk. */
export function table(m: GateModel, lines: Line[], names: string[]) {
  const by = open(m)
  const at = lines.map((l) => ({ l, p: 1 - kindsOf(l.s.replace(/[[\]]/g, ''), names, by).none }))
  const ask = at.filter((x) => x.l.w !== 'none')
  const talk = at.filter((x) => x.l.w === 'none')
  for (const t of [0.01, 0.02, 0.03, 0.04, 0.05, 0.08, 0.12, 0.2, 0.3, 0.5]) {
    const lost = ask.filter((x) => x.p < t)
    const through = talk.filter((x) => x.p >= t)
    console.log(`at ${t.toFixed(2)}: ${ask.length ? `held back ${lost.length} of ${ask.length} requests (${((100 * lost.length) / ask.length).toFixed(1)}%)` : ''}  ${talk.length ? `let through ${through.length} of ${talk.length} of talk (${((100 * through.length) / talk.length).toFixed(0)}%)` : ''}`)
  }
  return at
}

if (process.argv[1]?.includes('gate')) {
  const lines = readdirSync(HERE).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => read(join(HERE, f)))
  const listed = [...new Set(lines.flatMap((l) => (l.n ? [l.n].flat() : [])).flatMap(telling))]
  const t0 = Date.now()
  const m = learn(lines, listed)
  console.log(`${lines.length} lines, ${m.words.length} words, ${m.kinds.length} kinds, ${Math.round(JSON.stringify(m).length / 1024)} KB, ${Date.now() - t0} ms`)
  for (const f of process.argv.slice(2).filter((a) => a.endsWith('.jsonl'))) {
    console.log(`== ${f}`)
    const at = table(m, read(f), process.env.NAMES ? (JSON.parse(readFileSync(process.env.NAMES, 'utf8')) as string[]) : listed)
    const show = Number(process.env.SHOW)
    if (show) for (const { l, p } of at.filter((x) => (x.l.w === 'none' ? x.p >= show : x.p < show)).slice(0, 60)) console.log(`  ${p.toFixed(3)} ${l.w.padEnd(7)} ${l.s}`)
  }
  if (process.argv.includes('--write')) writeFileSync('src/shared/gate-model.json', JSON.stringify(m))
}
