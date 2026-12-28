import type { Action, CalFeed, Epoch, Id, MayorlyState } from '../core/index'
import { alsoFrom, datesReading, FRESH, isTicked, keptOf, spanOf, stepsOf, type DatesAccess, type DatesReading, type Kept, type OwnCal, type OwnEvent } from './dates'

// When a device reads the calendars it has itself, and when it asks for them: the same on a Mac (main/dates.ts) and on an
// iPhone (phone/dates.ts), which each bring their own reader. The system is asked once by itself, as the Calendar tab opens
// for the first time and after birthdays' own question is over, never two at once and never at launch; Allow in Settings
// asks again for as long as the system has no answer. What was read goes in with `dispatch`: the app reading, not a person
// at the desk. Refused, or turned off, what this device alone gave is taken back out. Nothing is ever written to a calendar.

/** Read again this often while somebody can be there, as every outside calendar is. */
export const READ_EVERY_MS = 15 * 60_000
/** The Calendar tab opening reads again only when the last look is older than this. */
export const SHOWN_FRESH_MS = 2 * 60_000

/**
 * How soon to read again because of what became of the account's outside calendars, by another way in or on another
 * device: one more or one less may be one this device reads too, and one that shows its titles again has none until then.
 * Null: nothing that matters here.
 */
export function soonFor(was: readonly CalFeed[], is: readonly CalFeed[]): number | null {
  if (was === is) return null
  if (is.some((f) => f.titles && was.find((x) => x.id === f.id)?.titles === false)) return 1_000
  return was.map((f) => f.id).join() === is.map((f) => f.id).join() ? null : 20_000
}

export interface DatesView {
  /** This build can read the device's calendars. */
  reads: boolean
  on: boolean
  /** What the system said for Mayorly; null before it said. */
  access: DatesAccess | null
  asked: boolean
  /** The system's question is up. */
  asking: boolean
  /** The last reading of this run. */
  readAt: Epoch | null
  error: string | null
  /** The account has as many calendars as it holds, and one that is ticked found no room. */
  full: boolean
  cals: OwnCalView[]
}
export interface OwnCalView extends OwnCal {
  on: boolean
  /** The feed it is read into; null while it is not read, or nothing is on it. */
  feedId: Id | null
  events: number
  /** Shown once with one read by a sign-in or an address. */
  twice: boolean
  /** The other devices that read it too. */
  also: string[]
}
export const NO_DATES: DatesView = { reads: false, on: true, access: null, asked: false, asking: false, readAt: null, error: null, full: false, cals: [] }

export interface DatesDeps {
  /** The device's reader. Only `ask` ever asks the system, and only if it never answered. */
  reader: { status(): Promise<unknown>; ask(): Promise<unknown>; calendars(): Promise<unknown>; read(from: Epoch, to: Epoch, ids: string[]): Promise<unknown> }
  engine: { readonly state: MayorlyState; readonly deviceId: Id; dispatch(action: Action): void }
  /** The device's name, as the others see it. */
  name: string
  /** The person's choice on this device, in a file of its own. */
  load(): Promise<unknown>
  save(kept: Kept): Promise<void>
  /** Whether the calendar is still looked at, once birthdays' question is over. */
  there(): boolean
  /** Around the system's question. */
  asking?<T>(fn: () => Promise<T>): Promise<T>
  /** What this computer knows its other feeds by (Feeds.known). */
  known?(): Record<Id, string>
  show?(view: DatesView): void
  newId(): Id
  log(...a: unknown[]): void
  now?(): Epoch
}

export interface Dates {
  /** How it stands, asked of the system anew. */
  status(): Promise<DatesView>
  refresh(why: string): Promise<void>
  /** Read in a while; calls meanwhile join it. */
  soon(why: string, ms: number): void
  /** Allow: ask if the system never answered, then read. */
  ask(why: string): Promise<DatesView>
  /** The Calendar tab opened. `first`: over once birthdays' question is, and whether that was answered. */
  shown(first: Promise<boolean>): Promise<void>
  tick(key: string, on: boolean): Promise<DatesView>
  turn(on: boolean): Promise<DatesView>
  stop(): void
}

export function datesReader(deps: DatesDeps): Dates {
  const now = deps.now ?? Date.now
  const me = { id: deps.engine.deviceId, name: deps.name }
  let kept: Kept = FRESH
  let view: DatesView = { ...NO_DATES, reads: true }
  let triedAt: Epoch | null = null
  const set = (patch: Partial<DatesView>) => {
    view = { ...view, ...patch }
    deps.show?.(view)
  }
  // One call to the reader at a time; the next waits for the last.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => undefined)
    return next
  }
  const run = async (what: keyof DatesDeps['reader'], ...args: [] | [Epoch, Epoch, string[]]): Promise<DatesReading | null> => {
    try {
      return datesReading(await (deps.reader[what] as (...a: unknown[]) => Promise<unknown>)(...args), deps.engine.state.settings.calendar.tz)
    } catch (err) {
      deps.log('[dates]', `the reader failed (${what}): ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }
  const keep = async (k: Kept) => {
    const news = JSON.stringify(k) !== JSON.stringify(kept)
    kept = k
    if (news) await deps.save(k).catch((err: unknown) => deps.log('[dates]', `the choice could not be kept: ${err instanceof Error ? err.message : String(err)}`))
  }
  /** What was read goes into the account. `on` false takes back what this device gave, whatever was chosen. */
  const settle = async (cals: OwnCal[], events: OwnEvent[], on = kept.on) => {
    const had = deps.engine.state.calendar.feeds.length
    const x = stepsOf(deps.engine.state, me, { ...kept, on }, cals, events, now(), deps.newId, deps.known?.())
    for (const a of x.actions) deps.engine.dispatch(a)
    await keep({ ...x.kept, on: kept.on })
    const has = deps.engine.state.calendar.feeds.length
    if (has !== had) deps.log('[dates]', `${has} outside calendars in the account, ${had} before`)
    return x
  }

  const read = async (why: string): Promise<void> => {
    triedAt = now()
    if (!kept.on) {
      await settle([], [])
      return set({ on: false, readAt: null, error: null, full: false, cals: [] })
    }
    const list = await run('calendars')
    if (!list || list.error) return set({ ...(list ? { access: list.access } : {}), error: list?.error ?? 'The reader did not answer' })
    if (list.access !== 'authorized') {
      if (list.access !== 'notDetermined' && list.access !== 'unknown') await settle([], [], false)
      return set({ on: true, access: list.access, readAt: null, error: null, full: false, cals: [] })
    }
    const cals = list.cals ?? []
    const ids = cals.filter((c) => isTicked(c, kept)).map((c) => c.key)
    const { lo, hi } = spanOf(deps.engine.state, now())
    const got: DatesReading | null = ids.length ? await run('read', lo, hi, ids) : { access: 'authorized', events: [] }
    // A reading that failed says nothing of what is there.
    if (!got?.events || got.error) return set({ access: list.access, error: got?.error ?? 'The reader did not answer' })
    const x = await settle(cals, got.events)
    const was = view.readAt
    const rows = cals.map((c): OwnCalView => {
      const f = deps.engine.state.calendar.feeds.find((y) => y.id === x.of[c.key])
      return { ...c, on: isTicked(c, kept), feedId: f?.id ?? null, events: got.events!.filter((e) => e.cal === c.key).length, twice: !!f && !f.own, also: f ? alsoFrom(f, me.id) : [] }
    })
    set({ on: true, access: 'authorized', error: null, readAt: now(), full: x.full, cals: rows })
    if (was === null) deps.log('[dates]', `${cals.length} calendars on this device, ${ids.length} of them read (${why})`)
  }
  const refresh = (why: string) => serial(() => read(why))

  const loaded = serial(async () => {
    kept = keptOf(await deps.load().catch(() => null))
    const st = await run('status')
    set({ on: kept.on, asked: kept.askedAt !== null, ...(st ? { access: st.access } : {}) })
  })

  const ask = (why: string) =>
    serial(async () => {
      if (!kept.on) return
      const st = await run('status')
      if (st) set({ access: st.access })
      if (st?.access === 'notDetermined') {
        // Kept before the question: an app that ends while it is up does not ask again by itself.
        await keep({ ...kept, askedAt: now() })
        set({ asked: true, asking: true })
        deps.log('[dates]', `asked the system for its calendars (${why})`)
        try {
          const r = await (deps.asking ?? ((fn) => fn()))(() => run('ask'))
          if (r) set({ access: r.access })
        } finally {
          set({ asking: false })
        }
        if (view.access === 'notDetermined') return
      }
      await read(why)
    }).then(() => view)

  let pending: ReturnType<typeof setTimeout> | null = null
  let dueAt = 0
  return {
    refresh,
    ask,
    async status() {
      const was = view.access
      await serial(async () => {
        const st = await run('status')
        if (st) set({ access: st.access, ...(st.access === 'authorized' ? {} : { error: null }) })
      })
      // Allowed in the system's settings since the last look: read now, not in a quarter of an hour.
      if (kept.on && view.access === 'authorized' && (was !== 'authorized' || triedAt === null)) await refresh('allowed since the last look')
      return view
    },
    soon(why, ms) {
      // The sooner of two: what waits for a while anyway goes along with what a person did just now.
      if (pending && dueAt <= now() + ms) return
      if (pending) clearTimeout(pending)
      dueAt = now() + ms
      pending = setTimeout(() => {
        pending = null
        void refresh(why)
      }, ms)
    },
    async shown(first) {
      const answered = await first
      await loaded
      if (!kept.on) return
      const open = view.access === null || view.access === 'notDetermined'
      if (open && kept.askedAt === null) {
        // Left unanswered, or the calendar closed meanwhile: the next opening is soon enough.
        if (answered && deps.there()) await ask('the Calendar tab opened')
      } else if (triedAt === null || view.access !== 'authorized' || now() - triedAt > SHOWN_FRESH_MS) await refresh('the Calendar tab opened')
    },
    async tick(key, on) {
      await loaded
      await serial(async () => {
        await keep({ ...kept, ticks: { ...kept.ticks, [key]: on } })
        await read(on ? 'ticked in Settings' : 'unticked in Settings')
      })
      return view
    },
    async turn(on) {
      await loaded
      await serial(() => keep({ ...kept, on }))
      if (on) {
        set({ on })
        return ask('turned on in Settings')
      }
      await refresh('turned off in Settings')
      return view
    },
    stop() {
      if (pending) clearTimeout(pending)
      pending = null
    },
  }
}
