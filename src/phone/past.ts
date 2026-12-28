import { couchTomatoes, entrySpentMs, entryTomatoes, foldSearch, leisureSpentMs, startOfDay, startOfDayIn, TRASH_KEEP_MS, type Id, type MayorlyState, type Subtask } from '@core/index'

// What is over, for the phone's history and its search: everything cleared, by day, and what was thrown away. The part
// with no screen. What was done goes by the phone's own clock, as the Desk's Today does; what is planned goes by the
// calendar's.

/** One thing that was cleared, or thrown away, whichever list it was on. */
export interface Past {
  id: Id
  kind: 'entry' | 'couch'
  title: string
  /** When it was cleared; in the trash, when it was deleted. */
  at: number
  ledgerId: Id | null
  notes?: string
  subtasks?: Subtask[]
}

const newest = (a: Past, b: Past) => b.at - a.at || (a.id < b.id ? -1 : 1)

/** Everything cleared, the last first: tasks of every ledger, and what was finished on the couch. */
export function clearedOnes(s: Pick<MayorlyState, 'entries' | 'leisure'>): Past[] {
  const out: Past[] = []
  for (const e of s.entries) if (e.doneAt !== null) out.push({ id: e.id, kind: 'entry', title: e.title, at: e.doneAt, ledgerId: e.ledgerId, notes: e.notes, subtasks: e.subtasks })
  for (const x of s.leisure) if (x.archivedAt !== null && x.doneAt) out.push({ id: x.id, kind: 'couch', title: x.title, at: x.doneAt, ledgerId: null, notes: x.notes, subtasks: x.subtasks })
  return out.sort(newest)
}

/** What was deleted and can still be had back, the last first; and what was taken off the couch list, which nothing throws away. */
export function thrownOnes(s: Pick<MayorlyState, 'trash' | 'leisure'>, now: number): Past[] {
  const out: Past[] = []
  // Past its days it is gone for good at the next deletion anywhere, so it is not offered any more.
  for (const e of s.trash) if (now - e.deletedAt < TRASH_KEEP_MS) out.push({ id: e.id, kind: 'entry', title: e.title, at: e.deletedAt, ledgerId: e.ledgerId, notes: e.notes, subtasks: e.subtasks })
  for (const x of s.leisure) if (x.archivedAt !== null && !x.doneAt) out.push({ id: x.id, kind: 'couch', title: x.title, at: x.archivedAt, ledgerId: null, notes: x.notes, subtasks: x.subtasks })
  return out.sort(newest)
}

/** Those that hold every word looked for, in the title, the notes, the checklist or the name of where it was. */
export function withWords(s: Pick<MayorlyState, 'ledgers'>, list: Past[], words: string): Past[] {
  const all = foldSearch(words).split(' ').filter(Boolean)
  if (!all.length) return list
  const names = new Map(s.ledgers.map((l) => [l.id, `${l.name} ${l.code}`]))
  return list.filter((x) => {
    const where = x.kind === 'couch' ? 'couch' : (x.ledgerId && names.get(x.ledgerId)) || 'tray'
    const text = foldSearch([x.title, x.notes ?? '', ...(x.subtasks ?? []).map((t) => t.text), where].join('\n'))
    return all.every((w) => text.includes(w))
  })
}

/** The day a moment falls on, by the account's zone. */
const began = (t: number, tz: string): number => (tz ? startOfDayIn(t, tz) : startOfDay(t))

/** Today, Yesterday, Wednesday, December 23, and with its year once that is another one. */
export function pastDay(day: number, now: number, tz = ''): string {
  const today = began(now, tz)
  if (day === today) return 'Today'
  // Twelve hours before today began is yesterday, whatever the clocks did in the night.
  if (day === began(today - 12 * 3_600_000, tz)) return 'Yesterday'
  const zone = tz ? { timeZone: tz } : {}
  const yearOf = (t: number) => new Intl.DateTimeFormat('en', { year: 'numeric', ...zone }).format(t)
  return new Intl.DateTimeFormat(undefined, { ...(yearOf(day) !== yearOf(now) ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'long', month: 'long', day: 'numeric' }), ...zone }).format(day)
}

/** A list that is in the order of its times, as the days it falls on. */
export function byDay(list: Past[], now: number, tz = ''): { day: number; title: string; items: Past[] }[] {
  const out: { day: number; title: string; items: Past[] }[] = []
  for (const x of list) {
    const day = began(x.at, tz)
    const last = out[out.length - 1]
    if (last?.day === day) last.items.push(x)
    else out.push({ day, title: pastDay(day, now, tz), items: [x] })
  }
  return out
}

/** What one took: the time on it and what ripened in that, over its whole life. */
export const tookOf = (s: MayorlyState, x: Pick<Past, 'id' | 'kind'>, now: number): { ms: number; tomatoes: number } =>
  x.kind === 'couch' ? { ms: leisureSpentMs(s, x.id, now), tomatoes: couchTomatoes(s, x.id, now) } : { ms: entrySpentMs(s, x.id, now), tomatoes: entryTomatoes(s, x.id, now) }

/** Whole days until something in the trash is gone for good, the one it is in included. */
export const daysLeft = (deletedAt: number, now: number): number => Math.max(0, Math.ceil((deletedAt + TRASH_KEEP_MS - now) / 86_400_000))
export const daysLeftSaid = (n: number): string => (n <= 1 ? 'gone for good within a day' : `${n} days left`)
