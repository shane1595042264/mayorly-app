// The sheets open now, the last opened on top. Escape closes only the top one, and a screenshot
// taken while one is up offers itself as feedback once they have gone, since a toast sits under sheets.
// What lies under the top one is out of reach meanwhile, for VoiceOver, for Tab and for a click: aria-modal
// alone asks a reader to stay in the sheet, and keeps no key out of the page.

interface Open { id: symbol; layer: HTMLElement | null }
const open: Open[] = []
const whenNone = new Set<() => void>()

/** The page under all of them: the places' screens, their bar, and what stands over it while rows are marked. */
const UNDER = '.stage, .tabbar, .mark-bar'

/** Under the top sheet nothing is reached; with none open the page is again. Asked for anew each time, so whichever way a sheet went, the last one leaves nothing behind. */
function settle() {
  if (typeof document === 'undefined') return
  const top = open[open.length - 1]
  for (const x of open) if (x.layer) x.layer.inert = x !== top
  for (const el of document.querySelectorAll<HTMLElement>(UNDER)) el.inert = !!top
}

/** Called each time the last open sheet leaves. */
export function onNoSheets(fn: () => void): () => void {
  whenNone.add(fn)
  return () => void whenNone.delete(fn)
}

/** A sheet arrived; it is on top until another arrives or it leaves. */
export function sheetOpened(): symbol {
  const id = Symbol('sheet')
  open.push({ id, layer: null })
  return id
}

/** It has the focus by now, so what is under it can go out of reach: earlier, and what opened it would have lost the focus unseen, with nothing to give it back to. */
export function sheetCovers(id: symbol, layer: HTMLElement | null) {
  const me = open.find((x) => x.id === id)
  if (me) me.layer = layer
  settle()
}

/** A sheet left (its exit began). What it covered is there again before the focus goes back to it. */
export function sheetClosed(id: symbol) {
  const i = open.findIndex((x) => x.id === id)
  if (i < 0) return
  open.splice(i, 1)
  settle()
  if (open.length === 0) whenNone.forEach((fn) => fn())
}

export const isTopSheet = (id: symbol) => open[open.length - 1]?.id === id
export const topLayer = () => open[open.length - 1]?.layer
export const anySheet = () => open.length > 0
