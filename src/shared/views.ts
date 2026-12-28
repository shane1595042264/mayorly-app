import { entryTomatoes, foldSearch, leisureSpentMs, oftenSaid, openFlow, placeSaid, sectionOf, type Entry, type Ledger, type LeisureItem, type MayorlyState, waitSaid } from '../core/index'

// What is in Mayorly as somebody outside it is told: the connector's tools (server/src/connector/) and the AI that reads
// a longer request said out loud (more.ts). Pure: views of the document, in the account's own zone.

/** A refusal the agent reads: what went wrong and what to do instead. */
export class ToolError extends Error {}

export function zoneOf(s: MayorlyState): string {
  const tz = s.settings.calendar?.tz
  try {
    if (tz) new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function parts(t: number, tz: string) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t))
  const g = (k: string) => Number(p.find((x) => x.type === k)?.value ?? 0)
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour'), min: g('minute'), s: g('second') }
}

/** Midnight of a calendar day in a zone, as an instant. */
export function midnightIn(y: number, m: number, d: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d)
  const offset = (t: number) => {
    const p = parts(t, tz)
    return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(t / 1000) * 1000
  }
  const first = guess - offset(guess)
  return guess - offset(first)
}

/** A time as a person in that zone reads it: "Sat, Dec 12, 14:05". */
export function when(t: number | null | undefined, tz: string): string | null {
  if (t === null || t === undefined || !Number.isFinite(t)) return null
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t))
}

export const minutes = (ms: number | null) => (ms === null ? null : Math.round(ms / 60_000))
export const ledgerOf = (s: MayorlyState, id: string | null) => (id ? s.ledgers.find((l) => l.id === id) ?? null : null)
export const ledgerRef = (l: Ledger | null) => (l ? { id: l.id, code: l.code, name: l.name } : null)

/** The entries and couch items the desk holds: on it, parked, or behind a rest. */
export function deskIds(s: MayorlyState): Set<string> {
  const d = s.desk
  return new Set([d.block?.entryId, d.block?.leisureId, d.holster?.block.entryId, d.holster?.block.leisureId, d.restTask?.block.entryId, d.restTask?.block.leisureId].filter((x): x is string => !!x))
}

export function taskTitle(s: MayorlyState, id: string | null | undefined): string | null {
  if (!id) return null
  return s.entries.find((e) => e.id === id)?.title ?? s.leisure.find((x) => x.id === id)?.title ?? null
}

export function entryOut(s: MayorlyState, e: Entry, now: number, onDesk: Set<string>) {
  const tz = zoneOf(s)
  return {
    id: e.id,
    title: e.title,
    ledger: ledgerOf(s, e.ledgerId)?.code ?? null,
    ...(sectionOf(s, e) ? { section: sectionOf(s, e)!.name } : {}),
    ...(e.level ? { priority: e.level } : {}),
    estimate_min: e.estimateMin,
    due: when(e.due ?? null, tz),
    ...(e.remindAt ? { remind_at: when(e.remindAt, tz) } : {}),
    ...(e.alarm ? { alarm: true } : {}),
    // Its name and no more: where that is stays in the account.
    ...(e.place ? { place: placeSaid(e.place) } : {}),
    ...(e.repeat ? { repeat: oftenSaid(e.repeat) } : {}),
    ...(e.tags?.length ? { tags: e.tags } : {}),
    ...(e.wait ? { waiting: waitSaid(s, e.wait) } : {}),
    ...(e.next ? { next_step: e.next } : {}),
    tomatoes: Math.floor(entryTomatoes(s, e.id, now) * 10) / 10,
    on_desk: onDesk.has(e.id),
    // What they are called and no more: nobody outside the account is handed a picture or a file.
    ...(e.files?.length ? { files: e.files.map((f) => f.name) } : {}),
    ...(e.notes ? { notes: e.notes.length > 300 ? `${e.notes.slice(0, 299)}…` : e.notes } : {}),
    ...(e.subtasks?.length ? { checklist: `${e.subtasks.filter((x) => x.done).length} of ${e.subtasks.length} done` } : {}),
  }
}

/** A time the tools take back: "2026-12-14T17:00", in the account's zone. */
export function local(t: number | null | undefined, tz: string): string | null {
  if (t === null || t === undefined || !Number.isFinite(t)) return null
  const p = parts(t, tz)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.min)}`
}

const drawerOut = (x: Entry | LeisureItem) => ({
  notes: x.notes ?? '',
  checklist: (x.subtasks ?? []).map((t) => ({ id: t.id, text: t.text, done: t.done })),
  switch_rules: x.cues ?? [],
  watch_stream: x.watch ?? 'by the rules',
  next_step: x.next ?? '',
  ...(x.files?.length ? { files: x.files.map((f) => f.name) } : {}),
})

/** Everything mayorly_update_entry can change, as it is now. */
export function entryFull(s: MayorlyState, e: Entry, now: number) {
  const tz = zoneOf(s)
  const at = openFlow(s).findIndex((x) => x.id === e.id)
  return {
    id: e.id,
    title: e.title,
    ledger: ledgerRef(ledgerOf(s, e.ledgerId)) ?? 'tray',
    section: sectionOf(s, e)?.name ?? null,
    state: e.doneAt === null ? 'open' : 'cleared',
    ...(e.doneAt === null ? (at < 0 ? {} : { position: at + 1 }) : { cleared: local(e.doneAt, tz) }),
    estimate_min: e.estimateMin,
    due: local(e.due, tz),
    not_before: local(e.notBefore, tz),
    remind_at: local(e.remindAt, tz),
    alarm: !!e.alarm,
    place: e.place ? placeSaid(e.place) : null,
    repeat: e.repeat ? oftenSaid(e.repeat) : 'once',
    up_next: !!e.rush,
    priority: e.level ?? null,
    tags: e.tags ?? [],
    waiting: e.wait ? waitSaid(s, e.wait) : null,
    one_piece: e.splittable === false,
    session_min: e.minChunkMin ?? null,
    session_max: e.maxChunkMin ?? null,
    off_calendar: !!e.offCalendar,
    ...drawerOut(e),
    tomatoes: Math.floor(entryTomatoes(s, e.id, now) * 10) / 10,
    on_desk: deskIds(s).has(e.id),
  }
}

/** Everything mayorly_update_couch_item can change, as it is now. */
export function couchFull(s: MayorlyState, x: LeisureItem, now: number) {
  return { id: x.id, title: x.title, state: x.archivedAt === null ? 'on the list' : 'removed', ...drawerOut(x), minutes: minutes(leisureSpentMs(s, x.id, now)), on_desk: deskIds(s).has(x.id) }
}

/** A ledger named by the agent: its code, its name, or its id; "tray" is the entries filed nowhere. */
export function findLedger(s: MayorlyState, name: string): Ledger | 'tray' | null {
  const q = foldSearch(name)
  if (!q) return null
  if (q === 'tray' || q === 'inbox') return 'tray'
  return s.ledgers.find((l) => l.id === name || foldSearch(l.code) === q) ?? s.ledgers.find((l) => foldSearch(l.name) === q) ?? s.ledgers.find((l) => foldSearch(l.name).includes(q)) ?? null
}
