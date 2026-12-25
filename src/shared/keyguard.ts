// Saying why a shortcut did nothing (MAYOR-87). While any program has the cursor in a password box macOS holds back
// every shortcut made of Option with a key that types something (accelerator.ts). A small program on a Mac tells of the
// guard, and while it is up of keys pressed with Option held (src/main/keyguard.swift): how many, never which. This is
// the pure half: when such a press was most likely one of Mayorly's shortcuts, and how often the pet may say so.

export type GuardLine = { guard: boolean } | { running: string[] } | { option: number; since: number | null } | { typed: true } | { windows: { x: number; y: number; width: number; height: number }[] }

/** A line of the helper's, checked; null for anything else. */
export function guardLine(line: string): GuardLine | null {
  let j: Record<string, unknown>
  try {
    const x = JSON.parse(line) as unknown
    if (!x || typeof x !== 'object') return null
    j = x as Record<string, unknown>
  } catch {
    return null
  }
  if (typeof j.guard === 'boolean') return { guard: j.guard }
  if (Array.isArray(j.running)) return { running: j.running.filter((x): x is string => typeof x === 'string') }
  // Where the windows are, asked for by lightning (MAYOR-114).
  if (Array.isArray(j.windows)) {
    return { windows: j.windows.filter((w): w is number[] => Array.isArray(w) && w.length === 4 && w.every((n) => Number.isFinite(n))).map(([x, y, width, height]) => ({ x, y, width, height })) }
  }
  if (typeof j.option === 'number' && Number.isInteger(j.option) && j.option > 0) return { option: j.option, since: typeof j.since === 'number' && j.since >= 0 ? j.since : null }
  return j.typed === true ? { typed: true } : null
}

/** A shortcut is pressed on its own: no key for this long before it... */
export const ALONE_BEFORE_MS = 2000
/** ...and none without Option for this long after. */
export const ALONE_AFTER_MS = 1500

/**
 * The presses with Option held that may be a shortcut tried: 0 when there are none, or somebody is writing. However many:
 * one whose shortcut does nothing tries again, and again, while a cursor moved through a text by its words comes so fast
 * that the helper takes it for writing.
 */
export function triedOf(tries: number, line: GuardLine): number {
  if ('typed' in line) return 0
  if (!('option' in line)) return tries
  return tries ? tries + line.option : line.since !== null && line.since >= ALONE_BEFORE_MS ? line.option : 0
}

const MIN = 60_000
/** The pet's word again: ten minutes after the first, an hour after the second, then once a day. */
const AGAIN_MS = [10 * MIN, 60 * MIN, 24 * 60 * MIN]

/** What the pet has said of it on this computer. */
export interface Told {
  at: number
  times: number
  /** Control has been used with one since. */
  knows: boolean
}

/** As it was kept, or as if nothing had been said. */
export function toldOf(raw: unknown): Told {
  const { at, times, knows } = (raw ?? {}) as Partial<Told>
  const said = typeof at === 'number' && Number.isFinite(at) && Number.isInteger(times) && times! > 0
  return { at: said ? at : 0, times: said ? times! : 0, knows: knows === true }
}

/** Whether the pet says it now. One who has used Control since knows, and hears of it once a day at most. */
export function tellNow({ at, times, knows }: Told, now: number): boolean {
  // The clock was set back.
  if (!times || now < at) return true
  return now - at >= AGAIN_MS[knows ? AGAIN_MS.length - 1 : Math.min(times, AGAIN_MS.length) - 1]
}

/** A panel opened with Control takes the keyboard from the password box, which ends the guard: the same keys close it still. */
const AFTER_MS = 30_000
/** And one who is using Control goes on with it for a while. */
const USED_MS = 10 * MIN
/** Until when the shortcuts answer with Control added, once the guard has gone: `fell` at, and one was last `used` at. */
export const twinsUntil = (fell: number | null, used: number | null): number => Math.max(fell === null ? 0 : fell + AFTER_MS, used === null ? 0 : used + USED_MS)

/** How the keyboard stands on this Mac, for Settings. */
export interface KeyGuardStatus {
  /** Guarded right now; null where nothing here can say. */
  on: boolean | null
  /** Programs running now that use Control and Option themselves, whose keys are left to them, as CONTROL_OPTION_APPS names them. */
  running: string[]
}
