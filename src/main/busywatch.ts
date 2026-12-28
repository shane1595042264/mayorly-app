import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { busyLine, busyWhy, callers, heardInRoom, type BusyReading } from '../shared/busy'
import type { HelperId } from '../shared/helpers'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import { pace as here, type Pace } from './pace'
import SCRIPT from './busy-watch.ps1?raw'

// Whether you are in a call or behind something full screen, for the eye break (eyes.ts), which must
// never land on either but in force mode, and for voice, which sends nothing that is said in a call, may stop listening during one
// and rests while something plays in the room (voice/service.ts, a reader of its own that looks at the sound alone).
// A small reader says so once a second, and only while a break is near, or
// when it is asked (`ask`), with nothing to do in between: busy.swift on a Mac (built into the app's Resources by scripts/mac-watch.mjs), one hidden PowerShell on Windows
// (busy-watch.ps1, written beside the AI watcher in ~/.mayorly). shared/busy.ts makes a reason of it.

export interface BusyWatch {
  /** Read while this is on, and not otherwise. `asked`: only when it is asked, with no timer; `closely`: once a second, whatever its pace. */
  want(on: boolean | 'asked' | 'closely'): void
  /** Why a break waits: a call, something full screen, or 'checking' until a fresh reading is in; null when nothing is in the way. */
  why(): string | null
  /** The apps in a call now; null until a fresh reading is in. */
  calls(): string[] | null
  /** The same by a reading taken for this question; null when nobody can tell, or not within this many ms. */
  ask(within?: number): Promise<string[] | null>
  /** Whose sound fills the room, by a reading taken for this question; null as for `ask`. */
  hears(within?: number): Promise<string[] | null>
  /** No reading can be had here, so nobody can say it is safe to black the screen out. */
  blind(): boolean
  stop(): void
}

const EVERY_MS = 1000
/** A reading this much later than the next was due says nothing about now. */
const STALE_MS = 5000
/** Wanted this long without a reading, or since the last good one: there will be none. Windows takes a few seconds to start the reader. */
const BLIND_MS = 25_000
const RESTARTS = 3
/** A reading takes a few ms; this long after it was asked for there is none. */
const ASKED_MS = 500

/** The Mac's reader: inside the app, or built in the checkout for `npm run dev` (node scripts/mac-watch.mjs). */
const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'busy') : join(app.getAppPath(), 'build', 'mac', 'busy'))
const WINDOWS_SCRIPT = join(AGENT_DIR, 'busy-watch.ps1')

/** The reader for this system, or null when this build has none. It answers a line on its stdin, and is gone when that is closed. */
function start(every: number, sound = false): ChildProcess | null {
  if (process.platform === 'darwin') {
    const bin = macBin()
    if (!existsSync(bin)) return null
    return spawn(bin, ['--every', String(every), '--ask', ...(sound ? ['--sound'] : []), '--parent', String(process.pid)], { stdio: ['pipe', 'pipe', 'pipe'] })
  }
  if (process.platform !== 'win32') return null
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(WINDOWS_SCRIPT) || readFileSync(WINDOWS_SCRIPT, 'utf8') !== text) writeFileSync(WINDOWS_SCRIPT, text)
  // With an input that is no console PowerShell reads it itself, for $input, and would take every other question from
  // the script: -InputFormat None has it leave that alone.
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', WINDOWS_SCRIPT, '-Parent', String(process.pid), '-Every', String(every), '-Ask', ...(sound ? ['-Sound'] : [])], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
}

/** The one voice has: it looks at the sound alone, and tells what fills the room at each look. */
export const soundWatch = (seen: (plays: string[] | null) => void): BusyWatch => busyWatch((every) => start(every, true), 5 * EVERY_MS, undefined, (r) => seen(heardInRoom(r)), 'sound')

/** Which apps have a microphone, told every so many ms, or null where the system does not say whose; the AI tab counts Skydive's time by it (usage.ts). Not behind a locked screen: Skydive needs what is on it. Gives how to stop it. */
export function micWatch(every: number, seen: (mic: string[] | null) => void, pace: Pace = here, reader = (ms: number) => start(ms, true)): () => void {
  const w = busyWatch(reader, every, undefined, (r) => seen(r.mic), 'mic')
  let timer: ReturnType<typeof setInterval> | undefined
  return pace.whileHere(
    () => {
      w.want(true)
      // One that fell over is started again here, as the eye break does at each look of its own.
      timer = setInterval(() => w.want(true), 60_000)
    },
    () => {
      clearInterval(timer)
      w.want(false)
    },
  )
}

/** `id`: which of the readers there are it is (helpers.ts). `ours`: Mayorly's own voice has the microphone, so that a Mac which cannot say whose it is says nothing of a call. */
export function busyWatch(spawnReader: (every: number) => ChildProcess | null = start, every = EVERY_MS, ours: () => boolean = () => false, seen: (r: BusyReading) => void = () => {}, id: HelperId = 'calls'): BusyWatch {
  const tag = every === EVERY_MS ? '[eyes]' : '[voice]'
  const fresh = () => !!last && Date.now() - last.at < every + STALE_MS
  let child: ChildProcess | null = null
  /** How often it reads by itself, in ms; 0 when only asked. */
  let pace = every
  const waiting = new Set<() => void>()
  let wantedAt: number | null = null
  let last: { at: number; reading: BusyReading } | null = null
  let falls = 0
  let none = false
  let was: string | null | undefined
  const at = helpers.known(id, () => {
    falls = 0
    none = false
    if (wantedAt === null) at.rests()
    else if (!child) run()
  })

  const halt = () => {
    const c = child
    child = null
    c?.kill()
  }
  const run = () => {
    let c: ChildProcess | null
    try {
      c = spawnReader(pace)
    } catch (err) {
      // A file that is there but cannot be run will not run better a second later.
      const why = err instanceof Error ? err.message : String(err)
      log.warn(tag, `the reader cannot run: ${why}`)
      at.over(why)
      c = null
    }
    if (!c) {
      if (!none) log.warn(tag, `nothing here can say whether you are in a call${every === EVERY_MS ? ', so no break blacks out the screen' : ''}`)
      none = true
      return
    }
    child = c
    at.runs()
    const gone = (how: string) => {
      child = null
      at[++falls > RESTARTS ? 'over' : 'falls'](how)
    }
    let errors = ''
    createInterface({ input: c.stdout! }).on('line', (line) => {
      const reading = child === c ? busyLine(line) : null
      if (!reading) return
      last = { at: Date.now(), reading }
      falls = 0
      for (const done of [...waiting]) done()
      seen(reading)
      const why = busyWhy(reading, ours())
      if (why !== was && every === EVERY_MS) log.info(tag, why ? `a break waits: ${why}` : 'no call and nothing full screen')
      was = why
    })
    // Closed under a question, it says so on its way out.
    c.stdin?.on('error', () => {})
    c.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
    c.on('error', (err) => {
      log.warn(tag, `the reader did not start: ${err.message}`)
      if (child === c) gone(err.message)
    })
    c.on('exit', (code, signal) => {
      if (child !== c) return
      gone(`it stopped (${code ?? signal})`)
      log.warn(tag, `the reader stopped (${code ?? signal})${errors.trim() ? `: ${errors.trim().replace(/\s+/g, ' ')}` : ''}`)
    })
  }

  const now = (within = ASKED_MS, of: (r: BusyReading) => string[] | null) =>
    new Promise<string[] | null>((resolve) => {
      const end = (is: string[] | null) => {
        clearTimeout(late)
        waiting.delete(answered)
        resolve(is)
      }
      const answered = () => end(of(last!.reading))
      const late = setTimeout(() => end(null), within)
      waiting.add(answered)
      if (child?.stdin?.writable) child.stdin.write('\n')
      else end(null)
    })

  return {
    want(on) {
      const next = on === 'asked' ? 0 : on === 'closely' ? EVERY_MS : every
      if (on && next !== pace) {
        pace = next
        halt()
      }
      if (!on) {
        if (wantedAt === null) return
        wantedAt = null
        last = null
        was = undefined
        // One that was given up is not well for being needed no longer: it says so until it has run again.
        if (!none && falls <= RESTARTS) at.rests()
        falls = 0
        halt()
        return
      }
      wantedAt ??= Date.now()
      if (!child && !none && falls <= RESTARTS) run()
    },
    why: () => (fresh() ? busyWhy(last!.reading, ours()) : 'checking'),
    calls: () => (fresh() ? callers(last!.reading) : null),
    // Where the system does not say whose microphone is on, nobody can tell a call.
    ask: (within) => now(within, (r) => (r.mic === null ? null : callers(r))),
    hears: (within) => now(within, heardInRoom),
    blind: () => none || falls > RESTARTS || (last?.reading.mic === null && last.reading.on && ours()) || (pace > 0 && wantedAt !== null && Date.now() - Math.max(wantedAt, last?.at ?? 0) > BLIND_MS),
    stop() {
      wantedAt = null
      halt()
      at.rests()
    },
  }
}
