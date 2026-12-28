import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import type { Birthday } from '@core/index'
import type { BirthdayAccess } from '../shared/bridge'
import { onSessionToken } from './account'
import type { PhoneEngine } from './engine'
import { deviceName, readJson, writeJson } from './platform'

// The iPhone's Contacts on the calendar (MAYOR-58). BirthdaysPlugin.swift reads the name and
// birthday on each card, and this keeps them as this phone's list in the account (`birthdays/read`,
// dispatched: the app reading, not a person at the desk), which the calendars on the phone
// (ui/Calendar.tsx), the Mac and Windows show every year. The rules are the Mac's
// (src/main/birthdays.ts). iOS is asked once, by the app itself, a few seconds after launch or
// sign-in, while signed in, on screen and with the setting on; Allow in Settings and the setting
// turned back on ask again while iOS has still not answered. Read again at launch, back on screen
// and every six hours. Refused, or the setting off: this phone's list is taken back out. A reading
// that fails keeps the list as it was. The browser build has no plugin and does none of this.

/** iOS's question, and a reading, wait this long after launch, sign-in or coming back on screen. */
export const SETTLE_MS = 3_000
/** Read again this often while the app is on screen. */
export const READ_EVERY_MS = 6 * 60 * 60_000
/** A reading younger than this stands, unless iOS's answer changed since (Contacts allowed in the iPhone's Settings). */
export const FRESH_MS = 10 * 60_000

const ACCESS: readonly BirthdayAccess[] = ['notDetermined', 'restricted', 'denied', 'authorized', 'limited', 'unknown']

/** What the plugin said: iOS's answer for Mayorly, and the birthdays once it may read them. */
export interface ContactsReading {
  access: BirthdayAccess
  people?: unknown[]
  error?: string
}

/** The plugin's answer as it may be used, or null if it is not one. */
export function readingOf(x: unknown): ContactsReading | null {
  if (!x || typeof x !== 'object') return null
  const r = x as { status?: unknown; people?: unknown; error?: unknown }
  if (typeof r.status !== 'string' || !ACCESS.includes(r.status as BirthdayAccess)) return null
  return {
    access: r.status as BirthdayAccess,
    ...(Array.isArray(r.people) ? { people: r.people } : {}),
    ...(typeof r.error === 'string' ? { error: r.error.slice(0, 200) } : {}),
  }
}

/** BirthdaysPlugin.swift: `status` and `read` never ask iOS; `ask` asks only if iOS never answered. */
export interface BirthdaysPlugin {
  status(): Promise<unknown>
  read(): Promise<unknown>
  ask(): Promise<unknown>
  openSettings(): Promise<unknown>
}

/** For Settings: what iOS said, whether Mayorly asked, the last reading this run. */
export interface BirthdaysView {
  /** This build reads Contacts: the iPhone app, never the browser build. */
  available: boolean
  /** What iOS said for Mayorly; null before it said. */
  access: BirthdayAccess | null
  /** Whether Mayorly has asked iOS on this phone. */
  asked: boolean
  /** iOS's question is up. */
  asking: boolean
  /** The last reading this run: when, and how many birthdays it found. */
  readAt: number | null
  found: number | null
  error: string | null
}

export interface BirthdayDeps {
  plugin: BirthdaysPlugin
  /** The setting: whether this phone reads its Contacts. */
  on(): boolean
  /** Whether this phone's list in the account has anyone on it. */
  listed(): boolean
  /** Keep this reading as this phone's list ([]: take it back out). */
  keep(people: unknown[]): void
  /** Signed in: only then does the app ask iOS by itself. */
  signedIn(): boolean
  /** On screen and active: only then does the app ask iOS by itself. */
  foreground(): Promise<boolean>
  /** Whether iOS was asked on this phone before, and keeping that it was. */
  loadAsked(): Promise<boolean>
  saveAsked(at: number): Promise<void>
  show(view: BirthdaysView): void
  log(...a: unknown[]): void
  now?: () => number
}

export interface Birthdays {
  /** Read if iOS allows, or the first time ask it by itself; take this phone's list out when off or refused. */
  refresh(why: string): Promise<void>
  /** Allow, or the setting turned on: ask iOS if it never answered, else read. */
  ask(why: string): Promise<void>
  /** Refresh SETTLE_MS from now; calls meanwhile join it. */
  soon(why: string): void
  /**
   * Its own question is neither up nor about to come, brought on now where it was: the calendars' (dates.ts) comes after it
   * and never beside it. False: it was not answered, or still waits for its moment.
   */
  over(): Promise<boolean>
  stop(): void
}

export function birthdayReader(deps: BirthdayDeps): Birthdays {
  const now = deps.now ?? Date.now
  let view: BirthdaysView = { available: true, access: null, asked: false, asking: false, readAt: null, found: null, error: null }
  const set = (patch: Partial<BirthdaysView>) => {
    view = { ...view, ...patch }
    deps.show(view)
  }
  // One call to the plugin at a time; the next waits for the last.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => undefined)
    return next
  }
  const run = async (mode: 'status' | 'read' | 'ask'): Promise<ContactsReading | null> => {
    try {
      return readingOf(await deps.plugin[mode]())
    } catch (err) {
      deps.log('[birthdays]', `the plugin failed (${mode}): ${err instanceof Error ? err.message : String(err)}`)
      return null
    }
  }
  // An empty reading: this iPhone's list out of the account, and other devices' lists gone quiet with it.
  // The reducer writes nothing when there is nothing to take out.
  const takeOut = (why: string) => {
    const had = deps.listed()
    deps.keep([])
    if (had) deps.log('[birthdays]', `this iPhone's birthdays taken out of the account: ${why}`)
  }
  const apply = (r: ContactsReading | null, why: string) => {
    if (!r) {
      set({ error: 'iOS did not answer' })
      return
    }
    if (r.error) {
      set({ access: r.access, error: r.error })
      deps.log('[birthdays]', `Contacts could not be read (${why}): ${r.error}`)
      return
    }
    if (r.access === 'authorized' || r.access === 'limited') {
      const people = r.people ?? []
      const was = view.found
      set({ access: r.access, error: null, readAt: now(), found: people.length })
      if (!deps.on()) return
      deps.keep(people)
      if (was !== people.length) deps.log('[birthdays]', `${people.length} birthdays in Contacts (${why})`)
      return
    }
    set({ access: r.access, error: null })
    if (r.access === 'denied' || r.access === 'restricted') takeOut(`Contacts ${r.access === 'denied' ? 'refused' : 'restricted'} in the iPhone's Settings`)
  }
  const askIos = async (why: string) => {
    set({ asked: true, asking: true })
    // Kept before the question: an app ended while it is up does not ask again by itself.
    await deps.saveAsked(now()).catch(() => undefined)
    deps.log('[birthdays]', `asked iOS for Contacts (${why})`)
    try {
      apply(await run('ask'), why)
    } finally {
      set({ asking: false })
    }
  }
  const refresh = (why: string) =>
    serial(async () => {
      if (!deps.on()) return takeOut('turned off in Settings')
      if (view.readAt !== null && now() - view.readAt < FRESH_MS) {
        const st = await run('status')
        if (st && st.access === view.access) return
      }
      const r = await run('read')
      apply(r, why)
      if (r?.access === 'notDetermined' && !view.asked && deps.on() && deps.signedIn() && (await deps.foreground())) await askIos(why)
    })
  const ask = (why: string) =>
    serial(async () => {
      if (!deps.on()) return
      const st = await run('status')
      if (st) set({ access: st.access })
      if (st?.access === 'notDetermined') await askIos(why)
      else apply(await run('read'), why)
    })
  let pending: ReturnType<typeof setTimeout> | null = null
  const soon = (why: string) => {
    if (pending) return
    pending = setTimeout(() => {
      pending = null
      void refresh(why)
    }, SETTLE_MS)
  }
  // What iOS says, for Settings, at once: asking that never puts the question.
  void serial(async () => {
    const asked = await deps.loadAsked().catch(() => false)
    const st = await run('status')
    set({ asked, ...(st ? { access: st.access } : {}) })
  })
  const timer = setInterval(() => void refresh('every six hours'), READ_EVERY_MS)
  soon('at launch')
  return {
    refresh,
    ask,
    soon,
    async over() {
      if (pending) {
        clearTimeout(pending)
        pending = null
        void refresh('the Calendar tab opened')
      }
      await queue
      return view.access !== 'notDetermined' || view.asked || !deps.on() || !deps.signedIn()
    },
    stop() {
      clearInterval(timer)
      if (pending) clearTimeout(pending)
      pending = null
    },
  }
}

// The app's own: one reader for the phone's engine, and what Settings shows of it.

const Plugin = registerPlugin<BirthdaysPlugin>('Birthdays')
/** Beside the state in the Library folder: when iOS was asked. */
const FILE = 'birthdays.json'
const NONE: BirthdaysView = { available: false, access: null, asked: false, asking: false, readAt: null, found: null, error: null }

let shown: BirthdaysView = NONE
const subs = new Set<() => void>()
let reader: Birthdays | null = null
let engineRef: PhoneEngine | null = null
let come = () => {}
/** Contacts are looked at from here on: only then can it be said that their question is over. */
const began = new Promise<void>((done) => (come = done))
/** What the calendars wait for before they ask iOS themselves. */
export const contactsAnswered = async (): Promise<boolean> => !Capacitor.isPluginAvailable('Birthdays') || (await began, reader!.over())

export function useBirthdays(): BirthdaysView {
  return useSyncExternalStore((f) => {
    subs.add(f)
    return () => subs.delete(f)
  }, () => shown)
}

export function startBirthdays(engine: PhoneEngine): void {
  if (reader || engine.scratch || !Capacitor.isPluginAvailable('Birthdays')) return
  engineRef = engine
  let token: string | null = null
  reader = birthdayReader({
    plugin: Plugin,
    on: () => engine.state.settings.birthdays,
    listed: () => (engine.state.birthdays?.[engine.deviceId]?.people.length ?? 0) > 0,
    keep: (people) => engine.dispatch({ type: 'birthdays/read', people: people as Birthday[], from: deviceName }),
    signedIn: () => token !== null,
    foreground: async () => document.visibilityState === 'visible' && (await CapApp.getState().then((s) => s.isActive, () => true)),
    loadAsked: async () => typeof (await readJson<{ askedAt?: unknown }>(FILE))?.askedAt === 'number',
    saveAsked: (at) => writeJson(FILE, { askedAt: at }),
    show: (v) => {
      shown = v
      subs.forEach((f) => f())
    },
    log: (...a) => console.log(...a),
  })
  come()
  // Signed in: the question may come a few seconds later, as at launch.
  onSessionToken((t, renewed) => {
    const was = token
    token = t
    if (t && !was && !renewed) reader?.soon('signed in')
  })
  // A listener of its own: the engine's onForeground is the account's.
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive) reader?.soon('back on screen')
  }).catch(() => {})
  let on = engine.state.settings.birthdays
  engine.on((s) => {
    if (s.settings.birthdays === on) return
    on = s.settings.birthdays
    // The switch on this phone asks iOS again if it never answered. Turned on by another device (the setting is
    // universal, core/scope.ts), it is as at launch: read, and iOS asked by the app itself only the first time.
    if (on && turned) void reader?.ask('turned on in Settings')
    else void reader?.refresh(on ? 'turned on from another device' : 'turned off in Settings')
  })
}

/** The switch was turned on this phone just now, not by a sync. */
let turned = false

/** Settings' switch: the app's change, so it claims nothing. */
export function setBirthdaysOn(on: boolean): void {
  turned = true
  engineRef?.dispatch({ type: 'settings/update', patch: { birthdays: on } })
  turned = false
}

/** Settings' Allow: iOS asks again if it never answered, else Contacts are read. */
export function allowContacts(): Promise<void> {
  return reader?.ask('Allow in Settings') ?? Promise.resolve()
}

/** Mayorly's page in the iPhone's Settings, where Contacts are turned back on. */
export function openContactsSettings(): void {
  void Plugin.openSettings().catch(() => {})
}
