import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { datesReader, NO_DATES, READ_EVERY_MS, type Dates, type DatesDeps, type DatesView } from '../shared/datesread'
import { remindersOf, type RemindersRead } from '../shared/import'
import { pace as here, type Pace } from './pace'
import { replace } from './whole'

// The calendars and the reminders a Mac has itself, read by a small program (dates.swift, built into the app's Resources
// by scripts/mac-watch.mjs) that writes nothing there. The calendars are read as outside calendars, by the rules the
// iPhone has as well (shared/datesread.ts): at launch, every quarter of an hour while somebody can be there, as they are
// back and as the Calendar tab opens. The reminders are read once, when the person asks for them to be brought in. What
// was ticked is in dates.json beside the save, of this Mac alone.

/** The reader inside the app. None in the App Store's build, nor off a Mac: then there is nothing of all this. */
export const datesBin = (resources: string): string => join(resources, 'dates')

/** How long a reading may take, and how long macOS's question may stay unanswered before it is put away (Allow asks again). */
export const RUN_MS = 60_000
export const ASK_MS = 10 * 60_000
/** The first look, after the sync and birthdays have had theirs. */
export const FIRST_MS = 20_000

/** Runs the reader once and gives what it said. Throws when it could not run or said nothing it should. */
export function runDates(bin: string, args: string[], timeoutMs: number): Promise<unknown> {
  return new Promise((done, failed) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
      const lines = String(stdout ?? '').trim().split('\n')
      try {
        done(JSON.parse(lines[lines.length - 1]))
      } catch {
        failed(new Error(err ? `it ended early (${err.killed ? 'no answer in time' : (err.code ?? 'no code')})` : 'it said nothing'))
      }
    })
  })
}

export interface MacDatesDeps extends Pick<DatesDeps, 'engine' | 'name' | 'there' | 'known' | 'log' | 'newId'> {
  /** The reader; '' where nothing is read. */
  bin: string
  dataDir: string
  /** Around macOS's question, which takes the focus from the deck and must not close it. */
  asking<T>(fn: () => Promise<T>): Promise<T>
  show(view: DatesView): void
  run?: (args: string[], timeoutMs: number) => Promise<unknown>
  pace?: Pick<Pace, 'poll' | 'away'>
}
export type MacDates = Dates & { reminders(): Promise<RemindersRead> }

const NOTHING: MacDates = {
  status: async () => NO_DATES, ask: async () => NO_DATES, tick: async () => NO_DATES, turn: async () => NO_DATES,
  refresh: async () => {}, soon: () => {}, shown: async () => {}, stop: () => {},
  reminders: async () => ({ access: 'unknown', file: null, error: null }),
}

export function macDates(deps: MacDatesDeps): MacDates {
  if (!deps.run && (!deps.bin || !existsSync(deps.bin))) return NOTHING
  const run = deps.run ?? ((args: string[], timeoutMs: number) => runDates(deps.bin, args, timeoutMs))
  const pace = deps.pace ?? here
  const file = join(deps.dataDir, 'dates.json')
  const me = String(process.pid)
  const dates = datesReader({
    ...deps,
    reader: {
      status: () => run(['status'], RUN_MS), ask: () => run(['ask', me], ASK_MS), calendars: () => run(['calendars'], RUN_MS),
      read: (from, to, ids) => run(['read', String(from), String(to), ...ids], RUN_MS),
    },
    load: async () => JSON.parse(readFileSync(file, 'utf8')) as unknown,
    save: async (kept) => replace(file, JSON.stringify(kept)),
  })
  let stopPoll = () => {}
  const first = setTimeout(() => {
    stopPoll = pace.poll(() => void dates.refresh('by the clock'), () => (pace.away() ? null : READ_EVERY_MS))
  }, FIRST_MS)
  return {
    ...dates,
    // macOS asks only where it was never answered, and until then nobody can say that it will.
    async reminders() {
      const r = await remindersOf(() => deps.asking(() => run(['reminders', me], ASK_MS)))
      if (r.error) deps.log('[dates]', `the reminders could not be read: ${r.error}`)
      return r
    },
    stop() {
      clearTimeout(first)
      stopPoll()
      dates.stop()
    },
  }
}
