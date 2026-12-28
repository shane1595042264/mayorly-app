// Rows marked in a list, to be changed all at once. Escape lets go of them before it closes the deck, so the deck asks
// here first; and the bar that offers Undo gives way to the strip with what can be done to them.

let drop: (() => void) | null = null
/** The list with marks says how to let go of them; null once it has none. */
export const holdMarks = (fn: (() => void) | null) => { drop = fn }
/** Escape: whether there were marks to let go of. */
export function dropMarks(): boolean {
  if (!drop) return false
  drop()
  return true
}
