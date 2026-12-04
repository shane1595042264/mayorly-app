import { onDeskId, switchBack, switchSession, type Id, type MayorlyState } from '../core/index'
import type { PromptStep } from './aiswitch'
import { isWatched, STREAM, switchTarget, type WatchTask } from './streamdeath'

// A Baldur's Gate 3 loading screen is Alt+Q while the desk is on the task named Baldur's Gate 3.
// The game tells other programs nothing while it loads, so the shell (main/gamewatch.ts) looks:
// every BG3_POLL_MS while that task is on the desk and the game's window is open, a 480x270 copy of
// the screen the game is on, Mayorly's own windows left out of it, read here and dropped. A loading
// screen is a painting over a black bar along the foot of the screen, with the progress ("100%")
// and a turning sun at the bar's right end. Play always has the hotbar along the foot; a dialogue or
// a cutscene is black at the top as well, with nothing at the bar's right end; a fade is black
// everywhere. Pure: the shell hands it pixels and the state, and does what it returns.

/** How often the shell looks while the desk is on the game's task. */
export const BG3_POLL_MS = 2000
/** Looks in a row that make a loading screen, and looks without one that end it. */
export const LOAD_HITS = 2
export const LOAD_MISSES = 3
/** Looks further apart than this count afresh: the watch had stopped in between. */
export const LOAD_GAP_MS = 3 * BG3_POLL_MS

/** A name that says Baldur's Gate 3: Baldur's Gate, Baldurs Gate 3, BG3, 博德之门3. */
const BG3_NAME = /baldur'?s\s*gate|\bbg\s?3\b|博德之门|博德之門|발더스\s*게이트/i
/** The game's own window: "Baldur's Gate 3 (1920x1080) - (DX11) - ...", never a page about it. */
export const BG3_WINDOW = /^baldur'?s gate 3(\s*\(|$)/i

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

/** The game's size in pixels, from its window's title; null when the title does not say. */
export function windowSize(title: string): { width: number; height: number } | null {
  const m = /\((\d{3,5})\s*x\s*(\d{3,5})\)/i.exec(title)
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null
}

/**
 * Where each part is read, as shares of the screen's width and height, and how bright a pixel's
 * brightest channel must be to count (so BGRA and RGBA read the same). Measured on the founder's
 * own frames on 2026-12-04: the loading screen's painting ends at 0.935 of the height, its bar 0.0
 * bright with nothing lit, the progress and the sun 2.7% of the bar's right end, the top 90% lit;
 * twelve of his saves' pictures of play 29 or brighter along the foot, two thirds of it lit or more.
 */
export const LOOK = {
  band: { x0: 0.02, x1: 0.86, y0: 0.955, y1: 0.99 },
  corner: { x0: 0.86, x1: 0.99, y0: 0.94, y1: 0.995 },
  top: { x0: 0.1, x1: 0.9, y0: 0.01, y1: 0.06 },
  /** A pixel brighter than this is lit. */
  lit: 24,
  /** A pixel brighter than this is bright: the progress's letters and the sun. */
  bright: 100,
  /** The bar: darker than this on average, with less than this share of it lit. */
  bandMax: 4,
  bandLitMax: 0.005,
  /** The bar's right end: this share of it bright, at least and at most. */
  cornerMin: 0.003,
  cornerMax: 0.15,
  /** The top: this share of it lit at least, where a dialogue's black bar has none. */
  topMin: 0.05,
}

/** One look at the screen, in the few numbers the rule reads. */
export interface LoadLook {
  /** The bar along the foot: its mean brightness (0 to 255), and the share of it lit. */
  band: number
  bandLit: number
  /** The bar's right end: the share of it bright. */
  corner: number
  /** The top: the share of it lit. */
  top: number
}

type Box = { x0: number; x1: number; y0: number; y1: number }

/** Mean brightness, share lit and share bright of one box of a 4-byte-per-pixel bitmap. */
function boxOf(px: ArrayLike<number>, width: number, height: number, stride: number, b: Box) {
  const x0 = Math.max(0, Math.floor(b.x0 * width))
  const x1 = Math.min(width, Math.ceil(b.x1 * width))
  const y0 = Math.max(0, Math.floor(b.y0 * height))
  const y1 = Math.min(height, Math.ceil(b.y1 * height))
  let sum = 0
  let lit = 0
  let bright = 0
  let n = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * stride + x * 4
      const v = Math.max(px[i], px[i + 1], px[i + 2])
      sum += v
      if (v > LOOK.lit) lit++
      if (v > LOOK.bright) bright++
      n++
    }
  }
  return n ? { mean: sum / n, lit: lit / n, bright: bright / n } : { mean: 0, lit: 0, bright: 0 }
}

/** The look of one frame: `px` is 4 bytes a pixel (BGRA or RGBA), rows `px.length / height` bytes apart. */
export function lookOf(px: ArrayLike<number>, width: number, height: number): LoadLook {
  const stride = height > 0 ? Math.floor(px.length / height) : 0
  if (width <= 0 || height <= 0 || stride < width * 4) return { band: 0, bandLit: 0, corner: 0, top: 0 }
  const band = boxOf(px, width, height, stride, LOOK.band)
  const corner = boxOf(px, width, height, stride, LOOK.corner)
  const top = boxOf(px, width, height, stride, LOOK.top)
  return { band: band.mean, bandLit: band.lit, corner: corner.bright, top: top.lit }
}

/** A loading screen: the bar along the foot black, something small and bright at its right end, a painting above. */
export function isLoadingScreen(l: LoadLook): boolean {
  return l.band < LOOK.bandMax && l.bandLit < LOOK.bandLitMax && l.corner >= LOOK.cornerMin && l.corner <= LOOK.cornerMax && l.top >= LOOK.topMin
}

/** What the watch remembers between looks. */
export interface LoadMemory {
  /** Looks in a row that showed a loading screen, and in a row that did not. */
  hits: number
  misses: number
  /** A loading screen is on, since `since`. */
  on: boolean
  since: number | null
  /** When the last look was. */
  at: number | null
}

export const NO_LOAD: LoadMemory = { hits: 0, misses: 0, on: false, since: null, at: null }

/**
 * One look more: a loading screen starts on its LOAD_HITS-th look in a row, and is over after
 * LOAD_MISSES looks without one, so the switch's own flash over the screen, or a look that came
 * out wrong, neither ends it nor starts a second one. Looks further apart than LOAD_GAP_MS start
 * afresh (the watch had stopped: the desk was elsewhere).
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
 * A loading screen just started: Alt+Q, onto your recent task, while the desk is on the task named
 * Baldur's Gate 3. Never during a rest or from an idle desk, and only with somewhere to go.
 */
export function loadStep(s: MayorlyState): PromptStep & { from?: string } {
  if (!s.settings.autoSwitch.bg3Loading) return { act: null, why: 'the rule is off' }
  const from = onBg3(s)
  if (!from) return { act: null, why: "the desk is not on Baldur's Gate 3" }
  if (s.desk.status === 'idle' || !s.desk.block) return { act: null, why: 'the desk is idle' }
  if (s.desk.block.kind === 'rest') return { act: null, why: 'resting' }
  if (!switchBack(s) && !switchSession(s)) return { act: null, why: 'no recent task to switch to' }
  return { act: { type: 'desk/switch' }, why: 'switched', from }
}

/**
 * The loading screen that switched you away still shows, and the plain switch would take the desk
 * back onto the game's task: an AI prompt then leaves the desk where it is, as during an ad break.
 */
export function loadHolds(s: MayorlyState, switchedAway: boolean): boolean {
  return switchedAway && s.settings.autoSwitch.bg3Loading && !!bg3Title(s, switchTarget(s))
}
