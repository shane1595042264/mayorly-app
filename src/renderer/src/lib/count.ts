// How far a step along a list goes. The key of the step is held and a number typed meanwhile: that many rows from where
// one was, 1 and then 2 being twelve. It is Vim's 4j the other way round, since a number by itself is a tab of the deck;
// whoever would rather have 4j gets that too (Settings, Hotkeys: A number by itself), and a tab with Cmd or Ctrl then.
// The numbers beside the rows (lib/steps.ts) are counted from the same place, so the one read there is the one to type.
// Pure but for what is held.

export type Dir = 'up' | 'down' | 'left' | 'right'

export interface Held {
  /** The key that is down, by its place. */
  code: string
  /** Whose step it is: the list's, or the calendar's days beside it. A number is for that one alone. */
  of?: unknown
  dir: Dir
  /** Where one was before it was pressed: a number counts from there, whatever the key's own repeats have gone since. */
  from: number
  typed: string
}

/** Longer than any list one would count along. */
const MOST = 3

type Key = Pick<KeyboardEvent, 'code' | 'key'>
/** The digit on a key by its place, the keypad's as well: on a French keyboard a digit takes Shift. Null for any other key. */
export function digitOf({ code, key }: Key): string | null {
  const at = /^(?:Digit|Numpad)([0-9])$/.exec(code)
  return at ? at[1] : /^[0-9]$/.test(key) ? key : null
}

/** One more digit; past the longest number the last one stands as it is. */
export const typedOn = (typed: string, digit: string): string => (typed.length >= MOST ? typed : (typed + digit).replace(/^0+(?=\d)/, ''))

/** Which row that is, of so many: never past an end. Nothing picked counts from before the first, so 4 is the fourth. */
export function rowAfter(from: number, dir: Dir, by: number, of: number): number {
  if (of < 1) return -1
  if (by === 0) return from
  return dir === 'down' || dir === 'right' ? Math.min(from + by, of - 1) : Math.max(from - by, 0)
}

/** Which row it is so many steps from one that way; the one itself where there is none. */
export type Reach = (from: number, dir: Dir, by: number) => number

/**
 * How many steps it is to each row from there, by its place, as it is typed: none for the row itself nor for one no single
 * way leads to. `grid`: laid out as one, where a step goes to the nearest that way.
 */
export function stepsFrom(from: number, of: number, reach: Reach, grid: boolean): Map<number, number> {
  const to = new Map<number, number>()
  if (!grid) {
    for (let i = 0; i < of; i++) if (i !== from && Math.abs(i - from) < 1000) to.set(i, Math.abs(i - from))
    return to
  }
  for (const dir of ['down', 'up', 'right', 'left'] as const) {
    let last = from
    for (let by = 1; by < 100; by++) {
      const row = reach(from, dir, by)
      if (row === last || row < 0) break
      if (row !== from && !to.has(row)) to.set(row, by)
      last = row
    }
  }
  return to
}

// ---- what is held or typed now, in the one list the keys are in ----

let held: Held | null = null
/** A number typed ahead of its step, where a number by itself is one. */
let ahead = ''
const subs = new Set<() => void>()
const told = () => { for (const f of subs) f() }
/** Told as a count begins, grows and ends. */
export const onCount = (fn: () => void): (() => void) => { subs.add(fn); return () => void subs.delete(fn) }

/** The number so far, to show; empty with none. */
export const countSoFar = (): string => held?.typed || ahead
/** A step's key is down, so a digit is how far and no tab. */
export const holding = (): Held | null => held

export function hold(h: Held | null) {
  if (held === h) return
  held = h
  told()
}
export function countOn(digit: string): number {
  if (!held) return 0
  held = { ...held, typed: typedOn(held.typed, digit) }
  told()
  return Number(held.typed)
}
export function countAhead(digit: string) {
  ahead = typedOn(ahead, digit)
  told()
}
/** The number typed ahead, for the step that comes now, and gone with it; 0 without one. */
export function takeAhead(): number {
  const n = Number(ahead)
  dropCount()
  return n
}
/** Whether there was a number to let go of: Escape asks before it closes anything. */
export function dropCount(): boolean {
  if (!ahead) return false
  ahead = ''
  told()
  return true
}
