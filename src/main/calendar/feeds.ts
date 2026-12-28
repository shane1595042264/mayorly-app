import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { powerMonitor } from 'electron'
import { FEEDS_CAP, readersOf } from '../../core/index'
import type { Engine } from '../engine'
import type { Seal } from '../seal'
import { keep } from '../whole'
import { eventsOf, sameCalendar, type GoogleAccount, type Listed, type PlanThere } from '../../shared/gcal'
import type { PlanKept } from './gcalsync'
import { calApi, Refused, type CalApi, type Grant } from './google'
import { expandIcs, parseIcs } from './ics'

// Outside calendars, read as busy time: the user's Google calendars through a sign-in with
// Google (MAYOR-136), or any calendar through its secret address in iCal format. The sign-ins and
// the addresses live in cal.bin beside the save, sealed like the AI keys, never in state and
// never synced; the events read from them do enter the state (as "Busy" when the feed keeps
// titles out) so the plan on another machine sees them too. Read at launch, every fifteen
// minutes, on waking and on request. Nothing is ever written back to them: the plan has a calendar
// of its own in a Google account (gcalsync.ts), whose sign-in is kept here with the others and
// which is never read as an outside one, or the plan would be busy with itself.

const EVERY_MS = 15 * 60_000
const DAY = 86_400_000
const FETCH_MS = 20_000

/** A feed's source: a secret address, or a calendar of a Google account signed in to. */
type Source = { id: string; url: string } | { id: string; account: string; cal: string }
const byUrl = (s: Source): s is { id: string; url: string } => 'url' in s

function whyOf(err: unknown): NonNullable<GoogleAccount['error']> {
  if (err instanceof Refused) return err.why
  return { says: `Could not reach Google (${err instanceof Error ? err.message : String(err)}); keeping the last read.`, again: false, fix: null }
}

export class Feeds {
  private readonly file: string
  private sources: Source[] = []
  private grants: Grant[] = []
  /** The calendars each account has, as they were listed last, and why it cannot be read. */
  private lists = new Map<string, Listed[]>()
  private errors = new Map<string, GoogleAccount['error']>()
  private waiting = false
  /** The plan in one of the Google accounts, as gcalsync.ts keeps it; null while it goes nowhere. */
  plan: PlanKept | null = null
  /** How that stands, and an account that goes: said by whoever writes it (gcalsync.ts). */
  planThere: (account: string) => PlanThere | undefined = () => undefined
  planDropped: (account: string) => Promise<void> = async () => {}

  constructor(private readonly engine: Engine, private readonly seal: Seal, dataDir: string, private readonly changed: () => void = () => {}, private readonly google: CalApi = calApi()) {
    this.file = join(dataDir, 'cal.bin')
    this.load()
  }

  start() {
    setInterval(() => void this.refresh(), EVERY_MS)
    powerMonitor.on('resume', () => void this.refresh())
    setTimeout(() => void this.refresh(), 4_000)
  }

  /** Adds a source after one successful read, so a bad address never lands. */
  async add(url: string, label: string, titles: boolean): Promise<{ ok: boolean; message: string }> {
    const u = url.trim()
    if (!/^https:\/\/\S+$/i.test(u)) return { ok: false, message: 'Paste the https address of the calendar, the secret iCal one from Google Calendar settings.' }
    if (this.sources.some((s) => byUrl(s) && s.url === u)) return { ok: false, message: 'That calendar is already here.' }
    if ([...this.lists.values()].flat().some((c) => this.isOurs(c) && sameCalendar(u, c.id)) || (this.plan?.cal && sameCalendar(u, this.plan.cal))) return { ok: false, message: 'That is the calendar Mayorly writes your plan into. It is here already.' }
    const read = await this.fetch(u)
    if ('error' in read) return { ok: false, message: read.error }
    const id = randomUUID()
    this.engine.dispatch({ type: 'calendar/feed-add', id, label: label.trim() || 'Google', titles })
    if (!this.engine.state.calendar.feeds.some((f) => f.id === id)) return { ok: false, message: `Could not add it: ${FEEDS_CAP} calendars at most.` }
    this.sources.push({ id, url: u })
    this.save()
    this.apply(id, read.text)
    return { ok: true, message: `Read ${this.engine.state.calendar.external.filter((x) => x.feedId === id).length} events.` }
  }

  remove(id: string) {
    this.sources = this.sources.filter((s) => s.id !== id)
    this.save()
    this.engine.dispatch({ type: 'calendar/feed-remove', id })
    this.changed()
  }

  /** What the feeds read here are known by elsewhere: the id of the Google calendar, which is a mail address for an account's own. */
  known(): Record<string, string> {
    const at = (url: string) => decodeURIComponent(/\/calendar\/ical\/([^/%]+(?:%40[^/%]+)?)\//i.exec(url)?.[1] ?? '')
    return Object.fromEntries(this.sources.map((s) => [s.id, byUrl(s) ? at(s.url) : s.cal] as const).filter(([, name]) => name))
  }

  /**
   * One no longer read by its address or the sign-in. A Mac or an iPhone that reads the same calendar itself (core/feeds.ts)
   * goes on with it, but for `without`, which is told no as well.
   */
  private leave(id: string, without?: string) {
    this.sources = this.sources.filter((s) => s.id !== id)
    this.save()
    const f = this.engine.state.calendar.feeds.find((x) => x.id === id)
    const by = f ? readersOf(f) : []
    if (!by.some(([device]) => device !== without)) return void this.engine.dispatch({ type: 'calendar/feed-remove', id })
    const mine = without ? by.find(([device]) => device === without)?.[1] : undefined
    this.engine.dispatch({ type: 'calendar/feed-update', id, patch: { own: true, ...(without && mine ? { by: { [without]: { ...mine, at: Math.max(Date.now(), mine.at + 1), cals: [] } } } : {}) } })
  }

  /** The Google accounts signed in to here, for Settings. */
  accounts(): GoogleAccount[] {
    return this.grants.map((g) => {
      const plan = this.planThere(g.id)
      return {
        id: g.id,
        email: g.email,
        error: this.errors.get(g.id) ?? null,
        cals: (this.lists.get(g.id) ?? []).filter((c) => !this.isOurs(c)).map(({ picked: _picked, ours: _ours, ...c }) => ({ ...c, feedId: this.feedOf(g.id, c.id) })),
        ...(plan ? { plan } : {}),
      }
    })
  }

  grantOf(account: string): Grant | undefined {
    return this.grants.find((g) => g.id === account)
  }

  keepPlan(p: PlanKept | null) {
    this.plan = p
    this.save()
  }

  /** The calendar another computer of this person made for the plan in this account; null where there is none. */
  async find(account: string, whose: string): Promise<string | null> {
    const g = this.grantOf(account)
    if (!g) return null
    const list = await this.google.calendars(g)
    this.lists.set(account, list)
    return list.find((c) => c.ours === whose)?.id ?? null
  }

  private isOurs(c: Listed): boolean {
    return !!c.ours || c.id === this.plan?.cal
  }

  /** A sign-in with Google, and the calendars that are theirs read at once. One account signed in to again goes on as it was. */
  async connect(): Promise<{ ok: boolean; message: string }> {
    if (this.waiting) return { ok: false, message: 'Google is waiting for you in the browser.' }
    this.waiting = true
    try {
      const { refresh } = await this.google.connect()
      const g: Grant = { id: randomUUID(), email: '', refresh }
      let list: Listed[]
      try {
        list = await this.google.calendars(g)
      } catch (err) {
        // They are signed in all the same: once Google lets it, Refresh reads them with no other sign-in.
        if (!(err instanceof Refused) || !err.why.fix) throw err
        this.keep(g)
        this.errors.set(g.id, err.why)
        return { ok: false, message: err.why.says }
      }
      return this.listed(this.keep({ ...g, email: list.find((c) => c.primary)?.id ?? '' }), list)
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) }
    } finally {
      this.waiting = false
      this.changed()
    }
  }

  /** Read this calendar of theirs, or no more. */
  async pick(account: string, cal: string, on: boolean): Promise<void> {
    const g = this.grants.find((x) => x.id === account)
    const had = this.feedOf(account, cal)
    if (!g || on === !!had) return
    if (had) {
      this.leave(had, this.engine.deviceId)
      return this.changed()
    }
    const c = this.lists.get(account)?.find((x) => x.id === cal && !this.isOurs(x))
    const id = c ? this.take(g, c) : null
    this.save()
    this.changed()
    if (id) await this.refresh(id)
  }

  /** An account goes, with its calendars, and Google forgets the yes. */
  async drop(account: string): Promise<void> {
    const g = this.grants.find((x) => x.id === account)
    if (!g) return
    const mine = this.sources.filter((s) => !byUrl(s) && s.account === account)
    const plan = this.planDropped(account)
    this.grants = this.grants.filter((x) => x !== g)
    this.sources = this.sources.filter((s) => !mine.includes(s))
    this.lists.delete(account)
    this.errors.delete(account)
    this.save()
    for (const s of mine) this.leave(s.id)
    this.changed()
    await Promise.all([plan, this.google.revoke(g)])
  }

  private feedOf(account: string, cal: string): string | null {
    return this.sources.find((s) => !byUrl(s) && s.account === account && s.cal === cal)?.id ?? null
  }

  /** The account as it is kept: an earlier sign-in to the same one gives way, and its calendars stay. */
  private keep(g: Grant): Grant {
    const was = this.grants.find((x) => (g.email ? x.email === g.email : !x.email))
    const kept = was ? { ...g, id: was.id } : g
    this.grants = was ? this.grants.map((x) => (x === was ? kept : x)) : [...this.grants, kept]
    this.save()
    return kept
  }

  /** The first look at an account: what is theirs and shown in Google Calendar is read, unless some of it is read already. */
  private async listed(g: Grant, list: Listed[]): Promise<{ ok: boolean; message: string }> {
    this.lists.set(g.id, list)
    this.errors.set(g.id, null)
    if (!this.sources.some((s) => !byUrl(s) && s.account === g.id)) for (const c of list) if (c.picked) this.take(g, c)
    this.save()
    await this.refresh()
    const mine = this.sources.filter((s) => !byUrl(s) && s.account === g.id).map((s) => s.id)
    const n = this.engine.state.calendar.external.filter((x) => mine.includes(x.feedId)).length
    return { ok: true, message: `Reading ${mine.length} ${mine.length === 1 ? 'calendar' : 'calendars'}, ${n} ${n === 1 ? 'event' : 'events'}.` }
  }

  /** A calendar becomes a feed; one read by its secret address before goes on as the same feed. Null: as many as there may be are read. */
  private take(g: Grant, c: Listed): string | null {
    const old = this.sources.find((s) => byUrl(s) && sameCalendar(s.url, c.id))
    if (old) {
      this.sources = this.sources.map((s) => (s === old ? { id: old.id, account: g.id, cal: c.id } : s))
      return old.id
    }
    if (this.engine.state.calendar.feeds.length >= FEEDS_CAP) return null
    const id = randomUUID()
    this.engine.dispatch({ type: 'calendar/feed-add', id, label: c.name, titles: true })
    if (!this.engine.state.calendar.feeds.some((f) => f.id === id)) return null
    this.sources.push({ id, account: g.id, cal: c.id })
    return id
  }

  /** The list of an account not looked at since the launch, or that could not be read. */
  private async look(g: Grant): Promise<boolean> {
    if (this.lists.has(g.id) && !this.errors.get(g.id)) return true
    try {
      const list = await this.google.calendars(g)
      const email = g.email || (list.find((c) => c.primary)?.id ?? '')
      const first = !g.email && !!email
      if (first) {
        g.email = email
        this.save()
      }
      this.lists.set(g.id, list)
      this.errors.set(g.id, null)
      // Read as an outside calendar by an app from before it was known for the plan's own.
      for (const s of this.sources.filter((x) => !byUrl(x) && x.account === g.id && list.some((c) => c.id === x.cal && this.isOurs(c)))) this.remove(s.id)
      // Signed in to while Google's side was not ready: now it is.
      if (first && !this.sources.some((s) => !byUrl(s) && s.account === g.id)) {
        for (const c of list) if (c.picked) this.take(g, c)
        this.save()
      }
      return true
    } catch (err) {
      this.errors.set(g.id, whyOf(err))
      return false
    } finally {
      this.changed()
    }
  }

  async refresh(onlyId?: string) {
    // Sources whose feed is gone from the state (removed on another machine) are dropped here too.
    const live = new Set(this.engine.state.calendar.feeds.map((f) => f.id))
    const before = this.sources.length
    this.sources = this.sources.filter((s) => live.has(s.id))
    if (this.sources.length !== before) this.save()
    if (!onlyId) for (const g of [...this.grants]) await this.look(g)
    for (const s of [...this.sources]) {
      if (onlyId && s.id !== onlyId) continue
      if (byUrl(s)) {
        const read = await this.fetch(s.url)
        if ('error' in read) this.failed(s.id, read.error)
        else this.apply(s.id, read.text)
        continue
      }
      const g = this.grants.find((x) => x.id === s.account)
      const f = this.engine.state.calendar.feeds.find((x) => x.id === s.id)
      if (!g || !f) continue
      try {
        const { lo, hi } = this.span()
        const events = eventsOf(await this.google.events(g, s.cal, lo, hi), s.id, f.titles)
        this.engine.dispatch({ type: 'calendar/external', feedId: s.id, events, fetchedAt: Date.now(), error: null })
      } catch (err) {
        const why = whyOf(err)
        if (why.again || why.fix) this.errors.set(g.id, why)
        this.failed(s.id, why.says)
      }
    }
    this.changed()
  }

  /** What was read before stays, with why nothing new came. */
  private failed(id: string, error: string) {
    const f = this.engine.state.calendar.feeds.find((x) => x.id === id)
    const kept = this.engine.state.calendar.external.filter((x) => x.feedId === id)
    this.engine.dispatch({ type: 'calendar/external', feedId: id, events: kept, fetchedAt: f?.lastFetchedAt ?? Date.now(), error })
  }

  private span(): { lo: number; hi: number } {
    const now = Date.now()
    return { lo: now - DAY, hi: now + (this.engine.state.settings.calendar.horizonDays + 7) * DAY }
  }

  private apply(id: string, text: string) {
    const f = this.engine.state.calendar.feeds.find((x) => x.id === id)
    if (!f) return
    const now = Date.now()
    const { lo, hi } = this.span()
    let events
    try {
      events = expandIcs(parseIcs(text), id, lo, hi, f.titles)
    } catch (err) {
      this.engine.dispatch({ type: 'calendar/external', feedId: id, events: this.engine.state.calendar.external.filter((x) => x.feedId === id), fetchedAt: f.lastFetchedAt ?? now, error: `Could not read that calendar: ${err instanceof Error ? err.message : String(err)}` })
      return
    }
    this.engine.dispatch({ type: 'calendar/external', feedId: id, events, fetchedAt: now, error: null })
  }

  private async fetch(url: string): Promise<{ text: string } | { error: string }> {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_MS), headers: { Accept: 'text/calendar, */*' } })
      if (res.status === 404 || res.status === 401 || res.status === 403 || res.status === 410) return { error: 'This address no longer works. Google may have reset it; paste the new one from Calendar settings.' }
      if (!res.ok) return { error: `The calendar answered ${res.status}; keeping the last read.` }
      const text = await res.text()
      if (!/BEGIN:VCALENDAR/i.test(text)) return { error: 'That address did not return a calendar.' }
      return { text }
    } catch (err) {
      return { error: `Could not reach the calendar (${err instanceof Error ? err.message : String(err)}); keeping the last read.` }
    }
  }

  private load() {
    try {
      if (!existsSync(this.file)) return
      const opened = this.seal.open(readFileSync(this.file))
      if (!opened) return
      const d = JSON.parse(opened.text) as { sources?: Source[]; google?: Grant[]; plan?: PlanKept | null }
      this.grants = Array.isArray(d.google) ? d.google.filter((g) => g && typeof g.id === 'string' && typeof g.refresh === 'string').map((g) => ({ id: g.id, email: String(g.email ?? ''), refresh: g.refresh })) : []
      this.sources = Array.isArray(d.sources)
        ? d.sources.filter((s) => s && typeof s.id === 'string' && (byUrl(s) ? typeof s.url === 'string' : typeof s.cal === 'string' && this.grants.some((g) => g.id === s.account)))
        : []
      const p = d.plan
      if (p && typeof p.refresh === 'string' && this.grants.some((g) => g.id === p.account)) this.plan = { ...p, cal: typeof p.cal === 'string' ? p.cal : null, whose: String(p.whose ?? ''), alive: Array.isArray(p.alive) ? p.alive : [], took: p.took && typeof p.took === 'object' ? p.took : {}, at: typeof p.at === 'number' ? p.at : null }
      if (opened.reseal) this.save()
    } catch (err) {
      console.error('[calendar] could not read the calendar addresses:', err)
    }
  }

  private save() {
    try {
      if (!this.seal.available()) return
      keep(this.file, this.seal.seal(JSON.stringify({ sources: this.sources, google: this.grants, ...(this.plan ? { plan: this.plan } : {}) })))
    } catch (err) {
      console.error('[calendar] could not save the calendar addresses:', err)
    }
  }
}
