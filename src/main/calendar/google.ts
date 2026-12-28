import { randomUUID } from 'node:crypto'
import { calendarsOf, EVENT_FIELDS, outRefusal, planCalendar, refusal, type GoogleAccount, type Listed, type OutNo } from '../../shared/gcal'
import { answersOf, BATCH_MOST, batchOf, OUT_FIELDS, outEvent, type Answer, type Call, type GEvent, type OutOp } from '../../shared/gcalout'
import { askGoogle, token } from '../google'

// A Google account's calendars, read and never written (MAYOR-136), and the one calendar Mayorly makes there for the plan,
// under a yes of its own (`outApi`, below). What Google gives for either is kept sealed in cal.bin by feeds.ts; what opens
// the calendars for an hour is kept here, in memory only.

const API = 'https://www.googleapis.com/calendar/v3'
/** One scope and no more: Google then asks one question, with no box to tick. */
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly'
const FETCH_MS = 20_000
const REVOKE = 'https://oauth2.googleapis.com/revoke'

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

/** What opens a calendar, made of what is kept: good for an hour, and asked for again as it runs out. */
function keys(refused: (status: number, body: unknown) => Error) {
  const opened = new Map<string, { access: string; until: number }>()
  return {
    opened,
    async access(g: Pick<Grant, 'refresh'>): Promise<string> {
      const had = opened.get(g.refresh)
      if (had && had.until > Date.now() + 60_000) return had.access
      const { res, tokens } = await token({ grant_type: 'refresh_token', refresh_token: g.refresh })
      if (!res.ok || !tokens.access_token) throw refused(res.status, tokens)
      opened.set(g.refresh, { access: tokens.access_token, until: Date.now() + (tokens.expires_in ?? 3600) * 1000 })
      return tokens.access_token
    },
  }
}

export function calApi(): CalApi {
  const { opened, access } = keys((status, body) => new Refused(refusal(status, body)))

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
    calendars: async (g) => calendarsOf(await all(g, '/users/me/calendarList', { maxResults: '250', fields: 'nextPageToken,items(id,summary,summaryOverride,description,primary,selected,hidden,deleted,accessRole)' })),
    events: (g, cal, lo, hi) => all(g, `/calendars/${encodeURIComponent(cal)}/events`, { singleEvents: 'true', orderBy: 'startTime', maxResults: '500', timeMin: new Date(lo).toISOString(), timeMax: new Date(hi).toISOString(), fields: EVENT_FIELDS }),
    async revoke(g) {
      opened.delete(g.refresh)
      await fetch(REVOKE, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: g.refresh }), signal: AbortSignal.timeout(FETCH_MS) }).catch(() => {})
    },
  }
}

// ---- The plan's own calendar ----

/**
 * Lets an app make calendars and see and change what is on those, and nothing of anybody's own: Mayorly could not touch
 * another event of theirs if it tried. Asked for by itself and kept as a second yes beside the first. Google's pages say of
 * adding to an earlier yes only how a web app does it, and one scope alone is one question with no box to tick.
 */
const OUT_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created'
const BATCH = 'https://www.googleapis.com/batch/calendar/v3'
/** An event as somebody left it a day ago is of no use to a plan. */
const BACK_MS = 86_400_000

/** Google said no to the plan. */
export class OutRefused extends Error {
  constructor(readonly no: OutNo) {
    super(no.why.says)
  }
}

type Out = Pick<Grant, 'refresh'>
export interface OutApi {
  /** The yes for it, in the browser, with this account chosen there already. */
  connect(email: string): Promise<{ refresh: string }>
  /** Makes the calendar, and gives its id. `whose`: whose Mayorly it is of. */
  make(g: Out, whose: string): Promise<string>
  /** It is of another Mayorly from now on: they signed in since. */
  tell(g: Out, cal: string, whose: string): Promise<void>
  drop(g: Out, cal: string): Promise<void>
  /** What was changed since the word it gave last, or all there is; `full` says which. */
  changes(g: Out, cal: string, since: string | null): Promise<{ events: GEvent[]; next: string | null; full: boolean }>
  /** One of them; null where there is none. */
  one(g: Out, cal: string, id: string): Promise<GEvent | null>
  /** What came of each, in the same order; null where Google said nothing of it. */
  write(g: Out, cal: string, ops: OutOp[]): Promise<(Answer | null)[]>
  revoke(g: Out): Promise<void>
}

export function outApi(): OutApi {
  const no = (status: number, body: unknown) => new OutRefused(outRefusal(status, body))
  const { opened, access } = keys(no)
  /** Google would not have them as one request: from then on one by one. */
  let singly = false

  /** One request, asked again once with a fresh key where the one it had was thrown out early. */
  async function ask(g: Out, url: string, init: RequestInit = {}): Promise<Response> {
    for (let again = false; ; again = true) {
      const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await access(g)}` }, signal: AbortSignal.timeout(FETCH_MS) })
      if (res.status !== 401 || again) return res
      opened.delete(g.refresh)
    }
  }
  const one = async (g: Out, c: Call): Promise<Answer> => {
    const res = await ask(g, `https://www.googleapis.com${c.path}`, {
      method: c.method, headers: { ...(c.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(c.etag ? { 'If-Match': c.etag } : {}) },
      ...(c.body === undefined ? {} : { body: JSON.stringify(c.body) }),
    })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const done = async (g: Out, c: Call): Promise<unknown> => {
    const r = await one(g, c)
    if (r.status >= 300) throw no(r.status, r.body)
    return r.body
  }
  const at = (cal: string, more = '') => `/calendar/v3/calendars/${encodeURIComponent(cal)}${more}`

  return {
    async connect(email) {
      const t = await askGoogle(OUT_SCOPE, { prompt: 'consent', access_type: 'offline', ...(email ? { login_hint: email } : {}) }, 'Your plan goes to Google Calendar')
      if (!t.refresh_token || !t.access_token) throw new Error('Google gave nothing to come back with. Try again.')
      if (t.scope !== undefined && !t.scope.split(' ').includes(OUT_SCOPE)) throw new Error('Google does not let Mayorly write there. Try again and allow it.')
      opened.set(t.refresh_token, { access: t.access_token, until: Date.now() + (t.expires_in ?? 3600) * 1000 })
      return { refresh: t.refresh_token }
    },
    async make(g, whose) {
      const made = (await done(g, { method: 'POST', path: '/calendar/v3/calendars', body: planCalendar(whose) })) as { id?: unknown } | null
      if (typeof made?.id !== 'string') throw new Error('Google made no calendar')
      return made.id
    },
    tell: async (g, cal, whose) => void (await done(g, { method: 'PATCH', path: at(cal), body: { description: planCalendar(whose).description } })),
    drop: async (g, cal) => void (await done(g, { method: 'DELETE', path: at(cal) })),
    async changes(g, cal, since) {
      const events: GEvent[] = []
      const fields = `nextPageToken,nextSyncToken,items(${OUT_FIELDS})`
      // Deleted ones as well: that somebody deleted one is half of what is asked. Forty pages at most.
      const how = { maxResults: '2500', showDeleted: 'true', fields, ...(since ? { syncToken: since } : { timeMin: new Date(Date.now() - BACK_MS).toISOString() }) }
      let page = ''
      for (let n = 0; n < 40; n++) {
        const res = await ask(g, `${API}/calendars/${encodeURIComponent(cal)}/events?${new URLSearchParams({ ...how, ...(page ? { pageToken: page } : {}) })}`)
        const body = (await res.json().catch(() => null)) as { items?: unknown[]; nextPageToken?: string; nextSyncToken?: string } | null
        // Too long ago for Google to know: all of it anew.
        if (res.status === 410 && since) return this.changes(g, cal, null)
        if (!res.ok || !body) throw no(res.status, body)
        for (const raw of body.items ?? []) {
          const e = outEvent(raw)
          if (e) events.push(e)
        }
        page = body.nextPageToken ?? ''
        if (!page) return { events, next: body.nextSyncToken ?? null, full: !since }
      }
      return { events, next: null, full: !since }
    },
    async one(g, cal, id) {
      const r = await one(g, { method: 'GET', path: `${at(cal, `/events/${id}`)}?fields=${encodeURIComponent(OUT_FIELDS)}` })
      if (r.status === 404 || r.status === 410) return null
      if (r.status >= 300) throw no(r.status, r.body)
      return outEvent(r.body)
    },
    async write(g, cal, ops) {
      const calls = ops.map((o): Call => {
        const fields = `?fields=${encodeURIComponent(OUT_FIELDS)}`
        if (o.do === 'insert') return { method: 'POST', path: at(cal, `/events${fields}`), body: o.body }
        const path = at(cal, `/events/${o.id}`)
        return o.do === 'patch' ? { method: 'PATCH', path: path + fields, etag: o.etag, body: o.body } : { method: 'DELETE', path, etag: o.etag }
      })
      const out: (Answer | null)[] = []
      while (out.length < calls.length) {
        const some = calls.slice(out.length, out.length + BATCH_MOST)
        if (some.length === 1 || singly) {
          out.push(await one(g, some[0]))
          // The rest of them would only be told the same.
          if (outRefusal(out.at(-1)!.status, out.at(-1)!.body).kind === 'slow') break
          continue
        }
        const boundary = `mayorly-${randomUUID()}`
        const res = await ask(g, BATCH, { method: 'POST', headers: { 'Content-Type': `multipart/mixed; boundary=${boundary}` }, body: batchOf(some, boundary) })
        const text = await res.text()
        if (!res.ok) {
          if ([400, 404, 405, 410, 501].includes(res.status)) {
            singly = true
            continue
          }
          throw no(res.status, (() => { try { return JSON.parse(text) } catch { return null } })())
        }
        const answers = answersOf(res.headers.get('content-type'), text, some.length)
        out.push(...answers)
        if (answers.some((a) => a && outRefusal(a.status, a.body).kind === 'slow')) break
      }
      return [...out, ...Array(calls.length - out.length).fill(null)]
    },
    async revoke(g) {
      opened.delete(g.refresh)
      await fetch(REVOKE, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: g.refresh }), signal: AbortSignal.timeout(FETCH_MS) }).catch(() => {})
    },
  }
}
