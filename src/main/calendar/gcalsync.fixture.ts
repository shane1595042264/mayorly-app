// A Google Calendar in memory, spoken to by `fetch` as the real one is: keys that run out, calendars, events with etags
// and a version each, sync tokens that grow too old, many calls in one, limits, and names that stay taken once deleted.
// What somebody does in Google's own page goes past all of it, by `hand`.

export interface GEv { id: string; etag: string; status: string; updated: string; summary?: string; description?: string; start?: Time; end?: Time; recurrence?: string[]; recurringEventId?: string; originalStartTime?: Time; extendedProperties?: { private?: Record<string, string> }; creator?: { email: string }; v: number; [k: string]: unknown }
interface Time { date?: string | null; dateTime?: string; timeZone?: string }
interface Cal { id: string; summary: string; description: string; events: Map<string, GEv> }

const iso = (t: number) => new Date(t).toISOString()
const gone = (code: number, reason: string, message = reason) => ({ status: code, body: { error: { code, message, errors: [{ reason, message }] } } })

export function standIn(email = 'dana@example.com') {
  const cals = new Map<string, Cal>()
  let v = 0
  let n = 0
  const g = {
    cals,
    /** Every request, and every call within one that held several. */
    asked: [] as string[],
    calls: [] as string[],
    /** Keys that were taken back. */
    ended: new Set<string>(),
    revoked: [] as string[],
    /** So many writes more, then a limit; null for none. */
    room: null as number | null,
    /** Sync tokens from before this one are too old. */
    oldest: 0,
    /** Answers whole requests with this instead, and how many of them. */
    fails: null as { status: number; body: unknown } | null,
    down: false,
    noBatch: false,
    /** What Google makes of a text it is given. */
    keeps: (text: string) => text,
    /** Runs as a write comes in, before it is done. */
    before: null as (() => void) | null,
    only: (): Cal => {
      if (cals.size !== 1) throw new Error(`${cals.size} calendars`)
      return [...cals.values()][0]
    },
    live: (): GEv[] => [...g.only().events.values()].filter((e) => e.status !== 'cancelled').sort((a, b) => Date.parse(a.start?.dateTime ?? '') - Date.parse(b.start?.dateTime ?? '')),
    /** What a person sees there. */
    seen: (): string[] => g.live().map((e) => `${e.summary} ${e.start?.date ?? e.start?.dateTime?.slice(5, 16)} ${e.end?.date ?? e.end?.dateTime?.slice(11, 16)}`),
    hand: {
      change(e: GEv, p: Partial<GEv>) {
        Object.assign(e, p)
        touch(e)
      },
      move: (e: GEv, start: number, end: number) => g.hand.change(e, { start: { dateTime: iso(start) }, end: { dateTime: iso(end) } }),
      remove: (e: GEv) => g.hand.change(e, { status: 'cancelled' }),
      add(p: Partial<GEv>): GEv {
        const e: GEv = { id: `${++n}`.padStart(26, 'q'), etag: '', status: 'confirmed', updated: '', creator: { email }, v: 0, ...p }
        g.only().events.set(e.id, e)
        touch(e)
        return e
      },
    },
    fetch: async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
      const url = new URL(String(input))
      if (g.down) throw new TypeError('fetch failed')
      if (url.hostname === 'oauth2.googleapis.com') {
        const form = new URLSearchParams(String(init.body))
        if (url.pathname === '/revoke') return g.revoked.push(form.get('token')!), new Response('{}')
        const key = form.get('refresh_token')!
        return g.ended.has(key) ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({ access_token: `a-${key}`, expires_in: 3600 })
      }
      const head = new Headers(init.headers)
      g.asked.push(`${init.method ?? 'GET'} ${url.pathname}`)
      if (!head.get('authorization')?.startsWith('Bearer a-')) return Response.json({}, { status: 401 })
      if (g.fails) return Response.json(g.fails.body, { status: g.fails.status })
      if (url.pathname !== '/batch/calendar/v3') {
        const a = call(init.method ?? 'GET', url, head.get('if-match'), init.body ? JSON.parse(String(init.body)) : null)
        return a.status === 204 ? new Response(null, { status: 204 }) : Response.json(a.body, { status: a.status })
      }
      if (g.noBatch) return new Response('Not Found', { status: 404 })
      const boundary = /boundary=(\S+)/.exec(head.get('content-type')!)![1]
      const parts = String(init.body).split(`--${boundary}`).slice(1, -1)
      if (parts.length > 1000) return Response.json({}, { status: 400 })
      const said = parts.map((part) => {
        const id = /Content-ID: <(\d+)>/.exec(part)![1]
        const [, method, path] = /^(\w+) (\S+) HTTP\/1\.1$/m.exec(part)!
        const inner = part.slice(part.indexOf(' HTTP/1.1'))
        const body = inner.slice(inner.indexOf('\r\n\r\n') + 4).trim()
        const a = call(method, new URL(`https://www.googleapis.com${path}`), /^If-Match: (.+?)\r?$/m.exec(inner)?.[1] ?? null, body ? JSON.parse(body) : null)
        return `--answer\r\nContent-Type: application/http\r\nContent-ID: <response-${id}>\r\n\r\nHTTP/1.1 ${a.status} Whatever\r\nContent-Type: application/json\r\n\r\n${a.status === 204 ? '' : JSON.stringify(a.body, null, 1)}\r\n`
      })
      // In whatever order it was through with them.
      return new Response(`${said.reverse().join('')}--answer--`, { headers: { 'Content-Type': 'multipart/mixed; boundary=answer' } })
    },
  }

  function touch(e: GEv) {
    e.v = ++v
    e.etag = `"${v}"`
    e.updated = iso(Date.now())
  }

  function call(method: string, url: URL, match: string | null, body: Record<string, unknown> | null): { status: number; body: unknown } {
    const [, , , what, cal, , id] = url.pathname.split('/').map(decodeURIComponent)
    g.calls.push(`${method} ${id ? 'event' : url.pathname.endsWith('/events') ? 'events' : what}`)
    if (what === 'users') return { status: 200, body: { items: [{ id: email, summary: email, primary: true, accessRole: 'owner' }, ...[...cals.values()].map((c) => ({ id: c.id, summary: c.summary, description: c.description, selected: true, accessRole: 'owner' }))] } }
    if (method !== 'GET') {
      g.before?.()
      if (g.room !== null && g.room-- <= 0) return (g.room = 0), gone(403, 'rateLimitExceeded', 'Rate Limit Exceeded')
    }
    if (what === 'calendars' && !cal) {
      const c: Cal = { id: `c${++n}@group.calendar.google.com`, summary: String(body!.summary), description: String(body!.description ?? ''), events: new Map() }
      cals.set(c.id, c)
      return { status: 200, body: { id: c.id } }
    }
    const c = cals.get(cal)
    if (!c) return gone(404, 'notFound')
    if (!url.pathname.includes('/events')) {
      if (method === 'DELETE') return cals.delete(c.id), { status: 204, body: null }
      Object.assign(c, body)
      return { status: 200, body: { id: c.id } }
    }
    if (!id && method === 'GET') {
      const since = url.searchParams.get('syncToken')
      if (since && Number(since.slice(1)) < g.oldest) return gone(410, 'fullSyncRequired')
      if (since && url.searchParams.get('timeMin')) return gone(400, 'invalid')
      const from = Date.parse(url.searchParams.get('timeMin') ?? '')
      const items = [...c.events.values()].filter((e) => (since ? e.v > Number(since.slice(1)) : !(Date.parse(e.end?.dateTime ?? '') < from)) && (since || e.status !== 'cancelled' || url.searchParams.get('showDeleted') === 'true'))
      // A page holds three.
      const at = Number(url.searchParams.get('pageToken') ?? 0)
      const page = items.slice(at, at + 3)
      return { status: 200, body: { items: page.map((e) => (e.status === 'cancelled' && since ? { id: e.id, status: e.status, etag: e.etag, updated: e.updated, recurringEventId: e.recurringEventId, originalStartTime: e.originalStartTime } : e)), ...(at + 3 < items.length ? { nextPageToken: String(at + 3) } : { nextSyncToken: `s${v}` }) } }
    }
    const e = c.events.get(id ?? '')
    if (method === 'GET') return e ? { status: 200, body: { ...e } } : gone(404, 'notFound')
    const put = (to: GEv, p: Record<string, unknown>) => {
      for (const [k, x] of Object.entries(p)) {
        if (k === 'start' || k === 'end') {
          const t = { ...(to[k] as Time | undefined), ...(x as Time) }
          if (t.date === null) delete t.date
          if (t.date && t.dateTime) throw new Error('a day and a time')
          to[k] = t
        } else if (k === 'summary' || k === 'description') to[k] = g.keeps(String(x))
        else to[k] = x
      }
      if (!(Date.parse(to.end?.dateTime ?? '') > Date.parse(to.start?.dateTime ?? ''))) throw new Error('no time')
      touch(to)
    }
    if (method === 'POST') {
      const name = String(body!.id)
      if (!/^[a-v0-9]{5,1024}$/.test(name)) return gone(400, 'invalid', 'Invalid resource id value.')
      if (c.events.has(name)) return gone(409, 'duplicate', 'The requested identifier already exists.')
      const made: GEv = { id: name, etag: '', status: 'confirmed', updated: '', creator: { email }, v: 0 }
      put(made, body!)
      c.events.set(name, made)
      return { status: 200, body: { ...made } }
    }
    if (!e) return gone(404, 'notFound')
    if (match && match !== e.etag) return gone(412, 'conditionNotMet')
    if (method === 'DELETE') {
      if (e.status === 'cancelled') return gone(410, 'deleted')
      e.status = 'cancelled'
      // Those of a series go with it.
      for (const x of c.events.values()) if (x.recurringEventId === e.id) Object.assign(x, { status: 'cancelled' }), touch(x)
      touch(e)
      return { status: 204, body: null }
    }
    if (e.status === 'cancelled' && body!.status !== 'confirmed') return gone(404, 'notFound')
    put(e, body!)
    return { status: 200, body: { ...e } }
  }
  return g
}
