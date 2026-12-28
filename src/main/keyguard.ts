import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { CONTROL_OPTION_APPS } from '../shared/accelerator'
import { ALONE_AFTER_MS, guardLine, triedOf } from '../shared/keyguard'
import { helpers } from './helpers'
import { log } from './log'
import { pace as here, type Pace } from './pace'

// macOS: whether the keyboard is guarded, which holds back every shortcut made of Option and a letter while some
// program has the cursor in a password box (MAYOR-87). A small helper says so (keyguard.swift, built into the app's
// Resources by scripts/mac-watch.mjs), and which of the programs that use Control and Option themselves are running,
// whose keys the shortcuts' twins leave alone (hotkeys.ts). Gone when Mayorly is; started again a few times if it falls.

export interface KeyGuard {
  /** Guarded right now; null before the helper has said, and once it cannot. */
  on(): boolean | null
  /** Those programs that run now; null before the helper has said. */
  running(): string[] | null
  /** Where the windows on the screens are, the one in front first and Mayorly's own left out. Frames alone. None while no helper runs. */
  windows(): Promise<Frame[]>
  stop(): void
}
export interface Frame { x: number; y: number; width: number; height: number }

export interface KeyGuardEvents {
  /** The guard went up or down. */
  changed?: () => void
  /** A program that uses Control and Option started or quit, or it is known now which of them run. */
  running?: () => void
  /** Keys were pressed with Option held, on their own, while the guard was up: most likely a shortcut that did nothing. */
  held?: () => void
}

const HOUR_MS = 3_600_000
const RESTARTS = 5
/** One that ran this long before it fell counts as sound: the next fall is the first again. */
const STEADY_MS = 10 * 60_000

/** The helper: inside the app, or built in the checkout for `npm run dev` (node scripts/mac-watch.mjs). None in the App Store's build. */
function start(): ChildProcess | null {
  const bin = app.isPackaged ? join(process.resourcesPath, 'keyguard') : join(app.getAppPath(), 'build', 'mac', 'keyguard')
  if (!existsSync(bin)) return null
  return spawn(bin, ['--parent', String(process.pid), '--apps', Object.keys(CONTROL_OPTION_APPS).join(',')], { stdio: ['pipe', 'pipe', 'ignore'] })
}

export function keyGuard(events: KeyGuardEvents = {}, spawnHelper: () => ChildProcess | null = start, pace: Pace = here): KeyGuard {
  let child: ChildProcess | null = null
  let wanted = false
  let falls = 0
  const at = helpers.known('keys', () => {
    falls = 0
    if (wanted) run()
    else at.rests()
  })
  let on: boolean | null = null
  let running: string[] | null = null
  let tries = 0
  let quiet: ReturnType<typeof setTimeout> | null = null
  // For the log's line once an hour.
  let since: number | null = null
  let hour = { ms: 0, times: 0, held: 0 }
  const count = () => {
    if (since === null) return
    hour.ms += Date.now() - since
    since = Date.now()
  }
  const hourly = setInterval(() => {
    count()
    const { ms, times, held } = hour
    hour = { ms: 0, times: 0, held: 0 }
    // A sleep with the guard up is no more than the hour.
    if (ms || held) log.info('[keys]', `macOS guarded the keyboard for ${Math.min(60, Math.max(1, Math.round(ms / 60_000)))} of the last 60 minutes (${times} ${times === 1 ? 'time' : 'times'}); meanwhile something was pressed with Option by itself: ${held}`)
  }, HOUR_MS)
  hourly.unref?.()

  const guarded = (now: boolean | null) => {
    if (now === on) return
    count()
    since = now ? Date.now() : null
    if (now) hour.times++
    on = now
    events.changed?.()
  }
  const uses = (ids: string[]) => {
    if (ids.join() === running?.join()) return
    running = ids
    events.running?.()
  }
  // Whoever asked where the windows are, until the helper says.
  let asked: ((frames: Frame[]) => void)[] = []
  const told = (frames: Frame[]) => {
    const all = asked
    asked = []
    for (const f of all) f(frames)
  }
  const hear = (text: string) => {
    const line = guardLine(text)
    if (!line) return
    if ('windows' in line) return told(line.windows)
    if ('guard' in line) return guarded(line.guard)
    if ('running' in line) return uses(line.running)
    tries = triedOf(tries, line)
    if (quiet) clearTimeout(quiet)
    quiet = tries
      ? setTimeout(() => {
          tries = 0
          quiet = null
          hour.held++
          events.held?.()
        }, ALONE_AFTER_MS)
      : null
  }
  const run = () => {
    if (!wanted || child || falls > RESTARTS) return
    let c: ChildProcess | null
    try {
      c = spawnHelper()
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      log.warn('[keys]', `the helper cannot run: ${why}`)
      return at.over(why)
    }
    if (!c) return
    child = c
    at.runs()
    const began = Date.now()
    createInterface({ input: c.stdout! }).on('line', (l) => void (child === c && hear(l)))
    // It may be gone by the time it is asked.
    c.stdin?.on('error', () => {})
    const gone = (how: string) => {
      if (child !== c) return
      child = null
      told([])
      guarded(null)
      if (Date.now() - began > STEADY_MS) falls = 0
      log.warn('[keys]', `the helper stopped (${how})${falls < RESTARTS ? '; starting it again' : ' once too often: left alone for a while'}`)
      if (falls++ >= RESTARTS) return at.over(how)
      at.falls(how)
      setTimeout(run, 10_000)
      // Nobody says any more what runs, and a twin on a window manager's key would do two things at once: left as they are.
    }
    // One that never started says so here, and has no exit.
    c.on('error', (err) => gone(err.message))
    c.on('exit', (code, signal) => gone(String(code ?? signal)))
  }
  let over = false
  // Nobody presses anything behind a locked screen: no helper meanwhile, and whether the guard is up is not known.
  const leave = pace.whileHere(
    () => {
      wanted = true
      run()
    },
    () => {
      wanted = false
      const c = child
      child = null
      told([])
      if (!over) guarded(null)
      if (falls <= RESTARTS) at.rests()
      c?.kill()
    },
  )
  return {
    on: () => on,
    running: () => running,
    windows: () =>
      new Promise((done) => {
        if (!child?.stdin?.writable) return done([])
        asked.push(done)
        child.stdin.write('windows\n')
      }),
    stop: () => {
      over = true
      leave()
      clearInterval(hourly)
      if (quiet) clearTimeout(quiet)
    },
  }
}
