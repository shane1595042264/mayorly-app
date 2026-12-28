export { agoLabel } from '../shared/ago'
import { linkOf } from '@core/calevents'
import { choresOf, type Level, type MayorlyState } from '@core/index'
import { oftenText } from '../shared/chores'

// What was added lately, newest first, and where each thing is now: a line the clerk sorted out of
// the tray shows its ledger the moment it moves, an appointment its time on the calendar.

/** How far back the shelf looks. */
export const RECENT_DAYS = 7
const DAY = 86_400_000

export type Recent =
  | { kind: 'entry'; id: string; title: string; at: number; ledgerId: string | null; sectionId: string | null; level: Level | null; done: boolean; guess: boolean }
  | { kind: 'couch'; id: string; title: string; at: number }
  | { kind: 'chore'; id: string; title: string; at: number; often: string }
  | { kind: 'event'; id: string; title: string; at: number; start: number }

/** The newest things added in the last week: entries wherever they are now, couch items, chores, and events of yours. */
export function recentlyAdded(s: MayorlyState, now: number, n = 5): Recent[] {
  const since = now - RECENT_DAYS * DAY
  return listed(s, (x) => x.createdAt >= since).slice(0, n)
}

/** Those of these ids that are still there, whatever each has become. */
export const recentOf = (s: MayorlyState, ids: string[]): Recent[] => listed(s, (x) => ids.includes(x.id))

function listed(s: MayorlyState, is: (x: { id: string; createdAt: number }) => boolean): Recent[] {
  const out: Recent[] = []
  for (const e of s.entries) {
    if (!is(e)) continue
    // A best guess is still the clerk's while the entry sits where it put it.
    const guess = e.clerkFiled?.confidence === 'unsure' && e.clerkFiled.ledgerId === e.ledgerId && e.ledgerId !== null
    out.push({ kind: 'entry', id: e.id, title: e.title, at: e.createdAt, ledgerId: e.ledgerId, sectionId: e.sectionId ?? null, level: e.level ?? null, done: e.doneAt !== null, guess })
  }
  for (const x of s.leisure) if (x.archivedAt === null && is(x)) out.push({ kind: 'couch', id: x.id, title: x.title, at: x.createdAt })
  for (const c of choresOf(s)) if (is(c)) out.push({ kind: 'chore', id: c.id, title: c.title, at: c.createdAt, often: c.repeat ? oftenText(c) : '' })
  // Pins are blocks moved by hand, not things added, and so is one of a series that was changed; the clerk's placements are its own.
  for (const ev of s.calendar.events) if (ev.origin === 'user' && ev.entryId === null && is(ev) && !linkOf(ev.id)) out.push({ kind: 'event', id: ev.id, title: ev.title, at: ev.createdAt, start: ev.start })
  return out.sort((a, b) => b.at - a.at || a.title.localeCompare(b.title))
}
