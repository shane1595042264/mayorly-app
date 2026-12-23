import { awaySince, onDeskId, switchBack, switchSession, type Id, type MayorlyState } from '../core/index'
import type { PromptStep } from './aiswitch'
import { isWatched, STREAM, switchTarget, type WatchTask } from './streamdeath'

// A Baldur's Gate 3 loading screen is Alt+Q while the desk is on the task named Baldur's Gate 3.
// The game tells other programs nothing while it loads, and looking at the screen for it made the
// game stutter (0.1.121 copied the screen every 2 s, and each copy takes a game off its fast way to
// the display for a moment). What Windows does tell any program, as it does Task Manager, is how
// hard the game works the graphics card, and on a loading screen it all but stops: measured on the
// founder's computer on 2026-12-04 (gameload.fixture.ts), a quickload's loading screen read about 1%
// of the 3D engine a second, a moment at most 8%, while play read about 30% and never under 15% in
// twelve minutes of it, a camp trip, two quicksaves and the game idle behind other windows.
// main/game-watch.ps1 reads that once a second while the desk is on the game's task, and nothing on
// the screen; this reads its lines and decides. Pure.

/** How often the reader reports. */
export const BG3_POLL_MS = 1000
/** Readings in a row that make a loading screen, and readings without one that end it. */
export const LOAD_HITS = 2
export const LOAD_MISSES = 3
/** Readings further apart than this count afresh: the reader had stopped in between. */
export const LOAD_GAP_MS = 4 * BG3_POLL_MS
/** The game's use of the GPU's 3D engine, in percent, on a loading screen: under this. */
export const LOAD_GPU = 6

/** A name that says Baldur's Gate 3: Baldur's Gate, Baldurs Gate 3, BG3, 博德之门3. */
const BG3_NAME = /baldur'?s\s*gate|\bbg\s?3\b|博德之门|博德之門|발더스\s*게이트/i

/** A task you play Baldur's Gate 3 on: its name says so, and it watches no stream. */
export function isBg3Task(t: WatchTask): boolean {
  return BG3_NAME.test(t.title) && !STREAM.test(t.title) && !isWatched(t)
}

function bg3Title(s: MayorlyState, id: Id | null): string | null {
  if (!id) return null
  const t = s.leisure.find((l) => l.id === id) ?? s.entries.find((e) => e.id === id)
  return t && isBg3Task(t) ? t.title : null
}

/** The name of the task on the desk (the one behind a rest included), if it is one named Baldur's Gate 3. */
export function onBg3(s: MayorlyState): string | null {
  return bg3Title(s, onDeskId(s))
}

/** One line of the reader: the game's process (0 while it is not running), its GPU use since the line before, its window minimized. */
export interface GameReading {
  pid: number
  /** Percent of the GPU's 3D engines, summed; null when Windows did not say. */
  gpu: number | null
  min: boolean
  err?: string
}

/** A line of game-watch.ps1, checked; null when it is not one. */
export function readingOf(line: string): GameReading | null {
  let j: unknown
  try {
    j = JSON.parse(line)
  } catch {
    return null
  }
  if (!j || typeof j !== 'object') return null
  const o = j as Record<string, unknown>
  if (typeof o.pid !== 'number' || !Number.isInteger(o.pid) || o.pid < 0) return null
  const gpu = typeof o.gpu === 'number' && Number.isFinite(o.gpu) && o.gpu >= 0 ? o.gpu : null
  return { pid: o.pid, gpu, min: o.min === true, ...(typeof o.err === 'string' ? { err: o.err } : {}) }
}

/**
 * A loading screen: the game running and all but idle on the graphics card. A minimized game stops
 * drawing too, so it is never one.
 */
export function isLoading(r: GameReading): boolean {
  return r.pid > 0 && r.gpu !== null && r.gpu < LOAD_GPU && !r.min
}

/** What the watch remembers between readings. */
export interface LoadMemory {
  /** Readings in a row that showed a loading screen, and in a row that did not. */
  hits: number
  misses: number
  /** A loading screen is on, since `since`. */
  on: boolean
  since: number | null
  /** When the last reading was. */
  at: number | null
}

export const NO_LOAD: LoadMemory = { hits: 0, misses: 0, on: false, since: null, at: null }

/**
 * One reading more: a loading screen starts on its LOAD_HITS-th reading in a row, and is over after
 * LOAD_MISSES readings without one, so a reading that came out high for a moment neither ends it
 * nor starts a second one. Readings further apart than LOAD_GAP_MS start afresh.
 */
export function loadWatch(m: LoadMemory, loading: boolean, now: number): { memory: LoadMemory; started: boolean; ended: boolean } {
  let mem = m
  let ended = false
  if (mem.at !== null && now - mem.at > LOAD_GAP_MS) {
    ended = mem.on
    mem = NO_LOAD
  }
  if (loading) {
    const hits = mem.hits + 1
    const started = !mem.on && hits >= LOAD_HITS
    return { memory: { hits, misses: 0, on: mem.on || started, since: started ? now : mem.since, at: now }, started, ended }
  }
  const misses = mem.misses + 1
  const over = mem.on && misses >= LOAD_MISSES
  return { memory: { hits: 0, misses, on: mem.on && !over, since: mem.on && !over ? mem.since : null, at: now }, started: false, ended: ended || over }
}

/**
 * A loading screen just started: Alt+Q, onto your recent task, while the desk runs on the task named
 * Baldur's Gate 3. Never during a rest, from an idle or paused desk (Alt+Q would start its clock),
 * and only with somewhere to go.
 */
export function loadStep(s: MayorlyState): PromptStep & { from?: string } {
  if (!s.settings.autoSwitch.bg3Loading) return { act: null, why: 'the rule is off' }
  const from = onBg3(s)
  if (!from) return { act: null, why: "the desk is not on Baldur's Gate 3" }
  if (s.desk.status === 'idle' || !s.desk.block) return { act: null, why: 'the desk is idle' }
  if (s.desk.block.kind === 'rest') return { act: null, why: 'resting' }
  if (s.desk.status !== 'running') return { act: null, why: 'the desk is paused' }
  if (awaySince(s.desk) !== null) return { act: null, why: 'nobody is at this computer' }
  if (!switchBack(s) && !switchSession(s)) return { act: null, why: 'no recent task to switch to' }
  return { act: { type: 'desk/switch' }, why: 'switched', from }
}

/**
 * The loading screen that switched you away is still on, and the plain switch would take the desk
 * back onto the game's task: an AI prompt then leaves the desk where it is, as during an ad break.
 */
export function loadHolds(s: MayorlyState, switchedAway: boolean): boolean {
  return switchedAway && s.settings.autoSwitch.bg3Loading && !!bg3Title(s, switchTarget(s))
}
