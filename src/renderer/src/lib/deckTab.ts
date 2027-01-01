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

let card: string | null = null
/** The AI tab, with the keys on that card: a plan's, or that of Mayorly's own key ('house'). */
export function requestAiCard(id: string) {
  card = id
  requestDeckTab('AI')
}
export function takeAiCard(): string | null {
  const c = card
  card = null
  return c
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

let heading: { ledger: string; id: string | null; at: number } | null = null
const headings = new Set<() => void>()
/** That ledger's page at one of its sections, or with the box for a new one open (null). */
export function requestHeading(ledger: string, id: string | null) {
  heading = { ledger, id, at: Date.now() }
  requestLedger(ledger)
  headings.forEach((f) => f())
}
export const onHeading = (f: () => void) => (headings.add(f), () => void headings.delete(f))
/** What was asked for on that ledger's page, once; undefined for nothing. */
export function takeHeading(ledger: string): string | null | undefined {
  if (heading?.ledger !== ledger) return undefined
  const { id, at } = heading
  heading = null
  return Date.now() - at < 3000 ? id : undefined
}

/** The ledger whose page is up, and when it went; the box with everything in it takes the place of the deck. */
let up: { id: string; gone: number | null } | null = null
export const ledgerUp = (id: string | null) => { up = id ? { id, gone: null } : up && { ...up, gone: Date.now() } }
export const openLedger = (): string | null => (up && (up.gone === null || Date.now() - up.gone < 1000) ? up.id : null)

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
