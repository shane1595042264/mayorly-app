import type { Ear, Id, MayorlyState } from './model'

// Several computers in one room may listen for commands (MAYOR-82), and then each of them hears every one. So each says
// in the account whether it listens, and each time it hears a command that it did, whatever it makes of it: the others,
// which heard it too, leave it to the one whose turn it is (main/voice/turns.ts). Pure.

/** This many devices are kept, those heard of last. */
const EARS_CAP = 8

const isEar = (x: unknown): x is Ear => !!x && typeof x === 'object' && Number.isFinite((x as Ear).at) && typeof (x as Ear).on === 'boolean'

/** What two copies know of each device's voice: its own last word of it. */
export function mergeEars(mine: MayorlyState['ears'], theirs: unknown): MayorlyState['ears'] {
  const all: Record<Id, Ear> = { ...mine }
  if (theirs && typeof theirs === 'object') for (const [id, x] of Object.entries(theirs)) if (isEar(x) && !(all[id]?.at >= x.at)) all[id] = x
  const kept = Object.entries(all).sort(([, a], [, b]) => b.at - a.at).slice(0, EARS_CAP)
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** This device's word of its own voice, always later than the one before, also by a clock that was put back: each is news to the others. */
export function tellEar(s: MayorlyState, device: Id, now: number, on: boolean, as?: Ear['as']): MayorlyState['ears'] {
  return mergeEars(s.ears, { [device]: { at: Math.max(now, (s.ears?.[device]?.at ?? 0) + 1), on, ...(as ? { as } : {}) } })
}
