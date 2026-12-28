import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { BirthdayAccess, BirthdayStatus } from '../shared/bridge'
import { helpers } from './helpers'

// A Mac's Contacts on the calendar (MAYOR-58). A small reader (contacts.swift, built into the app's
// Resources by scripts/mac-watch.mjs) gives each card's name and birthday, and this keeps them as this
// Mac's list in the account (`birthdays/read`, dispatched: the app reading, not a person at the desk).
// macOS asks the person once, in Mayorly's name: the first time the Calendar tab opens, never at
// launch, where its prompt would take the focus from the deck (What changed) and so close it; Allow in
// Settings and turning the setting back on ask too. Read again at launch, every six hours, after a
// sleep and when the Calendar tab opens. Refused, or the setting off: this Mac's list is taken back out.

/** The reader, as `app.isPackaged` decides: inside the app, or built in the checkout for `npm run dev`. */
export function contactsBin(packaged: boolean, resources: string, appPath: string): string {
  return packaged ? join(resources, 'contacts') : join(appPath, 'build', 'mac', 'contacts')
}

const ACCESS: readonly BirthdayAccess[] = ['notDetermined', 'restricted', 'denied', 'authorized', 'limited', 'unknown']

/** What the reader said: macOS's answer for Mayorly, and the birthdays once it may read them. */
export interface ContactsReading {
  access: BirthdayAccess
  people?: unknown[]
  error?: string
}

/** One line from the reader, or null if it is not one. */
export function contactsLine(line: string): ContactsReading | null {
  let x: unknown
  try {
    x = JSON.parse(line)
  } catch {
    return null
  }
  if (!x || typeof x !== 'object') return null
  const r = x as { status?: unknown; people?: unknown; error?: unknown }
  if (typeof r.status !== 'string' || !ACCESS.includes(r.status as BirthdayAccess)) return null
  return {
    access: r.status as BirthdayAccess,
    ...(Array.isArray(r.people) ? { people: r.people } : {}),
    ...(typeof r.error === 'string' ? { error: r.error.slice(0, 200) } : {}),
  }
}

export type ContactsMode = 'status' | 'read' | 'ask'

/** Runs the reader once; null when it could not run or said nothing it should. */
export function runContacts(bin: string, mode: ContactsMode, timeoutMs: number, parent = process.pid): Promise<ContactsReading | null> {
  return new Promise((resolve) => {
    execFile(bin, mode === 'ask' ? ['ask', String(parent)] : [mode], { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (_err, stdout) => {
      const lines = String(stdout ?? '').trim().split('\n')
      resolve(contactsLine(lines[lines.length - 1] ?? ''))
    })
  })
}

/** How long a reading may take; a large address book reads in about a second. */
export const READ_TIMEOUT_MS = 60_000
/** How long macOS's question may stay unanswered before it is put away (asked again from Settings). */
export const ASK_TIMEOUT_MS = 10 * 60_000
/** Read again this often while Mayorly runs. */
export const READ_EVERY_MS = 6 * 60 * 60_000
/** The Calendar tab opening reads again only when the last reading is older than this. */
export const SHOWN_FRESH_MS = 10 * 60_000

export interface BirthdayDeps {
  /** The reader; none in a build without it (Windows, the App Store's). */
  bin: string
  /** Beside the save: birthdays.json, when macOS was asked. */
  dataDir: string
  /** The setting: whether this computer reads its Contacts. */
  on(): boolean
  /** Whether this computer's list in the account has anyone on it. */
  listed(): boolean
  /** Keep this reading as this computer's list ([]: take it back out). */
  keep(people: unknown[]): void
  /** Around macOS's question, which takes the focus from the deck and must not close it. */
  asking<T>(fn: () => Promise<T>): Promise<T>
  log(...a: unknown[]): void
  run?: (mode: ContactsMode, timeoutMs: number) => Promise<ContactsReading | null>
  now?: () => number
}

export interface Birthdays {
  /** For Settings: whether this computer reads Contacts, what macOS said, the last reading. */
  status(): Promise<BirthdayStatus>
  /** Read now, if macOS allows; take this computer's list back out when off or refused. */
  refresh(why: string): Promise<void>
  /** Ask macOS if it never was (or again, with `again`: Allow in Settings, the setting turned on), then read. */
  ask(why: string, again?: boolean): Promise<BirthdayStatus>
  /**
   * The Calendar tab opened: ask the first time macOS has not been answered, else read if the last try is old. Over once
   * its question is, with whether that was answered: the calendars' own (dates.ts) comes after it, never beside it.
   */
  shown(): Promise<boolean>
  stop(): void
}

export function birthdayReader(deps: BirthdayDeps): Birthdays {
  const now = deps.now ?? Date.now
  const run = deps.run ?? ((mode: ContactsMode, timeoutMs: number) => runContacts(deps.bin, mode, timeoutMs))
  const reads = !!deps.run || existsSync(deps.bin)
  const file = join(deps.dataDir, 'birthdays.json')
  let asked = (() => {
    try {
      return typeof (JSON.parse(readFileSync(file, 'utf8')) as { askedAt?: unknown }).askedAt === 'number'
    } catch {
      return false
    }
  })()
  let access: BirthdayAccess | null = null
  let readAt: number | null = null
  // The last time it read or asked, whatever came of it: the Calendar tab opening waits on this.
  let triedAt: number | null = null
  let found: number | null = null
  let error: string | null = null
  // One reading at a time; the next waits for the last.
  let queue: Promise<unknown> = Promise.resolve()
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => undefined)
    return next
  }
  // An empty reading: this Mac's list out of the account, and other devices' lists gone quiet with it.
  // The reducer writes nothing when there is nothing to take out.
  const takeOut = (why: string) => {
    const had = deps.listed()
    deps.keep([])
    if (had) deps.log('[birthdays]', `this Mac's birthdays taken out of the account: ${why}`)
  }
  // It runs once a reading, and six hours are long to wait for the next where one came to nothing.
  const at = helpers.known('contacts', () => void refresh('tried again'))
  const granted = (a: BirthdayAccess | null) => a === 'authorized' || a === 'limited'
  const apply = (r: ContactsReading | null, why: string) => {
    if (!r) {
      error = 'The Contacts reader did not answer'
      deps.log('[birthdays]', `the reader did not answer (${why})`)
      return at.over('it did not answer')
    }
    at.rests()
    access = r.access
    if (r.error) {
      error = r.error
      deps.log('[birthdays]', `Contacts could not be read (${why}): ${r.error}`)
      return
    }
    error = null
    if (granted(r.access)) {
      const people = r.people ?? []
      const was = found
      readAt = now()
      found = people.length
      if (!deps.on()) return
      deps.keep(people)
      if (was !== found) deps.log('[birthdays]', `${found} birthdays in Contacts (${why})`)
    } else if (r.access === 'denied' || r.access === 'restricted') {
      readAt = null
      found = null
      takeOut(`Contacts ${r.access === 'denied' ? 'refused' : 'restricted'} in System Settings`)
    }
  }
  const refresh = (why: string) =>
    serial(async () => {
      if (!reads) return
      if (!deps.on()) return at.rests(), takeOut('turned off in Settings')
      triedAt = now()
      apply(await run('read', READ_TIMEOUT_MS), why)
    })
  const status = async (): Promise<BirthdayStatus> => {
    if (reads) {
      const r = await run('status', 10_000)
      if (r) {
        // Allowed in System Settings since the last look: read them now, not in six hours.
        if (granted(r.access) && !granted(access) && access !== null && deps.on()) void refresh('Contacts allowed in System Settings')
        // An error is a reading's; with nothing to read, it no longer stands.
        if (!granted(r.access)) error = null
        access = r.access
      }
    }
    return { reads, access, asked, readAt, found, error }
  }
  const ask = (why: string, again = false) =>
    serial(async () => {
      if (!reads || !deps.on()) return
      triedAt = now()
      const st = await run('status', 10_000)
      if (st) access = st.access
      if (st?.access === 'notDetermined' && (!asked || again)) {
        asked = true
        try {
          writeFileSync(file, JSON.stringify({ askedAt: now() }))
        } catch {
          // Asked again at the next launch.
        }
        deps.log('[birthdays]', `asked macOS for Contacts (${why})`)
        const r = await deps.asking(() => run('ask', ASK_TIMEOUT_MS))
        // Left unanswered (the reader put away after ASK_TIMEOUT_MS, Mayorly quit): no error, Allow asks again.
        if (r) apply(r, why)
        else deps.log('[birthdays]', `macOS's question was not answered (${why})`)
      } else {
        apply(await run('read', READ_TIMEOUT_MS), why)
      }
    }).then(status)
  const timer = setInterval(() => void refresh('every six hours'), READ_EVERY_MS)
  const first = setTimeout(() => void refresh('at launch'), 15_000)
  return {
    status,
    refresh,
    ask,
    async shown() {
      // One that Allow in Settings brought up is still there.
      await queue
      if (!reads || !deps.on()) return true
      if (!asked && (access === null || access === 'notDetermined')) return (await ask('the Calendar tab opened')).access !== 'notDetermined'
      // A reading never asks, so one is free while Contacts are not allowed: they may have been since.
      if (triedAt === null || !granted(access) || now() - triedAt > SHOWN_FRESH_MS) void refresh('the Calendar tab opened')
      return true
    },
    stop() {
      clearInterval(timer)
      clearTimeout(first)
    },
  }
}
