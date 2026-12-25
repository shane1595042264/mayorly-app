// A tab the deck should open on, asked for from outside it (the schedule hotkey): the app opens
// the deck, and the deck turns to the tab, whether it was open already or opens for it.

let pending: string | null = null
const subs = new Set<(tab: string) => void>()

export function requestDeckTab(tab: string) {
  pending = tab
  for (const f of subs) f(tab)
}

/** The tab asked for, once; null when nothing waits. */
export function takeDeckTab(): string | null {
  const t = pending
  pending = null
  return t
}

let area: string | null = null
/** The deck on Settings, at one of its areas ('voice'): the window with an AI's answer has nobody to ask. */
export function requestSettings(id: string) {
  area = id
  requestDeckTab('Settings')
}
export function takeSettingsArea(): string | null {
  const a = area
  area = null
  return a
}

export function onDeckTab(fn: (tab: string) => void): () => void {
  subs.add(fn)
  return () => void subs.delete(fn)
}
