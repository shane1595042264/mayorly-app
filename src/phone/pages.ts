import { android } from './android'
import { useSyncExternalStore } from 'react'
import type { FlowSide } from './flowlist'

// The page the Ledgers tab has open over its shelf: a ledger or the tray, the whole flow, what is over (cleared and
// deleted) or the record. Kept here while the app runs, so leaving the tab and coming back finds it, and so another
// place can open one: the Desk its flow and its record, the search what it found among the cleared.

export type Page =
  | { kind: 'ledger'; id: string | null }
  | { kind: 'flow'; side: FlowSide }
  | { kind: 'past'; side: 'cleared' | 'trash'; words: string }
  | { kind: 'record' }

const under: Page[] = []
let page: Page | null = null
const subs = new Set<() => void>()
export function setPage(to: Page | null) {
  if (!to) under.length = 0
  else if (android && page && pageKey(page) !== pageKey(to)) under.push(page)
  page = to
  subs.forEach((f) => f())
}
export const usePage = (): Page | null => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => page)

/** One page is another when it is about something else; a side turned, or words typed into its search, are the same page. */
export const pageKey = (p: Page | null): string => (!p ? 'shelf' : p.kind === 'ledger' ? `ledger-${p.id ?? 'tray'}` : p.kind)

/** Opened from another place: App takes the person to the tab as well. */
let visit: ((to: Page) => void) | null = null
export const onVisit = (f: (to: Page) => void) => {
  visit = f
  return () => void (visit = null)
}
let came = false
export const visitPage = (to: Page) => {
  came = true
  visit?.(to)
}
/** Whether the page that is coming up was opened from another place, asked once: its title is where to read on. */
export const justVisited = () => {
  const is = came
  came = false
  return is
}

export function pageBack(): boolean {
  if (!page) return false
  page = under.pop() ?? null
  subs.forEach((f) => f())
  return true
}
