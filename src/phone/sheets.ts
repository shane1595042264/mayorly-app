// The sheets open now, the last opened on top. Escape closes only the top one, and a screenshot
// taken while one is up offers itself as feedback once they have gone, since a toast sits under sheets.

const open: symbol[] = []
const whenNone = new Set<() => void>()

/** Called each time the last open sheet leaves. */
export function onNoSheets(fn: () => void): () => void {
  whenNone.add(fn)
  return () => void whenNone.delete(fn)
}

/** A sheet arrived; it is on top until another arrives or it leaves. */
export function sheetOpened(): symbol {
  const id = Symbol('sheet')
  open.push(id)
  return id
}

/** A sheet left (its exit began). */
export function sheetClosed(id: symbol) {
  const i = open.indexOf(id)
  if (i < 0) return
  open.splice(i, 1)
  if (open.length === 0) whenNone.forEach((fn) => fn())
}

export const isTopSheet = (id: symbol) => open[open.length - 1] === id
export const anySheet = () => open.length > 0
