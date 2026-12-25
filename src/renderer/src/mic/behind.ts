// How far behind the microphone its page has fallen (MAYOR-94). The page plays nothing, so it goes by a clock of its own,
// which stands still for a moment whenever the computer hiccups and never makes that up, while the microphone goes on.
// What was heard meanwhile waits in the browser, ten pieces of it at most: on 2026-12-24 everything said was heard a sixth
// of a second later within the hour, and from then on each hiccup loses a piece of what is said. So another tap begins at
// the same microphone beside the first (mic.ts). It is not late, and once the last that the late one gave is found in what
// the new one has, that one goes on from there: nothing is lost in between, whoever is speaking. Pure.
import { WINDOW } from '../../../main/voice/listener'

/** So far behind, in ms, it is worth beginning anew, but not again for so long. */
export const BEHIND = 60
export const AGAIN = 60_000
/** Best in a quiet moment, since the two are put together to within a sixtieth of a second: nothing louder than the room for so many windows, a second. With music on there is none, and it waits for so long, in ms. */
export const STILL = 31
export const PATIENT = 20_000
/** Not found in there after so long, in ms, it is given up, and tried again after so long at the soonest. */
export const GIVES_UP = 3_000
export const RETRY = 15_000
/** How far back it may be, in samples: ten pieces of what the microphone gives. */
const BACK = 8_000
/** It is alike by so much there. Not wholly: the two may take their samples a third of one apart. */
const ALIKE = 0.93
/** A vowel is nearly as alike one turn of the voice later, so many samples or more: with a second place as good as that it waits for the next sound, but no longer than so, in ms. */
const TURN = 30
const AS_GOOD = 0.01
export const UNSURE = 1_000
/** As energy a sample: the microphone is switched off, and one nothing is as good as another. */
const NOTHING = 1e-12
/** Both sides go in steps, 10 to 30 ms at once, so it takes so many looks: the least of them is what waits. */
const LOOKS = 8

export class Behind {
  private readonly last: number[] = []
  /** The least that ever waited: something always does. */
  private least = Infinity

  /** What the microphone has given so far and what the page has taken, in ms. Gives how far behind that is. */
  take(given: number, taken: number): number {
    this.last.push(given - taken)
    if (this.last.length < LOOKS) return 0
    if (this.last.length > LOOKS) this.last.shift()
    const now = Math.min(...this.last)
    this.least = Math.min(this.least, now)
    return now - this.least
  }
}

/** Without the high pitches, which are another thing a third of a sample later. */
const low = (x: Float32Array) => x.map((v, i) => v + (x[i - 1] ?? 0) + (x[i - 2] ?? 0) + (x[i - 3] ?? 0))

/**
 * Where in `since`, all that a tap has given, the last window ends that another one at the same microphone gave: from
 * there on it goes on after that one. Null while that is not in there, or, unless `any` will do, may be in two places.
 */
export function joins(last: Float32Array, since: Float32Array, any = false): number | null {
  const [a, all] = [low(last), low(since)]
  const n = a.length
  let its = 0
  for (const x of a) its += x * x
  if (its < NOTHING * n) return since.length
  // The first few have nothing before them to be held against.
  const from = Math.max(3, all.length - n - BACK)
  const alikes = new Float32Array(Math.max(0, all.length - n - from + 1))
  let best = 0
  for (let k = from; k + n <= all.length; k++) {
    let [both, size] = [0, 1e-20]
    for (let i = 3; i < n; i++) {
      both += a[i] * all[k + i]
      size += all[k + i] * all[k + i]
    }
    alikes[k - from] = both / Math.sqrt(size * its)
    if (alikes[k - from] > alikes[best]) best = k - from
  }
  if (!(alikes[best] >= ALIKE)) return null
  if (!any && alikes.some((x, i) => Math.abs(i - best) >= TURN && x > alikes[best] - AS_GOOD)) return null
  return from + best + n
}

/** What the new one has given from there on, in whole windows: a few samples left out, or given twice, whichever is less. */
export function rest(since: Float32Array, at: number): Float32Array {
  const over = (since.length - at) % WINDOW
  return since.subarray(over <= WINDOW / 2 ? at + over : at + over - WINDOW)
}
