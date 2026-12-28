import { useRef } from 'react'

/**
 * The same object at every drawing, with the latest in it. A row that is not drawn again holds on to what it was given
 * last: given this, it neither acts on what was, nor keeps an account of an hour ago in memory.
 */
export function useHeld<T extends object>(is: T): T {
  const held = useRef<T>(null)
  held.current ??= {} as T
  return Object.assign(held.current, is)
}

/** The same thing as far as its own fields go: `reduce` copies a task it did not change, and shares what hangs on it. */
export function sameFields<T extends object>(a: T, b: T): boolean {
  if (a === b) return true
  const [x, y] = [Object.keys(a), Object.keys(b)] as (keyof T)[][]
  return x.length === y.length && x.every((k) => Object.is(a[k], b[k]) && Object.hasOwn(b, k))
}
