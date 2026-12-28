import type { ExternalEvent } from '@core/index'

// A Google calendar read with a sign-in instead of its secret address (MAYOR-136): which calendars an account has and what
// is on one, out of what Google's Calendar API answers. Pure; the asking is main/calendar/google.ts.

/** One calendar of a Google account, as Settings lists it. */
export interface GoogleCal {
  id: string
  name: string
  primary: boolean
  /** The feed it is read into; null while it is not read. */
  feedId: string | null
}
/** A Google account signed in to on this computer. */
export interface GoogleAccount {
  id: string
  email: string
  cals: GoogleCal[]
  /** Why nothing of it can be read; `again` where another sign-in mends it, `fix` a page of Google's where it is mended. */
  error: { says: string; again: boolean; fix: string | null } | null
  /** The plan written into this account (main/calendar/gcalsync.ts); absent where it never was. */
  plan?: PlanThere
}

/** How the plan stands in a Google account. */
export interface PlanThere {
  on: boolean
  /** When it was the same here and there last; null before the first time. */
  at: number | null
  error: GoogleAccount['error']
  /** The Google account it goes to, where another one was chosen in the browser than the one it is shown under. */
  owner: string | null
  /** The computer that writes it now, since it was used last; null where it is this one. */
  waits: string | null
}

interface RawCal { id?: unknown; summary?: unknown; summaryOverride?: unknown; description?: unknown; primary?: unknown; selected?: unknown; hidden?: unknown; deleted?: unknown; accessRole?: unknown }
const word = (x: unknown): string => (typeof x === 'string' ? x : '')

export interface Listed extends Omit<GoogleCal, 'feedId'> {
  /** Theirs, and ticked in Google Calendar: read without being asked for. */
  picked: boolean
  /** The calendar Mayorly itself writes the plan into, and whose Mayorly that is. Read as an outside one it would have the plan go round itself. */
  ours?: string
}

/** What the calendar Mayorly makes says of itself in Google. Its last word is how another computer of the same person finds it again. */
export const planCalendar = (whose: string) => ({
  summary: 'Mayorly',
  description: `Your plan in Mayorly. What you move, add or delete here is moved, added or deleted there.\nmayorly:${whose}`,
})
const whoseOf = (description: string): string | undefined => /(?:^|\s)mayorly:([0-9a-z]{4,40})(?=\s|$)/.exec(description)?.[1]

/** Holidays, birthdays and week numbers: days with a name, no time taken. */
const NO_TIME = /#(holiday|contacts|weeknum)@group\.v\.calendar\.google\.com$/

/** The calendars of an account, theirs first. */
export function calendarsOf(items: unknown): Listed[] {
  if (!Array.isArray(items)) return []
  return (items as RawCal[])
    .filter((c) => c && word(c.id) && c.deleted !== true && !NO_TIME.test(word(c.id)))
    .map((c) => {
      const ours = whoseOf(word(c.description))
      return {
        id: word(c.id),
        name: (word(c.summaryOverride) || word(c.summary) || word(c.id)).slice(0, 60),
        primary: c.primary === true,
        picked: c.primary === true || (!ours && c.selected === true && c.hidden !== true && (c.accessRole === 'owner' || c.accessRole === 'writer')),
        ...(ours ? { ours } : {}),
      }
    })
    .sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.picked) - Number(a.picked) || a.name.localeCompare(b.name))
}

/** Whether a secret address is of this calendar: the same one read twice would show everything twice. */
export function sameCalendar(url: string, id: string): boolean {
  const m = /^https:\/\/calendar\.google\.com\/calendar\/ical\/([^/]+)\//i.exec(url)
  if (!m) return false
  try {
    return decodeURIComponent(m[1]).toLowerCase() === id.toLowerCase()
  } catch {
    return false
  }
}

interface RawTime { date?: unknown; dateTime?: unknown }
interface RawEvent { id?: unknown; status?: unknown; summary?: unknown; start?: RawTime; end?: RawTime; transparency?: unknown; eventType?: unknown; attendees?: { self?: unknown; responseStatus?: unknown }[] }

/** All that is asked of an event: never what is written in it, nor who else comes. */
export const EVENT_FIELDS = 'nextPageToken,items(id,status,summary,start,end,transparency,eventType,attendees(self,responseStatus))'

/** A day of Google's as this computer's midnight, as a day in an iCal file is read. */
function timeOf(t: RawTime | undefined): number {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(word(t?.date))
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime()
  return Date.parse(word(t?.dateTime))
}

/** What is on a calendar, each occurrence of a series by itself as Google gives them. */
export function eventsOf(items: unknown, feedId: string, titles: boolean): ExternalEvent[] {
  if (!Array.isArray(items)) return []
  const out: ExternalEvent[] = []
  for (const e of items as RawEvent[]) {
    if (!e || !word(e.id) || e.status === 'cancelled') continue
    // Where they work that day and whose birthday it is take no time.
    if (e.eventType === 'workingLocation' || e.eventType === 'birthday') continue
    // They said that they are not coming.
    if (Array.isArray(e.attendees) && e.attendees.some((a) => a?.self === true && a.responseStatus === 'declined')) continue
    const start = timeOf(e.start)
    const end = timeOf(e.end)
    if (!(end > start)) continue
    out.push({
      id: `${feedId}:${word(e.id)}:${start}`,
      feedId,
      title: titles ? word(e.summary).trim().slice(0, 120) || 'Busy' : 'Busy',
      start,
      end,
      allDay: !!word(e.start?.date),
      free: e.transparency === 'transparent',
    })
  }
  return out.sort((a, b) => a.start - b.start).slice(0, 500)
}

/** What Google said no with, in words, and whether signing in again or a page of theirs mends it. */
export function refusal(status: number, body: unknown): NonNullable<GoogleAccount['error']> {
  const e = (body as { error?: unknown } | null)?.error
  // The sign-in itself is over: taken back, or older than Google keeps it.
  if (e === 'invalid_grant' || status === 401) return { says: 'Google wants you to sign in again.', again: true, fix: null }
  const err = (e && typeof e === 'object' ? e : {}) as { message?: unknown; errors?: { reason?: unknown }[]; details?: { reason?: unknown; metadata?: { activationUrl?: unknown } }[] }
  const why = [...(err.errors ?? []), ...(err.details ?? [])].map((x) => word(x?.reason))
  if (why.includes('accessNotConfigured') || why.includes('SERVICE_DISABLED')) {
    const url = [...(err.details ?? []).map((d) => word(d?.metadata?.activationUrl)), /https:\/\/\S+/.exec(word(err.message))?.[0] ?? ''].find((u) => /^https:\/\/console\.(developers|cloud)\.google\.com\//.test(u))
    return { says: "Google's Calendar API is still off for this Mayorly. Whoever makes it turns it on once, on Google's page.", again: false, fix: url ?? null }
  }
  if (why.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') || why.includes('insufficientPermissions')) return { says: 'Mayorly was not let see the calendars. Sign in again and allow it.', again: true, fix: null }
  if (status === 404) return { says: 'That calendar is no longer there.', again: false, fix: null }
  return { says: `Google answered ${status}; keeping the last read.`, again: false, fix: null }
}

/**
 * What Google said no with to the plan it was to take. `again`: only another yes in the browser mends it. `slow`: too much at
 * once, so later. `gone`: the calendar, or the event, is not there. `other`: tried again by itself.
 */
export interface OutNo { kind: 'again' | 'slow' | 'gone' | 'other'; why: NonNullable<GoogleAccount['error']> }
const SLOW = ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded', 'RATE_LIMIT_EXCEEDED', 'calendarUsageLimitsExceeded']

export function outRefusal(status: number, body: unknown): OutNo {
  const e = (body as { error?: { errors?: { reason?: unknown }[]; details?: { reason?: unknown }[] } } | null)?.error
  const reasons = e && typeof e === 'object' ? [...(e.errors ?? []), ...(e.details ?? [])].map((x) => word(x?.reason)) : []
  const say = (kind: OutNo['kind'], says: string, fix: string | null = null): OutNo => ({ kind, why: { says, again: kind === 'again', fix } })
  if (status === 429 || reasons.some((r) => SLOW.includes(r))) return say('slow', 'Google wants fewer changes at once. The rest goes there in a while.')
  const read = refusal(status, body)
  if (read.fix || /still off/.test(read.says)) return say('other', read.says, read.fix)
  if (read.again) return say('again', status === 403 ? 'Google does not let Mayorly write there, so your plan stays here. Turn it on again and allow it.' : 'Google took the permission back, so your plan no longer goes there. Turn it on again to go on.')
  if (status === 404 || status === 410) return say('gone', 'The calendar Mayorly is no longer there.')
  return say('other', `Google answered ${status}. Your plan goes there as soon as it takes it.`)
}
