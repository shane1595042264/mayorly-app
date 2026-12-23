// Whose voice it was (MAYOR-82). The speaker model turns a voice into 256 numbers that come out much alike for one
// person whatever is said; what is kept of a person is their mean, on this computer only and sealed (index.ts).
// Pure: the numbers in, a likeness and a yes or no out.
import type { VoiceSettings } from '../../core/index'

export interface Voiceprint {
  mean: number[]
  /** How many sayings it is the mean of. */
  n: number
}

const unit = (v: readonly number[]): number[] => {
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1
  return v.map((x) => x / n)
}

/** One voice from a few sayings of it. */
export function voiceprint(sayings: number[][]): Voiceprint {
  const all = sayings.map(unit)
  return { mean: unit(all[0].map((_, i) => all.reduce((a, v) => a + v[i], 0) / all.length)), n: all.length }
}

/** 1 the same voice, 0 nothing alike. */
export function likeness(p: Voiceprint, who: readonly number[]): number {
  const v = unit(who)
  return p.mean.reduce((a, x, i) => a + x * (v[i] ?? 0), 0)
}

/** How alike a command must sound to be this voice's: less of it says less about whose it is. From 2,700 recordings of ten voices, near and across a kitchen: 97% of one's own pass, and under 10% of another's. */
const ALIKE: [ms: number, least: number][] = [[500, 0.33], [900, 0.38], [Infinity, 0.47]]
const MORE: Record<VoiceSettings['sure'], number> = { eager: 0, steady: 0.05, careful: 0.1 }

export function isMine(like: number, ms: number, sure: VoiceSettings['sure']): boolean {
  return like >= ALIKE.find(([most]) => ms < most)![1] + MORE[sure]
}

/** Two pieces of talk in one room, one of them two seconds long and the other a command: this alike, they are one person's. */
const SAME = 0.35

export const sameVoice = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => likeness(voiceprint([Array.from(a)]), Array.from(b)) >= SAME

/** A saying this alike was surely theirs, and teaches it the room and the distance it was said from. */
const SURELY = 0.62
/** Past this many the mean moves as slowly as if there were no more. */
const KEPT = 40

export function learned(p: Voiceprint, who: readonly number[]): Voiceprint {
  if (likeness(p, who) < SURELY) return p
  const v = unit(who)
  const n = Math.min(p.n, KEPT)
  return { mean: unit(p.mean.map((x, i) => (x * n + v[i]) / (n + 1))), n: p.n + 1 }
}
