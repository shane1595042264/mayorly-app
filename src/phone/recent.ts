import type { MayorlyState } from '@core/index'

// What was added lately, newest first, and where each thing is now: a line the clerk sorted out of
// the tray shows its ledger the moment it moves, an appointment its time on the calendar.

/** How far back the shelf looks. */
export const RECENT_DAYS = 7
const DAY = 86_400_000

export type Recent =
  | { kind: 'entry'; id: string; title: string; at: number; ledgerId: string | null; done: boolean; guess: boolean }
  | { kind: 'couch'; id: string; title: string; at: number }
  | { kind: 'event'; id: string; title: string; at: number; start: number }

/** The newest things added in the last week: entries wherever they are now, couch items, and events of yours. */
export function recentlyAdded(s: MayorlyState, now: number, n = 5): Recent[] {
  const since = now - RECENT_DAYS * DAY
  const out: Recent[] = []
  for (const e of s.entries) {
    if (e.createdAt < since) continue
    // A best guess is still the clerk's while the entry sits where it put it.
    const guess = e.clerkFiled?.confidence === 'unsure' && e.clerkFiled.ledgerId === e.ledgerId && e.ledgerId !== null
    out.push({ kind: 'entry', id: e.id, title: e.title, at: e.createdAt, ledgerId: e.ledgerId, done: e.doneAt !== null, guess })
  }
  for (const x of s.leisure) if (x.archivedAt === null && x.createdAt >= since) out.push({ kind: 'couch', id: x.id, title: x.title, at: x.createdAt })
  // Pins are blocks moved by hand, not things added; the clerk's placements are its own.
  for (const ev of s.calendar.events) if (ev.origin === 'user' && ev.entryId === null && ev.createdAt >= since) out.push({ kind: 'event', id: ev.id, title: ev.title, at: ev.createdAt, start: ev.start })
  return out.sort((a, b) => b.at - a.at || a.title.localeCompare(b.title)).slice(0, n)
}

/** How long ago, as a row says it: just now, 5 min ago, 2 h ago, yesterday, 3 days ago. */
export function agoLabel(at: number, now: number): string {
  const min = Math.floor(Math.max(0, now - at) / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}
