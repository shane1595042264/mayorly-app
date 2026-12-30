import { useEffect, useRef } from 'react'

// What Escape lets go of before it closes the deck, one at a time: a sheet or a form that is open, then the rows marked in
// a list, to be changed all at once. The deck asks here first.

let drop: (() => void) | null = null
/** The list with marks says how to let go of them; null once it has none. */
export const holdMarks = (fn: (() => void) | null) => { drop = fn }
/** Escape: whether there were marks to let go of. */
export function dropMarks(): boolean {
  if (!drop) return false
  drop()
  return true
}

const open: { current: () => void }[] = []
/** For as long as something is open that Escape closes before the deck. The one opened last goes first. */
export function useEscape(on: boolean, close: () => void) {
  const now = useRef(close)
  now.current = close
  useEffect(() => {
    if (!on) return
    open.push(now)
    return () => void open.splice(open.indexOf(now), 1)
  }, [on])
}
/** Escape: whether there was something open to close. */
export function closeOne(): boolean {
  const last = open[open.length - 1]
  last?.current()
  return !!last
}
