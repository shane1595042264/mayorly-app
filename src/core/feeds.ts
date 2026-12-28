import { cut } from './format'
import type { CalFeed, Epoch, FeedReader, Id } from './model'

/**
 * Who reads an outside calendar. One with an address or a sign-in is read by the computer that has it. A Mac and an iPhone
 * read the calendars they have themselves as well, and each says so on the feed (`by`), so that one calendar both of them
 * have shows once, and goes only with the last device that reads it. Pure; when and what they read is shared/dates.ts.
 */

/** As many outside calendars as one account has. A Mac alone may have a dozen. */
export const FEEDS_CAP = 16
/** A device that reads goes on saying so this often, so that one that does never counts as gone. */
export const READER_RESTAMP_MS = 7 * 86_400_000
/** One that has not said so for this long is gone (a phone replaced, an app taken off): its reading goes too. */
export const READER_KEEP_MS = 60 * 86_400_000
/** Two calendars of one device may be the same one; more than this are none. */
const CALS_MAX = 20

/** What a document or an action says of who reads, as it may be kept. */
export function cleanReaders(raw: unknown): Record<Id, FeedReader> {
  const out: Record<Id, FeedReader> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [device, x] of Object.entries(raw as Record<string, unknown>)) {
    const r = x as Partial<FeedReader> | null
    if (!device || device.length > 100 || !r || typeof r !== 'object' || typeof r.at !== 'number' || !Number.isFinite(r.at)) continue
    const from = typeof r.from === 'string' ? cut(r.from.replace(/\s+/g, ' ').trim(), 60) : ''
    const cals = Array.isArray(r.cals) ? [...new Set(r.cals.filter((c): c is string => typeof c === 'string' && !!c).map((c) => cut(c, 200)))].sort().slice(0, CALS_MAX) : []
    out[device] = { at: r.at, ...(from ? { from } : {}), cals }
  }
  return out
}

/** Two copies of who reads: of each device its later word stands. One that reads no more says so with no calendars, so that no copy brings it back. */
export function withReaders(a: CalFeed['by'], b: CalFeed['by']): CalFeed['by'] {
  if (!a || !b) return a ?? b
  const out = { ...a }
  for (const [device, r] of Object.entries(b)) if (!out[device] || r.at > out[device].at) out[device] = r
  return out
}

/** The devices that read something of it now. */
export const readersOf = (f: Pick<CalFeed, 'by'>): [Id, FeedReader][] => Object.entries(f.by ?? {}).filter(([, r]) => r?.cals?.length > 0)

/** Whether somebody still gives it: an address or a sign-in, which only its own computer knows of, or a device that reads it. */
export const isGiven = (f: Pick<CalFeed, 'by' | 'own'>): boolean => !f.own || readersOf(f).length > 0

/** The readers of a feed that have been quiet for too long by the clock of the device that looks, each as it is said to be gone; null when there are none. */
export function quietReaders(f: Pick<CalFeed, 'by'>, self: Id, now: Epoch): Record<Id, FeedReader> | null {
  const gone = readersOf(f).filter(([device, r]) => device !== self && now - r.at > READER_KEEP_MS)
  return gone.length ? Object.fromEntries(gone.map(([device, r]) => [device, { ...r, at: r.at + 1, cals: [] }])) : null
}
