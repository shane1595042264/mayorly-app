import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { onDeskId, type Id } from '@core/index'
import type { ClerkNotice } from '../shared/bridge'
import { BG3_POLL_MS, isLoading, LOAD_GPU, loadStep, loadWatch, NO_LOAD, onBg3, readingOf, type GameReading, type LoadMemory } from '../shared/gameload'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import { pace } from './pace'
import type { Engine } from './engine'
import SCRIPT from './game-watch.ps1?raw'

// A Baldur's Gate 3 loading screen, known by the game all but stopping its use of the graphics card
// (Windows only). While the rule is on and the desk is on the task named Baldur's Gate 3 (or a
// loading screen it saw is still on), one hidden PowerShell (game-watch.ps1, written beside the AI
// watcher in ~/.mayorly) reports the game's GPU use once a second, as Windows keeps it for Task
// Manager; shared/gameload.ts reads the lines. Nothing on the screen is read. Starting the reader
// costs a few seconds of CPU once, so it stays LINGER_MS after the desk leaves the game, and an
// AI prompt's switch and back does not start it again.

export interface Bg3Rule {
  start(): void
  stop(): void
  /** The loading screen that switched you away is still on. */
  holding(): boolean
}

const GAME_WATCH = join(AGENT_DIR, 'game-watch.ps1')
/** How long the reader stays after the desk left the game's task. */
const LINGER_MS = 10 * 60_000
/** How often the shell checks whether the reader is wanted. */
const CHECK_MS = 2000
/** Restarts of a reader that fell over, before it is left alone for a while (helpers.ts). */
const RESTARTS = 5

const pct = (r: GameReading) => (r.gpu === null ? 'unknown' : `${r.gpu}%`)

export function bg3Rule(o: {
  engine: Engine
  say: (n: ClerkNotice) => void
  /** The name of a task, short, for a notice. */
  title: (id: Id | null) => string
  /** When an automatic rule last switched the desk. */
  auto: { at: number }
}): Bg3Rule {
  const { engine } = o
  let memory: LoadMemory = NO_LOAD
  let switched = false
  let end: (() => void) | null = null
  let stopped = false
  let child: ChildProcess | null = null
  let wantedAt = 0
  let restarts = 0
  let restartAt = 0
  let watching = 0
  let sampleAt = 0
  let nearAt = 0
  let errAt = 0
  const at = helpers.known('game', () => {
    restarts = restartAt = 0
    // Started at the next look, if it is wanted then.
    at.rests()
  })

  const ruleOn = () => engine.state.settings.autoSwitch.bg3Loading
  /** The desk is on the game's task, or a loading screen that switched it away is still on. */
  const wanted = () => ruleOn() && (memory.on || !!onBg3(engine.state))

  const started = (now: number, r: GameReading) => {
    const step = loadStep(engine.state)
    log.info('[bg3]', `loading screen: ${step.why}${step.from ? ` (${step.from})` : ''}; GPU ${pct(r)}`)
    if (!step.act) return
    o.auto.at = now
    switched = true
    engine.act(step.act, { cause: 'game', via: "Baldur's Gate 3 is loading", detail: `GPU ${pct(r)}` })
    o.say({ phase: 'done', text: `Baldur's Gate 3 loading: on ${o.title(onDeskId(engine.state))}` })
  }

  const onLine = (line: string) => {
    const r = readingOf(line)
    if (!r || stopped) return
    const now = Date.now()
    if (r.err) {
      if (now - errAt > 60_000) log.warn('[bg3]', `Windows did not give the game's GPU use: ${r.err}`)
      errAt = now
    }
    if (r.gpu !== null) restarts = 0
    if (!r.pid) {
      if (watching) log.info('[bg3]', "Baldur's Gate 3 closed")
      watching = 0
    } else if (watching !== r.pid) {
      watching = r.pid
      sampleAt = now
      log.info('[bg3]', `watching Baldur's Gate 3 (process ${r.pid}): GPU ${pct(r)}`)
    }
    if (!wanted()) {
      // The desk is elsewhere and the reader is only lingering: nothing to count.
      memory = NO_LOAD
      switched = false
      return
    }
    const loading = isLoading(r)
    const since = memory.since
    const step = loadWatch(memory, loading, now)
    memory = step.memory
    if (step.ended) {
      log.info('[bg3]', `loading screen over${since ? ` after ${Math.round((now - since) / 1000)} s` : ''}; GPU ${pct(r)}`)
      switched = false
    }
    if (step.started) started(now, r)
    // For tuning: a reading a minute, and readings that came close (under twice the line) at most every 10 s.
    if (!r.pid || r.gpu === null) return
    if (!loading && !memory.on && r.gpu < LOAD_GPU * 2 && now - nearAt > 10_000) {
      nearAt = now
      log.info('[bg3]', `close, not a loading screen: GPU ${pct(r)}${r.min ? ', minimized' : ''}`)
    } else if (now - sampleAt > 60_000) {
      sampleAt = now
      log.info('[bg3]', `${memory.on ? 'loading' : 'playing'}: GPU ${pct(r)}${r.min ? ', minimized' : ''}`)
    }
  }

  const writeScript = () => {
    const text = SCRIPT.replace(/\r?\n/g, '\r\n')
    if (!existsSync(GAME_WATCH) || readFileSync(GAME_WATCH, 'utf8') !== text) writeFileSync(GAME_WATCH, text)
  }

  const startReader = () => {
    try {
      writeScript()
    } catch (err) {
      log.warn('[bg3]', `could not write the GPU reader: ${err instanceof Error ? err.message : String(err)}`)
      restartAt = Date.now() + LINGER_MS
      return
    }
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', GAME_WATCH, '-Parent', String(process.pid), '-Every', String(BG3_POLL_MS)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    child = c
    at.runs()
    let errors = ''
    createInterface({ input: c.stdout! }).on('line', onLine)
    c.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-600)))
    const gone = (how: string) => {
      if (child !== c) return
      child = null
      watching = 0
      if (stopped) return
      restarts++
      restartAt = restarts > RESTARTS ? Infinity : Date.now() + 30_000
      log.warn('[bg3]', `the GPU reader stopped (${how})${errors.trim() ? `: ${errors.trim().replace(/\s+/g, ' ')}` : ''}${restarts > RESTARTS ? '; it is left alone for a while' : ''}`)
      at[restarts > RESTARTS ? 'over' : 'falls'](how)
    }
    // One that never started says so here, and has no exit.
    c.on('error', (err) => gone(err.message))
    c.on('exit', (code) => gone(String(code)))
    log.info('[bg3]', "reading the game's GPU use")
  }

  const stopReader = (why: string) => {
    const c = child
    if (!c) return
    child = null
    watching = 0
    at.rests()
    c.kill()
    log.info('[bg3]', `stopped reading: ${why}`)
  }

  const check = () => {
    if (stopped) return
    if (!ruleOn()) {
      stopReader('the rule is off')
      memory = NO_LOAD
      switched = false
      return
    }
    const now = Date.now()
    // Behind a locked screen it lingers as it does on another task: a start costs more than a while of reading.
    if (wanted() && !pace.away()) {
      wantedAt = now
      if (!child && now >= restartAt) startReader()
    } else if (child && now - wantedAt > LINGER_MS) stopReader("the desk left Baldur's Gate 3")
  }

  return {
    start() {
      if (end || stopped || process.platform !== 'win32') return
      end = pace.poll(check, () => (!pace.away() ? CHECK_MS : child ? 60_000 : null))
    },
    stop() {
      stopped = true
      end?.()
      end = null
      stopReader('Mayorly is quitting')
    },
    holding: () => switched && memory.on,
  }
}
