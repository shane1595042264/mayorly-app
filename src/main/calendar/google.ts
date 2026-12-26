import { calendarsOf, EVENT_FIELDS, refusal, type GoogleAccount, type Listed } from '../../shared/gcal'
import { askGoogle, token } from '../google'

// A Google account's calendars, read and never written (MAYOR-136). What Google gives for the sign-in is kept sealed in
// cal.bin by feeds.ts; what opens the calendars for an hour is kept here, in memory only.

const API = 'https://www.googleapis.com/calendar/v3'
/** One scope and no more: Google then asks one question, with no box to tick. */
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'
const FETCH_MS = 20_000

/** An account signed in to, as it is sealed. */
export interface Grant { id: string; email: string; refresh: string }

/** Google said no, in words and with what mends it. */
export class Refused extends Error {
  constructor(readonly why: NonNullable<GoogleAccount['error']>) {
    super(why.says)
  }
}

export interface CalApi {
  connect(): Promise<{ refresh: string; access: string }>
  calendars(g: Grant): Promise<Listed[]>
  events(g: Grant, cal: string, lo: number, hi: number): Promise<unknown[]>
  /** Google forgets the yes that was given. */
  revoke(g: Grant): Promise<void>
}

export function calApi(): CalApi {
  const opened = new Map<string, { access: string; until: number }>()

  async function access(g: Grant): Promise<string> {
    const had = opened.get(g.refresh)
    if (had && had.until > Date.now() + 60_000) return had.access
    const { res, tokens } = await token({ grant_type: 'refresh_token', refresh_token: g.refresh })
    if (!res.ok || !tokens.access_token) throw new Refused(refusal(res.status, tokens))
    opened.set(g.refresh, { access: tokens.access_token, until: Date.now() + (tokens.expires_in ?? 3600) * 1000 })
    return tokens.access_token
  }

  /** Every page of a list, twenty at most. */
  async function all(g: Grant, path: string, params: Record<string, string>): Promise<unknown[]> {
    const out: unknown[] = []
    let next = ''
    for (let n = 0; n < 20; n++) {
      const q = new URLSearchParams({ ...params, ...(next ? { pageToken: next } : {}) })
      const res = await fetch(`${API}${path}?${q}`, { headers: { Authorization: `Bearer ${await access(g)}` }, signal: AbortSignal.timeout(FETCH_MS) })
      const body = (await res.json().catch(() => null)) as { items?: unknown[]; nextPageToken?: string } | null
      if (!res.ok || !body) {
        if (res.status === 401) opened.delete(g.refresh)
        throw new Refused(refusal(res.status, body))
      }
      out.push(...(body.items ?? []))
      next = body.nextPageToken ?? ''
      if (!next) break
    }
    return out
  }

  return {
    async connect() {
      // `consent`: without it Google gives nothing to come back with for an account that said yes before.
      const t = await askGoogle(SCOPE, { prompt: 'select_account consent', access_type: 'offline' }, 'Mayorly can see your calendar')
      if (!t.refresh_token || !t.access_token) throw new Error('Google gave nothing to come back with. Try again.')
      if (t.scope !== undefined && !t.scope.split(' ').includes(SCOPE)) throw new Error('Mayorly was not let see the calendars. Try again and allow it.')
      opened.set(t.refresh_token, { access: t.access_token, until: Date.now() + (t.expires_in ?? 3600) * 1000 })
      return { refresh: t.refresh_token, access: t.access_token }
    },
    calendars: async (g) => calendarsOf(await all(g, '/users/me/calendarList', { maxResults: '250', fields: 'nextPageToken,items(id,summary,summaryOverride,primary,selected,hidden,deleted,accessRole)' })),
    events: (g, cal, lo, hi) => all(g, `/calendars/${encodeURIComponent(cal)}/events`, { singleEvents: 'true', orderBy: 'startTime', maxResults: '500', timeMin: new Date(lo).toISOString(), timeMax: new Date(hi).toISOString(), fields: EVENT_FIELDS }),
    async revoke(g) {
      opened.delete(g.refresh)
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: g.refresh }), signal: AbortSignal.timeout(FETCH_MS) }).catch(() => {})
    },
  }
}
