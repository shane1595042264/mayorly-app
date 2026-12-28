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
/** That ledger's card for sharing it, wherever its Share button is or is about to be. */
let share: string | null = null
const shares = new Set<() => void>()
export function requestShare(id: string) {
  share = id
  shares.forEach((f) => f())
}
export const onShare = (f: () => void) => (shares.add(f), () => void shares.delete(f))
export const takeShare = (id: string): boolean => share === id && ((share = null), true)
export function takeLedger(): string | null {
  const l = ledger
  ledger = null
  return l
}

const whole = new Set<() => void>()
let wholeAt = 0
/** The flow with all of it on the page, whatever view, search or card was up there; the page may only be on its way. */
export function requestWholeFlow() {
  wholeAt = Date.now()
  for (const f of whole) f()
}
export function onWholeFlow(fn: () => void): () => void {
  if (Date.now() - wholeAt < 3000) fn()
  whole.add(fn)
  return () => void whole.delete(fn)
}

let viewWanted: { name: string; at: number } | null = null
const views = new Set<() => void>()
/** The flow in one of the views kept (settings.views). */
export function requestFlowView(name: string) {
  viewWanted = { name, at: Date.now() }
  requestDeckTab('Flow')
  for (const f of views) f()
}
/** The view asked for, once, now and as long as the page is up. */
export function onFlowView(fn: (name: string) => void): () => void {
  const take = () => {
    const w = viewWanted
    viewWanted = null
    if (w && Date.now() - w.at < 3000) fn(w.name)
  }
  take()
  views.add(take)
  return () => void views.delete(take)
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
