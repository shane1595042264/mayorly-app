import { foldSearch } from '../core/index'
import MODEL from './gate-model.json'
import { soundingLike } from './sounds'

/**
 * Whether something said may be meant for Mayorly at all (MAYOR-82, docs/voice.md, Any wording). The microphone hears a
 * room all day, and nearly all of it is talk: this small model, which runs here in a fraction of a millisecond, is what
 * keeps that talk on this computer. Only what it lets through is read by an AI (meaning.ts). It decides nothing else, and
 * leans toward letting through: a request held back here is one nobody answers.
 *
 * It was learned from some thousands of lines people say in such rooms (scripts/voice-gate): which words and pairs of
 * words a line has, how the longer words begin, and where a task's name stands, each with a weight for every kind of
 * request and for talk.
 */
export interface GateModel {
  /** What a line may be: `none` is talk. */
  kinds: string[]
  /** The words it knows; any other is only an unknown word. */
  words: string[]
  /** The places that have weights, two bytes each and in order, and for every kind a weight for each of them, a byte times `scale`. */
  places: string
  weights: string
  scale: number
}

/** A place for a run of words, of 65,536 (FNV-1a). */
export function place(run: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < run.length; i++) h = Math.imul(h ^ run.charCodeAt(i), 0x01000193)
  return (h ^ (h >>> 16)) & 0xffff
}

/** The runs a line is made of. `known`: the model's words; `names`: those of the line that tell a task. */
export function runsOf(folded: string, known: { has(w: string): boolean }, names: { has(w: string): boolean }): string[] {
  const words = folded.split(' ').filter(Boolean)
  const runs = new Set(['', `#long${Math.min(12, words.length)}`])
  const add = (line: string[], which: (run: string) => boolean) => line.forEach((w, i) => [w, `${w} ${line[i + 1] ?? ''}`].forEach((run) => which(run) && runs.add(run)))
  const as = (w: string) => (known.has(w) ? w : /\d/.test(w) ? '#number' : '#word')
  add(['^', ...words.map(as), '$'], () => true)
  // Once more with a name for a name: what is said around one is the same whatever the task is called.
  const called = words.map((w) => (names.has(w) ? '#name' : as(w))).filter((w, i, all) => w !== '#name' || all[i - 1] !== '#name')
  if (called.includes('#name')) add(['^', ...called, '$'], (run) => run.includes('#name'))
  for (const w of words) if (w.length > 4) runs.add(`~${w.slice(0, 4)}`)
  return [...runs]
}

let loaded: { m: GateModel; known: Set<string>; at: Map<number, number>; w: Int8Array } | null = null
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export function open(m: GateModel) {
  const p = bytes(m.places)
  return { m, known: new Set(m.words), at: new Map(Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i] | (p[2 * i + 1] << 8), i])), w: new Int8Array(bytes(m.weights).buffer) }
}

/** How likely a line is each kind of request, and talk (`none`): from 0 to 1, together 1. */
export function kindsOf(text: string, names: Iterable<string> = [], by = (loaded ??= open(MODEL as GateModel))): Record<string, number> {
  const { m, known, at, w } = by
  const line = foldSearch(text)
  const mine = runsOf(line, known, soundingLike(line, names)).flatMap((r) => at.get(place(r)) ?? [])
  const scores = m.kinds.map((_, k) => mine.reduce((sum, i) => sum + w[k * at.size + i], 0) * m.scale)
  const top = Math.max(...scores)
  const parts = scores.map((s) => Math.exp(s - top))
  const all = parts.reduce((a, b) => a + b, 0)
  return Object.fromEntries(m.kinds.map((kind, k) => [kind, parts[k] / all]))
}

/**
 * What may be a longer request (`more`) is made of the words a home and an office are full of: days, lists, what is due and
 * what is done. So that counts only from here on. Measured on lines it never saw (docs/voice.md): of longer requests two in
 * a hundred more are held back for it, and of plain talk a sixth less goes out.
 */
const MORE = 0.03
/** How likely a line is any request at all. */
export function forUs(text: string, names: Iterable<string> = [], by?: Parameters<typeof kindsOf>[2]): number {
  const { none = 0, more = 0 } = kindsOf(text, names, by)
  return 1 - none >= MORE ? 1 - none : 1 - none - more
}

/** From here on it is let through, and from here on it is nearly surely a request: the AI is asked at once, and the pet shows that it thinks. */
export const LINE = 0.01
export const LIKELY = 0.5
/** With people talking, or a film on, a line wants this much. */
export const CROWDED = 0.12
