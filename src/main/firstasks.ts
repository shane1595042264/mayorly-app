import { app, type MessageBoxOptions } from 'electron'
import { accessSync, constants, existsSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { uptime } from 'node:os'
import { log } from './log'
import { replace } from './whole'

// Two questions Mayorly asks once in its life on a computer, and never again, whatever the answer: whether it is to open
// as somebody logs in, where they have just started the computer and had to open it by hand; and on a Mac whether it may
// move itself to Applications, where it was opened out of its disk image or out of Downloads.

/** What was asked and answered, and when: asks.json beside the save. */
export interface Asked { login?: number; applications?: number }

/** A computer started this long ago at most: whoever opens Mayorly by hand now looked for it and did not find it. */
export const JUST_STARTED_MS = 10 * 60_000

/**
 * Whether to ask about opening at login. Not on a first run, whose welcome has it; not of the portable exe, which is
 * somewhere else each time; and not where Mayorly ran since the computer started: then it is an update, or somebody who quit it.
 */
export const loginDue = (x: { asked: Asked; fresh: boolean; on: boolean; portable: boolean; upMs: number; now: number; lastBeat: number | null }): boolean =>
  !x.asked.login && !x.fresh && !x.on && !x.portable && x.upMs < JUST_STARTED_MS && (x.lastBeat === null || x.lastBeat < x.now - x.upMs)

/**
 * Whether to offer the move: a Mac's app that runs off its disk image, out of Downloads, or out of the place macOS puts
 * one that was only just unpacked. Anywhere else it was put there by somebody, another disk's Applications too.
 */
export const placeDue = (x: { asked: Asked; bundle: string; downloads: string; settled: boolean; writable: boolean }): boolean =>
  !x.asked.applications && !x.settled && x.bundle.endsWith('.app')
  && (x.bundle.includes('/AppTranslocation/') || x.bundle.startsWith(x.downloads + sep) || (x.bundle.startsWith('/Volumes/') && !x.writable))

export const LOGIN_QUESTION: MessageBoxOptions = {
  type: 'question', title: 'Mayorly', message: 'Open Mayorly as you log in?', buttons: ['Yes', 'No thanks'], defaultId: 0, cancelId: 1, noLink: true,
  detail: 'Your tomato is then there each time you start the computer. This is asked once. Settings, Pet and text, has it at any time.',
}
export const placeQuestion = (there: boolean): MessageBoxOptions => ({
  type: 'question', title: 'Mayorly', message: 'Move Mayorly to Applications?', buttons: ['Move it', 'Not now'], defaultId: 0, cancelId: 1, noLink: true,
  detail: `It runs from where it came down, and cannot update itself there.${there ? ' There is one in Applications already, which goes to the trash.' : ''} Mayorly opens again by itself, with all your tasks. This is asked once.`,
})

const FIRST_MS = 40_000
const AGAIN_MS = 30_000

export function firstAsks(o: {
  file: string
  fresh: boolean
  lastBeat: number | null
  /** Whether it opens at login now. */
  opens(): boolean
  /** Asks where it is in nobody's way, and gives the button; null when it could not be asked just now. */
  ask(q: MessageBoxOptions): Promise<number | null>
  /** Something that brings up a dialog of the system's, with nothing of ours over it. */
  under<T>(fn: () => Promise<T>): Promise<T>
  setOpens(): void
  say(text: string, oops?: boolean): void
}) {
  if (!app.isPackaged) return
  let asked: Asked = {}
  try {
    asked = JSON.parse(readFileSync(o.file, 'utf8')) as Asked
  } catch {
    // Never asked anything.
  }
  const keep = (what: keyof Asked) => {
    asked = { ...asked, [what]: Date.now() }
    try {
      replace(o.file, JSON.stringify(asked), false)
    } catch (err) {
      log.warn('[ask once]', err instanceof Error ? err.message : String(err))
    }
  }

  const bundle = process.execPath.split('/Contents/MacOS/')[0]
  const place = process.platform === 'darwin' && placeDue({ asked, bundle, downloads: app.getPath('downloads'), settled: app.isInApplicationsFolder(), writable: writable(bundle) })
  // As it was when Mayorly started: by the time it can be asked the computer may have been up for longer.
  const login = loginDue({ asked, fresh: o.fresh, on: o.opens(), portable: !!process.env.PORTABLE_EXECUTABLE_DIR, upMs: uptime() * 1000, now: Date.now(), lastBeat: o.lastBeat })
  if (!place && !login) return

  /** One question a start, and the move first: what opens at login has to be in its place for good. */
  const go = async (): Promise<boolean> => {
    if (place) {
      const there = existsSync(join('/Applications', 'Mayorly.app'))
      const answer = await o.ask(placeQuestion(there))
      if (answer === null) return false
      keep('applications')
      log.info('[ask once]', `to Applications: ${answer === 0 ? 'yes' : 'no'}`)
      if (answer !== 0) return true
      try {
        // It quits and opens again from there by itself. Who is asked about the one that is there already was asked above.
        const moved = await o.under(async () => app.moveToApplicationsFolder({ conflictHandler: () => true }))
        if (!moved) o.say('Mayorly stays where it is. Drag it to Applications in Finder', true)
      } catch (err) {
        log.warn('[ask once]', 'could not move:', err instanceof Error ? err.message : String(err))
        o.say('Could not move. Quit Mayorly and drag it to Applications in Finder', true)
      }
      return true
    }
    if (o.opens()) return true
    const answer = await o.ask(LOGIN_QUESTION)
    if (answer === null) return false
    keep('login')
    log.info('[ask once]', `open at login: ${answer === 0 ? 'yes' : 'no'}`)
    if (answer === 0) {
      o.setOpens()
      o.say('Mayorly opens as you log in')
    }
    return true
  }
  const later = (ms: number) => void setTimeout(() => void go().then((done) => done || later(AGAIN_MS), (err: unknown) => log.warn('[ask once]', String(err))), ms).unref()
  later(FIRST_MS)
}

function writable(path: string): boolean {
  try {
    accessSync(path, constants.W_OK)
    return true
  } catch {
    return false
  }
}
