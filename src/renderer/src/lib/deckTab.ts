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
let section: string | null = null
/** The deck on Settings, at one of its areas ('voice'): the window with an AI's answer has nobody to ask. `title`: the section to show there. */
export function requestSettings(id: string, title?: string) {
  area = id
  section = title ?? null
  requestDeckTab('Settings')
}
/** The section asked for, once. */
export function takeSettingsSection(): string | null {
  const t = section
  section = null
  return t
}

let ledger: string | null = null
/** The Shelf, with that ledger open. */
export function requestLedger(id: string) {
  ledger = id
  requestDeckTab('Shelf')
}
export function takeLedger(): string | null {
  const l = ledger
  ledger = null
  return l
}

let news = false
/** The card with what changed. */
export function requestNews() {
  news = true
  requestDeckTab('Settings')
}
export function takeNews(): boolean {
  const n = news
  news = false
  return n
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
