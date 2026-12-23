import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { busyLine, busyWhy, type BusyReading } from '../shared/busy'
import { AGENT_DIR } from './agents'
import { log } from './log'
import SCRIPT from './busy-watch.ps1?raw'

// Whether you are in a call or behind something full screen, for the eye break (eyes.ts), which must
// never land on either. A small reader says so once a second, and only while a break is near: busy.swift
// on a Mac (built into the app's Resources by scripts/mac-watch.mjs), one hidden PowerShell on Windows
// (busy-watch.ps1, written beside the AI watcher in ~/.mayorly). shared/busy.ts makes a reason of it.

export interface BusyWatch {
  /** Read while this is on, and not otherwise. */
  want(on: boolean): void
  /** Why a break waits: a call, something full screen, or 'checking' until a fresh reading is in; null when nothing is in the way. */
  why(): string | null
  /** No reading can be had here, so nobody can say it is safe to black the screen out. */
  blind(): boolean
  stop(): void
}

const EVERY_MS = 1000
/** A reading older than this says nothing about now. */
const STALE_MS = 6000
/** Wanted this long without a reading, or since the last good one: there will be none. Windows takes a few seconds to start the reader. */
const BLIND_MS = 25_000
const RESTARTS = 3

/** The Mac's reader: inside the app, or built in the checkout for `npm run dev` (node scripts/mac-watch.mjs). */
const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'busy') : join(app.getAppPath(), 'build', 'mac', 'busy'))
const WINDOWS_SCRIPT = join(AGENT_DIR, 'busy-watch.ps1')

/** The reader for this system, or null when this build has none. */
function start(): ChildProcess | null {
  if (process.platform === 'darwin') {
    const bin = macBin()
    if (!existsSync(bin)) return null
    return spawn(bin, ['--every', String(EVERY_MS), '--parent', String(process.pid)], { stdio: ['ignore', 'pipe', 'pipe'] })
  }
  if (process.platform !== 'win32') return null
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(WINDOWS_SCRIPT) || readFileSync(WINDOWS_SCRIPT, 'utf8') !== text) writeFileSync(WINDOWS_SCRIPT, text)
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', WINDOWS_SCRIPT, '-Parent', String(process.pid), '-Every', String(EVERY_MS)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
}

export function busyWatch(spawnReader: () => ChildProcess | null = start): BusyWatch {
  let child: ChildProcess | null = null
  let wantedAt: number | null = null
  let last: { at: number; reading: BusyReading } | null = null
  let falls = 0
  let none = false
  let was: string | null | undefined

  const halt = () => {
    const c = child
    child = null
    c?.kill()
  }
  const run = () => {
    let c: ChildProcess | null
    try {
      c = spawnReader()
    } catch (err) {
      // A file that is there but cannot be run will not run better the next time.
      log.warn('[eyes]', `the reader cannot run: ${err instanceof Error ? err.message : String(err)}`)
      c = null
    }
    if (!c) {
      if (!none) log.warn('[eyes]', 'nothing here can say whether you are in a call, so no break blacks out the screen')
      none = true
      return
    }
    child = c
    let errors = ''
    createInterface({ input: c.stdout! }).on('line', (line) => {
      const reading = child === c ? busyLine(line) : null
      if (!reading) return
      last = { at: Date.now(), reading }
      falls = 0
      const why = busyWhy(reading)
      if (why !== was) log.info('[eyes]', why ? `a break waits: ${why}` : 'no call and nothing full screen')
      was = why
    })
    c.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
    c.on('error', (err) => {
      log.warn('[eyes]', `the reader did not start: ${err.message}`)
      if (child === c) child = null
      falls++
    })
    c.on('exit', (code, signal) => {
      if (child !== c) return
      child = null
      falls++
      log.warn('[eyes]', `the reader stopped (${code ?? signal})${errors.trim() ? `: ${errors.trim().replace(/\s+/g, ' ')}` : ''}`)
    })
  }

  return {
    want(on) {
      if (!on) {
        if (wantedAt === null) return
        wantedAt = null
        last = null
        was = undefined
        falls = 0
        halt()
        return
      }
      wantedAt ??= Date.now()
      if (!child && !none && falls <= RESTARTS) run()
    },
    why: () => (last && Date.now() - last.at < STALE_MS ? busyWhy(last.reading) : 'checking'),
    blind: () => none || falls > RESTARTS || (wantedAt !== null && Date.now() - Math.max(wantedAt, last?.at ?? 0) > BLIND_MS),
    stop() {
      wantedAt = null
      halt()
    },
  }
}
