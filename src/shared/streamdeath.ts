import { awaySince, balance, COUCH_COINS_PER_TOMATO, onDeskId, quickSwitch, recentTasks, switchBack, switchSession, switchToAction, type Action, type FoundTask, type Id, type MayorlyState } from '../core/index'
import { PROMPT_ECHO_MS, type PromptStep } from './aiswitch'
import { isWasted, readWord, WORD_BYTES, type WordRead } from './streamword'
import { webOn } from './weboff'

// A League streamer's death is Alt+Q. A couch item (or a task) whose context switch rule says the
// streamer dies is watched while it runs: the Mayorly extension reads the stream's own <video> in
// Chrome (never the screen, so a game you play yourself is never seen), hands main a 32x18 grid of
// colour and light twice a second, and the moment the game world turns grey while the minimap
// keeps its colour, the desk does what a tap of Alt+Q does. Once per death: the step from colour
// into grey is what counts, so coming back while the streamer is still down does nothing until
// they are back up and fall again. Pure: the shell (main/streamwatch.ts) feeds it posts and does
// what it returns.

/** The eye's version, in every post; a post from another version is not read. */
export const STREAM_V = 1
/** What the eye can do: 2 reads GTA's word when asked (an eye without `eye` in its posts is 1, and cannot). */
export const STREAM_EYE = 2
/** From this one on an eye is rung for as the desk moves (the bell), so it need not be asked often. */
export const BELL_EYE = 3
export const FRAME_W = 320
export const FRAME_H = 180
export const GRID_W = 32
export const GRID_H = 18
export const CELLS = GRID_W * GRID_H

/** `youtubetv`: television, which is muted and nothing else: no death, no ad break, no switch as it comes to the front. */
export type StreamSite = 'twitch' | 'youtube' | 'youtubetv' | 'kick' | 'bilibili' | 'huya' | 'douyu'
const SITES: readonly StreamSite[] = ['twitch', 'youtube', 'youtubetv', 'kick', 'bilibili', 'huya', 'douyu']

/** One frame of the stream, cut into GRID_W x GRID_H cells, row by row. */
export interface StreamGrid {
  /** Mean colourfulness, max(r,g,b) - min(r,g,b), over the cell's lit pixels; 0 when under a fifth of it is lit. */
  chroma: Uint8Array
  /** Mean brightness. */
  luma: Uint8Array
  /** 255 times the share of the cell's pixels with max(r,g,b) of 40 or more. */
  lit: Uint8Array
}

/** The middle of a frame as two one-bit masks (streamword.ts), WORD_BYTES each; null where it had too little ink to send. */
export interface WordMasks {
  white: Uint8Array | null
  red: Uint8Array | null
}

/** What a stream tab tells Mayorly: who it is, and, while armed, a frame. */
export interface StreamPost {
  v: number
  /** What the eye can do (STREAM_EYE); 1 for an eye older than words. */
  eye: number
  /** Which load of the page the eye is, so a reload is told from more of the same page. */
  eyeId: string | null
  kind: 'hello' | 'frame' | 'tainted'
  /** The tab and frame, as the extension names them. */
  tab: string
  site: StreamSite
  title: string
  /** The page's game, where the site says it (Twitch, Kick); null where it does not. */
  category: string | null
  visible: boolean
  /** The tab is the one showing in its window. */
  active: boolean
  /** The video's size on the page, in CSS pixels squared. */
  area: number
  /** An ad is playing. */
  ad: boolean
  /** What showed it: 'label' (Twitch's banner), 'countdown', 'player' (YouTube's), 'words' (the banner's words in the player); null with no ad. */
  adBy: string | null
  /** What reading a frame costs the page, in ms; null until measured. */
  cost: number | null
  /** The eye holds a mute of Mayorly's on this tab. */
  held: boolean
  /** Its video makes no sound, whoever turned it off; null where nobody could tell, as from an eye older than the bell. */
  silent: boolean | null
  /** When its sound last went off or on, by this computer's clock; null where that is not known. */
  soundAt: number | null
  /** When the person's own hand made that change, as far as the page can tell; null where it was not theirs. */
  byHand: number | null
  /** Chrome lets it make no sound before somebody has touched the page: its video goes on, silent, and is heard at the first click. */
  blocked: boolean
  /** Since when this page has been there, by this computer's clock; null from an eye older than the bell. */
  since: number | null
  /** Since when something plays on it; null where nothing does, and missing from an eye that does not say (up to 1.18.0). */
  plays?: number | null
  /** A live stream page: Twitch, Kick, Huya, Douyu, a Bilibili live room, a YouTube video that is live. */
  live: boolean
  /** When the page last came to the front (its window gained focus with it showing); null if never. */
  focusAt: number | null
  grid: StreamGrid | null
  /** With a frame, when Mayorly asked for words (a GTA stream): the middle of it as masks. */
  word: WordMasks | null
}

/**
 * Mayorly's answer: send frames every `every` ms, or only a hello now and then. `mute`: a death
 * switched you away, so mute the video; the eye unmutes what it muted when it is armed again.
 */
export interface StreamReply {
  /** The browser's triggers are off for now: the extension's button says so. */
  off?: boolean
  armed: boolean
  every: number
  mute?: boolean
  /** With a mute: how long ago the desk left, in ms, so that a page which hears of it late knows what its person did since. */
  left?: number
  /** Send the middle of each frame as word masks too: the stream is GTA. */
  word?: boolean
}

/** How often a tab says hello while not armed. */
export const HELLO_MS = 5000

const decode = (b64: unknown, n = CELLS): Uint8Array | null => {
  if (typeof b64 !== 'string' || b64.length > 4 * Math.ceil(n / 3)) return null
  try {
    const bin = atob(b64)
    if (bin.length !== n) return null
    const out = new Uint8Array(n)
    for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** A post from the extension, checked; null when it is not one this version reads. */
export function streamPostOf(j: unknown): StreamPost | null {
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : null
  if (!o || o.v !== STREAM_V || !SITES.includes(o.site as StreamSite)) return null
  if (o.kind !== 'hello' && o.kind !== 'frame' && o.kind !== 'tainted') return null
  const tab = text(o.tab, 40)
  if (!tab) return null
  let grid: StreamGrid | null = null
  if (o.kind === 'frame') {
    const g = o.grid && typeof o.grid === 'object' ? (o.grid as Record<string, unknown>) : null
    const chroma = decode(g?.c)
    const luma = decode(g?.l)
    const lit = decode(g?.t)
    if (!chroma || !luma || !lit) return null
    grid = { chroma, luma, lit }
  }
  // Word masks ride on a frame; a mask that does not decode to its size is dropped, the frame kept.
  let word: WordMasks | null = null
  const wm = o.kind === 'frame' && o.word && typeof o.word === 'object' ? (o.word as Record<string, unknown>) : null
  if (wm) {
    const white = decode(wm.w, WORD_BYTES)
    const red = decode(wm.r, WORD_BYTES)
    if (white || red) word = { white, red }
  }
  const eye = typeof o.eye === 'number' && Number.isInteger(o.eye) && o.eye >= 1 && o.eye <= 1000 ? o.eye : 1
  const cost = typeof o.cost === 'number' && Number.isFinite(o.cost) && o.cost >= 0 ? Math.min(o.cost, 1000) : null
  const area = typeof o.area === 'number' && Number.isFinite(o.area) && o.area > 0 ? o.area : 0
  return {
    v: STREAM_V,
    eye,
    eyeId: text(o.eyeId, 40) || null,
    kind: o.kind,
    tab,
    site: o.site as StreamSite,
    title: text(o.title, 200),
    category: text(o.category, 80) || null,
    visible: o.visible !== false,
    active: o.active === true,
    area,
    ad: o.ad === true,
    adBy: o.ad === true && typeof o.adBy === 'string' ? text(o.adBy, 20) || null : null,
    held: o.held === true,
    silent: typeof o.silent === 'boolean' ? o.silent : null,
    soundAt: typeof o.soundAt === 'number' && Number.isFinite(o.soundAt) ? o.soundAt : null,
    byHand: typeof o.byHand === 'number' && Number.isFinite(o.byHand) ? o.byHand : null,
    blocked: o.blocked === true,
    since: typeof o.since === 'number' && Number.isFinite(o.since) ? o.since : null,
    ...(o.plays === null ? { plays: null } : typeof o.plays === 'number' && Number.isFinite(o.plays) ? { plays: o.plays } : {}),
    live: o.live === true,
    focusAt: typeof o.focusAt === 'number' && Number.isFinite(o.focusAt) ? o.focusAt : null,
    cost,
    grid,
    word,
  }
}

// ---------------------------------------------------------------------------------------------
// Which rules are watched

const DEATH = /\b(die|dies|died|dying|dead|death|killed|wasted)\b|死|阵亡|陣亡|挂了|寄了/i
/** A name or rule about a stream or about watching. */
export const STREAM = /\bstream(s|er|ers|ing)?\b|\bwatch(es|ing)?\b|\btwitch\b|主播|直播|bilibili|b站|虎牙|斗鱼|鬥魚|huya|douyu/i

/** A task as far as the stream rule cares: its name, its context switch rules, and the eye's switch. */
export interface WatchTask {
  title: string
  cues?: string[]
  watch?: boolean
}

/**
 * The context switch rules Mayorly watches on a task. By their words: the ones that say someone
 * dies, on a task about a stream or about watching (its name or the rule says stream, streamer,
 * watch, Twitch, 主播 or 直播). "Kai'sa dies" on "Stream watch" or "watch theBause" is one; "one main
 * friendly character dies" on a game you play is not. The eye on a task's rules overrides the
 * words: on, every rule that someone dies; off, none.
 */
export function watchedCues(task: WatchTask): string[] {
  const cues = task.cues ?? []
  if (task.watch === false) return []
  if (task.watch === true) return cues.filter((c) => DEATH.test(c))
  const stream = STREAM.test(task.title)
  return cues.filter((c) => DEATH.test(c) && (stream || STREAM.test(c)))
}

/** Whether Mayorly watches a stream for this task: the eye's switch, else whether any rule is watched by its words. */
export function isWatched(task: WatchTask): boolean {
  return task.watch ?? watchedCues(task).length > 0
}

const LEAGUE_NAME = /league of legends|英雄联盟|英雄聯盟|리그 오브 레전드/i

/** Is the page League: true or false when its game or title says, null when neither does. */
/** The games a death is read for: League by its HUD (leagueStep), GTA 6 by the word WASTED (wordStep). */
export type StreamGame = 'league' | 'gta'
/** GTA 6 only: the word's shapes are GTA 6's, so GTA V (and its role-play servers) is a game it does not know. */
const GTA_NAME = /grand theft auto (vi|6)\b|\bgta ?(vi|6)\b/i

/**
 * The game a page shows, by the game it names (Twitch, Kick) or its title; 'other' when it names
 * a game, or Just Chatting, that no detector here knows, so it is never read. A page that names no
 * game (YouTube, Bilibili) is League unless its title says GTA: League's detector asks for its own HUD.
 */
export function gameOf(category: string | null, title: string): StreamGame | 'other' {
  if (category) return leagueOf(category, title) ? 'league' : GTA_NAME.test(category) ? 'gta' : 'other'
  return GTA_NAME.test(title) ? 'gta' : 'league'
}

export function leagueOf(category: string | null, title: string): boolean | null {
  if (category) return LEAGUE_NAME.test(category) || /^lol$/i.test(category.trim())
  return LEAGUE_NAME.test(title) || /\blol\b/i.test(title) ? true : null
}

// ---------------------------------------------------------------------------------------------
// When the rule runs

export interface StreamArm {
  on: boolean
  why: string
  taskId?: Id
  title?: string
  cue?: string
}

/** The task on the desk, if it is one whose rule is watched and the rule may run here and now. */
export function streamArm(s: MayorlyState, deviceId: string): StreamArm {
  return watchArm(s, deviceId, webOn(s.settings, 'streamDeath'))
}

/** The ad rule's arm: the same task on the desk, running here, with streamAd on instead. */
export function adArm(s: MayorlyState, deviceId: string): StreamArm {
  return watchArm(s, deviceId, webOn(s.settings, 'streamAd'))
}

function watchArm(s: MayorlyState, deviceId: string, ruleOn: boolean): StreamArm {
  if (!ruleOn) {
    const rule = ruleOf(s)
    return { on: false, why: 'the rule is off', ...(rule.cue ? rule : {}) }
  }
  const d = s.desk
  if (d.status !== 'running' || !d.block || d.heldAt != null) return { on: false, why: 'the desk is not running' }
  // Its screen is locked with the timer left going: a stream playing on to nobody moves nothing.
  if (awaySince(d) !== null) return { on: false, why: 'nobody is at this computer' }
  if (d.block.kind === 'rest') return { on: false, why: 'resting' }
  if (d.device && d.device.id !== deviceId) return { on: false, why: 'running on another computer' }
  const rule = ruleOf(s)
  if (!rule.taskId) return { on: false, why: 'no task on the desk' }
  if (!rule.cue) return { on: false, why: 'no stream rule on this task', taskId: rule.taskId }
  return { on: true, why: 'watching', ...rule }
}

function ruleOf(s: MayorlyState): { taskId?: Id; title?: string; cue?: string } {
  const id = onDeskId(s)
  const task = id ? (s.entries.find((e) => e.id === id) ?? s.leisure.find((l) => l.id === id)) : undefined
  if (!id || !task) return {}
  if (!isWatched(task)) return { taskId: id }
  return { taskId: id, title: task.title, cue: watchedCues(task)[0] ?? 'the streamer dies' }
}

/** A stream tab as last heard from. */
export interface TabSeen {
  tab: string
  site: StreamSite
  title: string
  category: string | null
  game: StreamGame | 'other'
  visible: boolean
  active: boolean
  area: number
  /** Its video will not be read (from another origin): not a tab to pick. */
  tainted: boolean
  /** What its eye can do (STREAM_EYE); an older eye cannot read GTA's word. */
  eye?: number
  /** Which load of the page its eye is: a new one is a new page, as for a reload. */
  eyeId?: string | null
  /** When it was last heard from. */
  at: number
}

/** A tab not heard from in this long is gone. */
export const TAB_STALE_MS = 12_000
const STOP = new Set(['stream', 'streams', 'streamer', 'streamers', 'streaming', 'live', 'twitch', 'youtube', 'kick', 'bilibili', 'watch', 'watching', 'the', 'and', 'with'])
const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w.length >= 3 && !STOP.has(w)))
/** Two names share a word: the same word, or one long start (theBause and Thebausffs share "thebaus"). */
const sameWord = (a: string, b: string) => {
  if (a === b) return true
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n >= 6
}
const shareWord = (a: Set<string>, b: Set<string>) => [...a].some((x) => [...b].some((y) => sameWord(x, y)))

/**
 * The one tab to read: heard from lately, showing, not another game. One whose title shares a
 * word with the task's name first ("Caedrel" for a task called "Caedrel stream"), then the tab in
 * front, then the bigger video. For the ad rule (`ads`), any game and an unreadable video count (an
 * ad needs no detector), and a tab behind others too, since its ad is heard: a showing tab first.
 */
export function pickTab(tabs: TabSeen[], taskTitle: string, now: number, o: { ads?: boolean } = {}): TabSeen | null {
  const want = words(taskTitle)
  const score = (t: TabSeen) => (shareWord(words(t.title), want) ? 4 : 0) + (t.visible ? 8 : 0) + (t.active ? 2 : 0)
  const fit = tabs.filter((t) => now - t.at <= TAB_STALE_MS && (o.ads || (t.visible && !t.tainted && t.game !== 'other')))
  fit.sort((a, b) => score(b) - score(a) || b.area - a.area || b.at - a.at)
  return fit[0] ?? null
}

// ---------------------------------------------------------------------------------------------
// Seeing a death

interface Box {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** Parts of the frame, as fractions of it; a cell belongs when its centre is inside. */
export const REGION = {
  /** The game world, clear of the HUD at the bottom and most corner overlays. */
  world: { x0: 0.1, x1: 0.9, y0: 0.08, y1: 0.72 },
  /** The ability bar, bottom centre. It dims while the champion is dead. */
  bar: { x0: 0.36, x1: 0.64, y0: 0.88, y1: 1 },
  /** The minimap, bottom right by default, bottom left with "Show minimap on left". It keeps its colour. */
  mapRight: { x0: 0.86, x1: 1, y0: 0.74, y1: 1 },
  mapLeft: { x0: 0, x1: 0.14, y0: 0.74, y1: 1 },
} satisfies Record<string, Box>

export function cellsIn(b: Box): number[] {
  const out: number[] = []
  for (let r = 0; r < GRID_H; r++) {
    for (let c = 0; c < GRID_W; c++) {
      const x = (c + 0.5) / GRID_W
      const y = (r + 0.5) / GRID_H
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) out.push(r * GRID_W + c)
    }
  }
  return out
}

const WORLD = cellsIn(REGION.world)
const BAR = cellsIn(REGION.bar)
const MAP = { right: cellsIn(REGION.mapRight), left: cellsIn(REGION.mapLeft) }
type SideName = keyof typeof MAP

/**
 * Starting values from two deaths of one streamer, measured on Twitch at 320x180 (a world colour of
 * 37 to 39 alive and 10 to 23 dead, onsets 36.6 > 15.2 > 9.6 and 31.9 > 10.5, the bar 35 > 21, the
 * minimap 25 to 27 throughout). Every death, near miss and switch by hand is logged with these
 * numbers, so they are tuned from the log and ship with an update; the extension never changes.
 */
export const LEAGUE = {
  /** A world cell counts when 30% of it is lit; a frame with under 25% of its world counted is dark (a fade to black), not a dim death screen. */
  cellLitMin: 77,
  validMin: 0.25,
  /**
   * The baseline: up to 40 samples of the streamer alive, learned from 6 s of unbroken colour of
   * 28 or more (any sample under it starts the learning over), above anything a death shows: fights
   * seen while dead measure 25 to 29. Then only samples taken while the streamer is seen up join it.
   */
  baseMax: 40,
  baseMin: 6,
  baseMinMs: 6000,
  baseFloor: 28,
  /** The game moves: the median change of the world's brightness between samples, so a webcam alone does not count. A still card is not a game. */
  worldMoveMin: 1,
  /**
   * The minimap corner: five or more of its cells hold still while the world moves (a cell's
   * brightness strays under 6 from its usual), with some colour, and something moves somewhere in
   * the corner; a still logo is not a minimap. A small minimap with world around it is its still cells.
   */
  mapMax: 70,
  mapStillCell: 6,
  mapCellsMin: 5,
  mapLife: 2.5,
  /**
   * A grey sample, one of two ways. Drained: the world's colour under 72% of usual (and under 30),
   * its colour for its brightness under 70% (a darker scene, fog or a night effect keeps that; a
   * death loses it, velja's to a quarter even over a dark jungle), and the bar dimmed under 85%.
   * Or the bar gone dark: under half its colour and still the bar, with the world's colour under
   * 85% or drained (Thebausffs' death screen, dark as well as grey, the shop open over it: the
   * world 68% of usual, the bar 31%)...
   */
  greyRatio: 0.72,
  greyCap: 30,
  satRatio: 0.7,
  greyLoose: 0.85,
  barStrong: 0.5,
  /**
   * ...the world keeping its texture (a flat window or card over it is not a death)... the bar
   * dimmed under 85% and still the bar (its pattern of brightness correlates with its usual one,
   * so a card or clip over it is not a dimmed bar); with no bar to read, the world under 45%...
   */
  texRatio: 0.4,
  barRatio: 0.85,
  barMin: 8,
  /**
   * A dead bar keeps some colour (items, health: 31% to 64% of usual in every real death so far);
   * a black and white clip or a card over it keeps next to none. Its pattern is no guide: on
   * Thebausffs' HUD the items sit in the bar's box and keep their colour while the abilities go dark.
   */
  barFloor: 0.15,
  // 0.3: a dead bar's greyed icons shift its pattern (0.46 to 0.48 on a real death at 18:01), a card or clip over it breaks it.
  barCorr: 0.3,
  deepRatio: 0.45,
  /** ...the minimap still there: 60% of its cells keep 60% of their colour, and most of it in place... */
  mapCell: 8,
  mapKeep: 0.6,
  mapHeld: 0.6,
  mapShift: 20,
  /** ...and the picture lit, if darker: a fade to black (a dark frame) or a white page is not a death. */
  lightRatio: 0.3,
  lightMin: 15,
  lightMax: 1.5,
  /**
   * The step: colour of 75% of usual in the 2.5 s before the grey began, with the streamer seen up.
   * A slow fade has none. The fall is remembered for 10 s, until the streamer looks up again, so a
   * fight still on screen a moment after the death does not lose it.
   */
  edgeRatio: 0.75,
  edgeMs: 2500,
  /** ...and a fall of a fifth of the usual colour or more from there: a fade is slower than that. */
  stepDrop: 0.2,
  fallMs: 10_000,
  /** Grey for a second, two samples at least; one stray sample inside it is forgiven. */
  deathMs: 1000,
  deathSamples: 2,
  /** Up: the world at 75% and the bar at 90% of usual, twice; with no bar to read, the world at 90%, four times. */
  liveRatio: 0.75,
  liveBar: 0.9,
  liveSamples: 2,
  liveBare: 0.9,
  liveBareSamples: 4,
  /** No death is shorter (the shortest timer is 10 s) or longer (the longest is 79 s); none comes sooner than 8 s after the last. */
  minDeadMs: 9000,
  deadMaxMs: 90_000,
  refractoryMs: 8000,
  /** Samples further apart than this, or an ad, and the streamer must be seen up again first; a tab silent this long is learned again. */
  gapMs: 5000,
  forgetMs: 180_000,
  /** Another scene: most of the minimap changed, or it lost its colour, for 3 s. */
  sceneShift: 40,
  sceneHeld: 0.3,
  sceneMs: 3000,
} as const

/** One corner where the minimap may be. */
export interface MapCorner {
  /** Each cell's colour and brightness. */
  chroma: number[]
  luma: number[]
  /** The 75th percentile of its cells' colour: whether the corner has colour at all. */
  m: number
  /** Median change of brightness across its cells since the last sample, and the largest; null for the first. */
  move: number | null
  life: number | null
}

/** One frame, in numbers. */
export interface LeagueFeatures {
  at: number
  /** The world's colour: the median over its lit cells, so a webcam or a panel over it does not count. */
  w: number
  /** The world's colour for its brightness, in percent: a darker scene keeps it, a grey one loses it. */
  s: number
  /** The world's brightness, and its texture: how far its lit cells' brightness strays from their median, in percent of it, so darkening keeps it. */
  l: number
  tex: number
  /** The ability bar's colour, and its brightness cell by cell. */
  a: number
  bar: number[]
  /** Median change of the world's brightness since the last sample; null for the first. */
  worldMove: number | null
  right: MapCorner
  left: MapCorner
}

const median = (xs: number[]): number => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const h = s.length >> 1
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2
}
const quantile = (xs: number[], q: number): number => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const known = (xs: (number | null)[]): number[] => xs.filter((x): x is number => x !== null)

function corner(g: StreamGrid, prev: StreamGrid | null, cells: number[]): MapCorner {
  const moves = prev ? cells.map((i) => Math.abs(g.luma[i] - prev.luma[i])) : null
  const chroma = cells.map((i) => g.chroma[i])
  return {
    chroma,
    luma: cells.map((i) => g.luma[i]),
    m: quantile(chroma, 0.75),
    move: moves ? median(moves) : null,
    life: moves ? Math.max(...moves) : null,
  }
}

/** A frame's numbers; null when it is too dark to read (a fade, a black screen). */
export function leagueFeatures(g: StreamGrid, prev: StreamGrid | null, at: number): LeagueFeatures | null {
  const lit = WORLD.filter((i) => g.lit[i] >= LEAGUE.cellLitMin)
  if (lit.length < LEAGUE.validMin * WORLD.length) return null
  const lumas = lit.map((i) => g.luma[i])
  const mid = median(lumas)
  return {
    at,
    w: median(lit.map((i) => g.chroma[i])),
    s: median(lit.map((i) => (100 * g.chroma[i]) / Math.max(g.luma[i], 16))),
    l: mean(WORLD.map((i) => g.luma[i])),
    tex: (100 * median(lumas.map((v) => Math.abs(v - mid)))) / Math.max(mid, 16),
    a: mean(BAR.map((i) => g.chroma[i])),
    bar: BAR.map((i) => g.luma[i]),
    worldMove: prev ? median(WORLD.map((i) => Math.abs(g.luma[i] - prev.luma[i]))) : null,
    right: corner(g, prev, MAP.right),
    left: corner(g, prev, MAP.left),
  }
}

/** What the detector remembers of one tab. Plain data, so it can be logged and tested. */
export interface DeathMemory {
  /** learning: building the baseline; watching: the streamer is up, or not seen down; dead: down until back up. */
  phase: 'learning' | 'watching' | 'dead'
  /** Seen up since the last gap, ad or death: only then can a step into grey be a death. */
  up: boolean
  /** Samples of the streamer alive, oldest first. Frozen while dead. */
  base: LeagueFeatures[]
  side: SideName | null
  /** The minimap's own cells in its corner, by their place in the corner's list. */
  mapCells: number[]
  /** The last few samples' colour, for the step into grey (a dark frame counts as 0). */
  recent: { at: number; w: number }[]
  /** The grey run going on: whether it began with a step from colour, and whether a stray sample broke it once. */
  run: { since: number; last: number; n: number; edge: boolean; miss: boolean } | null
  /** When the world last fell from colour into grey with the streamer up; null once they look up again. */
  fall: number | null
  liveN: number
  deadAt: number | null
  lastDeathAt: number | null
  sceneSince: number | null
  lastAt: number
}

export interface Baseline {
  w: number
  s: number
  l: number
  tex: number
  a: number
  /** The bar's usual brightness, cell by cell. */
  bar: number[]
  m: number
  /** The minimap corner's usual colour and brightness, cell by cell. */
  chroma: number[]
  luma: number[]
}

export type DeathEvent = 'learned' | 'death' | 'respawn' | 'reset'

export interface DeathTick {
  memory: DeathMemory
  event: DeathEvent | null
  /** Close to a death but not one: worth a line in the log, now and then. */
  near: boolean
  /** The sample's numbers against the baseline, for the log. */
  seen: string
}

const fresh = (at: number): DeathMemory => ({ phase: 'learning', up: false, base: [], side: null, mapCells: [], recent: [], run: null, fall: null, liveN: 0, deadAt: null, lastDeathAt: null, sceneSince: null, lastAt: at })

/** The usual picture, from the alive samples; null until there is a minimap side. */
export function baselineOf(m: DeathMemory): Baseline | null {
  const side = m.side
  if (!side || !m.base.length) return null
  const n = m.base[0][side].luma.length
  return {
    w: median(m.base.map((b) => b.w)),
    s: median(m.base.map((b) => b.s)),
    l: median(m.base.map((b) => b.l)),
    tex: median(m.base.map((b) => b.tex)),
    a: median(m.base.map((b) => b.a)),
    bar: m.base[0].bar.map((_, i) => median(m.base.map((b) => b.bar[i]))),
    m: median(m.base.map((b) => b[side].m)),
    chroma: Array.from({ length: n }, (_, i) => median(m.base.map((b) => b[side].chroma[i]))),
    luma: Array.from({ length: n }, (_, i) => median(m.base.map((b) => b[side].luma[i]))),
  }
}

/** Why the detector is still learning: too little seen yet, the picture does not move, or no minimap. */
export function learningWhy(m: DeathMemory): 'too little seen' | 'no movement' | 'no minimap' {
  if (m.base.length < LEAGUE.baseMin || m.base[m.base.length - 1].at - m.base[0].at < LEAGUE.baseMinMs) return 'too little seen'
  if (median(known(m.base.map((b) => b.worldMove))) < LEAGUE.worldMoveMin) return 'no movement'
  return 'no minimap'
}

/**
 * The corner that holds the minimap, and its cells: the coloured ones that held still while the
 * world moved, five at least, with something moving somewhere in the corner. The right corner,
 * League's default, whenever it is such a corner; the left only when it is not.
 */
function mapOf(base: LeagueFeatures[]): { side: SideName; cells: number[] } | null {
  const of = (side: SideName) => {
    const n = base[0][side].luma.length
    const cells: number[] = []
    for (let i = 0; i < n; i++) {
      const lumas = base.map((b) => b[side].luma[i])
      const usual = median(lumas)
      const still = median(lumas.map((v) => Math.abs(v - usual))) <= LEAGUE.mapStillCell
      const colour = median(base.map((b) => b[side].chroma[i]))
      if (still && colour >= LEAGUE.mapCell && colour <= LEAGUE.mapMax) cells.push(i)
    }
    const life = mean(known(base.map((b) => b[side].life)))
    return cells.length >= LEAGUE.mapCellsMin && life >= LEAGUE.mapLife ? { side, cells } : null
  }
  return of('right') ?? of('left')
}

/** The minimap as it is now against its usual self: the share of its cells that kept their colour, and how far most of it moved. */
function mapNow(c: MapCorner, b: Baseline, cells: number[]): { held: number; shift: number } {
  if (!cells.length) return { held: 0, shift: 255 }
  const held = cells.filter((i) => c.chroma[i] >= LEAGUE.mapKeep * b.chroma[i]).length / cells.length
  return { held, shift: median(cells.map((i) => Math.abs(c.luma[i] - b.luma[i]))) }
}

const barReads = (b: Baseline) => b.a >= LEAGUE.barMin

/** The bar is still the bar: its cells' brightness goes with its usual pattern (a dimmed bar keeps it; a card or clip over it does not). */
function barInPlace(f: LeagueFeatures, b: Baseline): boolean {
  const mx = mean(b.bar)
  const my = mean(f.bar)
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (let i = 0; i < b.bar.length; i++) {
    const dx = b.bar[i] - mx
    const dy = f.bar[i] - my
    sxy += dx * dy
    sxx += dx * dx
    syy += dy * dy
  }
  // A flat bar has no pattern to keep.
  if (sxx < 4 * b.bar.length) return true
  if (syy < 1e-6) return false
  return sxy / Math.sqrt(sxx * syy) >= LEAGUE.barCorr
}
/** The streamer looks up: the world in colour, and the bar lit (or, with no bar to read, the world nearly as usual). */
const looksUp = (f: LeagueFeatures, b: Baseline) => f.w >= LEAGUE.liveRatio * b.w && (barReads(b) ? f.a >= LEAGUE.liveBar * b.a : f.w >= LEAGUE.liveBare * b.w)
const upSamples = (b: Baseline) => (barReads(b) ? LEAGUE.liveSamples : LEAGUE.liveBareSamples)

const r1 = (x: number) => Math.round(x * 10) / 10

/** One sample: the detector's memory before it, the frame's numbers (null for a dark frame), whether an ad plays. */
export function leagueStep(mem: DeathMemory | null, f: LeagueFeatures | null, hints: { ad: boolean }, at: number): DeathTick {
  let m: DeathMemory = mem ? { ...mem, base: mem.base.slice(), recent: mem.recent.slice(), run: mem.run && { ...mem.run } } : fresh(at)
  let event: DeathEvent | null = null
  // Not seen for a while, or an ad: anything may have happened meanwhile, so the streamer must be
  // seen up again before a step into grey counts.
  const lose = () => {
    m.run = null
    m.fall = null
    m.recent = []
    m.liveN = 0
    m.up = false
  }
  if (mem && at - mem.lastAt > LEAGUE.forgetMs) {
    m = fresh(at)
    event = 'reset'
  } else if (mem && at - mem.lastAt > LEAGUE.gapMs) lose()
  m.lastAt = at
  const keep = (w: number) => {
    m.recent.push({ at, w })
    m.recent = m.recent.filter((x) => at - x.at <= 2 * LEAGUE.edgeMs)
  }
  const done = (seen: string, near = false): DeathTick => ({ memory: m, event, near, seen })
  if (hints.ad) {
    lose()
    return done('an ad')
  }
  if (!f) {
    if (m.phase === 'learning') m.base = []
    // A dark frame inside a death is forgiven once, like any stray sample.
    if (m.run) {
      if (m.run.miss) m.run = null
      else m.run.miss = true
    }
    keep(0)
    return done('dark')
  }
  const admit = () => {
    m.base.push(f)
    m.base = m.base.filter((b) => at - b.at <= LEAGUE.forgetMs).slice(-LEAGUE.baseMax)
  }

  if (m.phase === 'learning') {
    // Only unbroken colour: anything under the floor starts over, so a death with fights on screen is never learned as usual.
    if (f.w >= LEAGUE.baseFloor) admit()
    else m.base = []
    const map = learningWhy(m) === 'no minimap' ? mapOf(m.base) : null
    const side = map?.side ?? null
    if (map) {
      m.side = map.side
      m.mapCells = map.cells
      m.phase = 'watching'
      m.up = false
      m.liveN = 0
      event = 'learned'
    }
    keep(f.w)
    const b = baselineOf(m)
    return done(b ? `world ${r1(b.w)} sat ${r1(b.s)} tex ${r1(b.tex)} bar ${r1(b.a)} map ${r1(b.m)} ${side}, ${m.mapCells.length} cells, light ${r1(b.l)}` : `learning: world ${r1(f.w)} bar ${r1(f.a)} light ${r1(f.l)}`)
  }

  const b = baselineOf(m) as Baseline
  const map = mapNow(f[m.side as SideName], b, m.mapCells)
  const seen = `world ${r1(f.w)}/${r1(b.w)} sat ${r1(f.s)}/${r1(b.s)} tex ${r1(f.tex)}/${r1(b.tex)} bar ${r1(f.a)}/${r1(b.a)} map ${r1(map.held)} shift ${r1(map.shift)} light ${r1(f.l)}/${r1(b.l)} ${m.phase}${m.up ? ' up' : ''}`

  // Another scene (the client, a break, another game): learn the picture again.
  if (map.shift > LEAGUE.sceneShift || map.held < LEAGUE.sceneHeld) {
    m.sceneSince ??= at
    if (at - m.sceneSince >= LEAGUE.sceneMs) {
      m = fresh(at)
      event = 'reset'
      return done(seen)
    }
  } else m.sceneSince = null

  const up = looksUp(f, b)
  if (m.phase === 'dead') {
    m.liveN = up ? m.liveN + 1 : 0
    const deadFor = at - (m.deadAt ?? at)
    if (m.liveN >= upSamples(b) && deadFor >= LEAGUE.minDeadMs) {
      m.phase = 'watching'
      m.up = true
      m.liveN = 0
      m.run = null
      event = 'respawn'
      admit()
    } else if (deadFor >= LEAGUE.deadMaxMs) {
      // Down longer than any death: whatever this is, the streamer must be seen up before the next one.
      m.phase = 'watching'
      m.up = false
      m.liveN = 0
      m.run = null
      event = 'respawn'
    }
    keep(f.w)
    return done(seen)
  }

  if (!m.up) {
    m.liveN = up ? m.liveN + 1 : 0
    if (m.liveN >= upSamples(b)) {
      m.up = true
      m.liveN = 0
    }
  }
  if (up) m.fall = null
  const inPlace = barReads(b) && barInPlace(f, b)
  const drained = f.s <= LEAGUE.satRatio * b.s
  const greyWorld = f.w <= Math.min(LEAGUE.greyRatio * b.w, LEAGUE.greyCap) && drained
  const barDim = barReads(b) ? f.a <= LEAGUE.barRatio * b.a && f.a >= LEAGUE.barFloor * b.a : f.w <= LEAGUE.deepRatio * b.w
  // Drained, with the texture kept (a flat window over the world is not a death).
  const greyDrained = greyWorld && barDim && f.tex >= LEAGUE.texRatio * b.tex
  // The bar gone dark: the HUD itself says dead, whatever lies over the world.
  const greyDark = inPlace && f.a <= LEAGUE.barStrong * b.a && (f.w <= LEAGUE.greyLoose * b.w || drained)
  const mapHeld = map.held >= LEAGUE.mapHeld && map.shift <= LEAGUE.mapShift
  const lit = f.l >= Math.max(LEAGUE.lightRatio * b.l, LEAGUE.lightMin) && f.l <= LEAGUE.lightMax * b.l
  // The step from colour: the most colour in the 2.5 s before `since`, and how far it fell to now.
  const stepTo = (since: number) => {
    const before = m.recent.filter((x) => x.at >= since - LEAGUE.edgeMs && x.at < since)
    const top = before.length ? Math.max(...before.map((x) => x.w)) : 0
    return m.up && top >= LEAGUE.edgeRatio * b.w && top - f.w >= LEAGUE.stepDrop * b.w
  }
  if ((greyDrained || greyDark) && mapHeld && lit) {
    if (!m.run) {
      const step = stepTo(at)
      const fell = m.fall !== null && at - m.fall <= LEAGUE.fallMs
      if (step && !fell) m.fall = at
      m.run = { since: at, last: at, n: 1, edge: step || fell, miss: false }
    } else {
      m.run.n++
      m.run.last = at
      m.run.miss = false
      // A run that began on a sample caught mid-fade gets its step once the grey has gone deep enough.
      if (!m.run.edge && stepTo(m.run.since)) {
        m.run.edge = true
        m.fall ??= at
      }
    }
    const r = m.run
    if (r.edge && r.n >= LEAGUE.deathSamples && r.last - r.since >= LEAGUE.deathMs && (m.lastDeathAt === null || at - m.lastDeathAt >= LEAGUE.refractoryMs)) {
      m.phase = 'dead'
      m.deadAt = at
      m.lastDeathAt = at
      m.run = null
      m.fall = null
      m.liveN = 0
      m.up = false
      event = 'death'
    }
    keep(f.w)
    return done(seen)
  }
  // One stray sample inside a grey run (a flash of colour from a fight, a frame read badly) is
  // forgiven, unless the streamer plainly looks up.
  if (m.run && !m.run.miss && !up) {
    m.run.miss = true
    keep(f.w)
    return done(seen)
  }
  m.run = null
  // The usual picture only from the streamer seen up, not from a fight on screen just after a fall.
  if (m.up && m.fall === null) admit()
  keep(f.w)
  return done(seen, f.w <= LEAGUE.edgeRatio * b.w && (greyWorld || barDim || greyDark))
}

// ---------------------------------------------------------------------------------------------
// GTA: the word WASTED

/**
 * GTA has no HUD to read and grades its colour so freely (grey streets, black and white beats of
 * its own) that no colour is a death. Its death is a word: WASTED, written in the middle of the
 * screen for about five seconds, white over a red wash and then red on black. The eye sends the
 * middle of each frame as two masks (streamword.ts reads them); a death is WASTED read on two frames
 * (one missed frame between forgiven), with the streamer seen without it first, so a WASTED you come
 * back into never fires. Down until the word has been gone for 3 s. Never FAILED (a mission failed,
 * on the same red wash) or BUSTED, whose shapes are told apart.
 */
export const WASTED = {
  /**
   * Read this many times, each within `seenBy` frame intervals of the one before (plus `seenSlack`
   * for the trip to the app): at two frames a second one missed frame between is forgiven, two are
   * not; at one a second (a page where reading costs more), the next frame always counts.
   */
  reads: 2,
  seenBy: 2,
  seenSlack: 400,
  /** Samples in a row without the word before one can count: seen up. */
  upSamples: 2,
  /** Down until the word has been gone this long. */
  clearMs: 3000,
  /** Never two deaths closer than this. */
  refractoryMs: 10_000,
  /**
   * A tab not read for this many frame intervals (and at least gapMinMs) has to be seen up again: you
   * left the stream task and came back, and a WASTED that began meanwhile is not yours to switch on.
   */
  gapBy: 4,
  gapMinMs: 2500,
  /** A word read this well that is not WASTED (FAILED, BUSTED) is a near miss, for the log. */
  nearScore: 0.8,
} as const

/** What the word detector remembers of one tab. */
export interface WordMemory {
  kind: 'word'
  /** watching: the streamer is up, or not seen down; dead: WASTED on screen, until it has been gone a while. */
  phase: 'watching' | 'dead'
  /** Seen without the word since the last gap, ad or death: only then can WASTED count. */
  up: boolean
  /** Samples in a row without the word. */
  clear: number
  /** The run of WASTED read going on. */
  run: { since: number; last: number; n: number } | null
  /** When WASTED was last read. */
  wordAt: number | null
  deadAt: number | null
  lastDeathAt: number | null
  lastAt: number
}

/** One frame's word: WASTED or not, and what was read, for the log. */
export interface WordSight {
  wasted: boolean
  /** The best read's score, whatever word it was. */
  score: number
  seen: string
}

export interface WordTick {
  memory: WordMemory
  event: DeathEvent | null
  near: boolean
  seen: string
}

/** Both masks of a frame read: WASTED if either says so with confidence. */
export function wordSight(masks: WordMasks | null): WordSight {
  const reads = masks ? [masks.white ? readWord(masks.white) : null, masks.red ? readWord(masks.red) : null].filter((r): r is WordRead => r !== null) : []
  const wasted = reads.some(isWasted)
  const best = reads.sort((x, y) => y.score - x.score)[0]
  if (!best) return { wasted: false, score: 0, seen: 'no word' }
  return { wasted, score: best.score, seen: `word ${best.word} ${r2(best.score)} (next ${r2(best.next)}), ${best.letters} pieces at ${best.box.x},${best.box.y} ${best.box.w}x${best.box.h}` }
}

const r2 = (x: number) => (Math.round(x * 100) / 100).toFixed(2)

function freshWord(at: number): WordMemory {
  return { kind: 'word', phase: 'watching', up: false, clear: 0, run: null, wordAt: null, deadAt: null, lastDeathAt: null, lastAt: at }
}

/** One sample of a GTA stream: what the word says, and what it means. `every`: the frame interval asked of the eye. */
export function wordStep(mem: WordMemory | null, sight: WordSight, hints: { ad: boolean; every?: number }, at: number): WordTick {
  const m: WordMemory = mem ? { ...mem, run: mem.run && { ...mem.run } } : freshWord(at)
  let event: DeathEvent | null = null
  const every = hints.every ?? 500
  const seenMs = WASTED.seenBy * every + WASTED.seenSlack
  if (mem && at - mem.lastAt > Math.max(WASTED.gapMinMs, WASTED.gapBy * every)) {
    m.up = false
    m.clear = 0
    m.run = null
  }
  m.lastAt = at
  const done = (seen: string, near = false): WordTick => ({ memory: m, event, near, seen: `${seen}; ${m.phase}${m.up ? ' up' : ''}` })
  if (hints.ad) {
    m.run = null
    m.clear = 0
    m.up = false
    return done('an ad')
  }
  if (sight.wasted) {
    m.wordAt = at
    m.clear = 0
    if (m.phase === 'dead') return done(sight.seen)
    m.run = m.run && at - m.run.last <= seenMs ? { since: m.run.since, last: at, n: m.run.n + 1 } : { since: at, last: at, n: 1 }
    if (m.run.n < WASTED.reads) return done(sight.seen)
    if (!m.up) return done(`${sight.seen}, already on screen`, true)
    if (m.lastDeathAt !== null && at - m.lastDeathAt < WASTED.refractoryMs) return done(`${sight.seen}, just counted`, true)
    m.phase = 'dead'
    m.deadAt = at
    m.lastDeathAt = at
    m.up = false
    m.run = null
    event = 'death'
    return done(sight.seen)
  }
  m.clear++
  if (m.run && at - m.run.last > seenMs) m.run = null
  if (m.phase === 'dead') {
    if (m.wordAt === null || at - m.wordAt >= WASTED.clearMs) {
      m.phase = 'watching'
      m.up = m.clear >= WASTED.upSamples
      event = 'respawn'
    }
    return done(sight.seen)
  }
  if (!m.up && m.clear >= WASTED.upSamples) m.up = true
  return done(sight.seen, sight.score >= WASTED.nearScore)
}

// ---------------------------------------------------------------------------------------------
// An ad break

/**
 * An ad on the stream being watched is Alt+Q too, and mutes it (with streamMute), so the wait goes
 * to something else. The eye knows an ad the way an ad blocker does, from the page itself: Twitch's
 * banner over the player ("xQc is taking an ad break; stick around to support the stream!",
 * data-a-target video-ad-label) and its countdown, YouTube's player in an ad. Any ad counts, a
 * pre-roll and a break already on when you arrive included: the founder's rule is that an ad is
 * never watched on the stream's time. Once per break: coming back to the stream yourself after the
 * break switched you away is yours, and it stays.
 */
export const AD = {
  /**
   * The banner can blink out between two ads of one break: the break is over only once posts
   * without it span this long (two of them at least, so one ad-free post between sparse ones is not the end).
   */
  endMs: 3000,
  /** Posts come every 0.5 to 5 s; after a silence longer than this, a break heard no more is over. */
  gapMs: 12_000,
  /** Bringing a stream to the front during an ad waits it out on the task you are on; this long at most. */
  openWaitMs: 10 * 60_000,
} as const

/** What the ad watch remembers of one tab. */
export interface AdMemory {
  on: boolean
  since: number | null
  /** The first post without an ad since one was last seen. */
  clearFrom: number | null
  lastAt: number
  /** The rule switched the desk away for this break. */
  switched: boolean
}

/** One post: whether an ad shows. */
export interface AdPost {
  ad: boolean
}

/**
 * One post's ad flag: whether a break started or ended on this tab. A break starts with the first
 * post that shows an ad, whatever came before (a pre-roll too), and ends once ad-free posts span
 * `AD.endMs`, two of them at least, so the blink between two ads of one break is not its end.
 */
export function adWatch(mem: AdMemory | null, post: AdPost, at: number): { memory: AdMemory; started: boolean; ended: boolean } {
  const quiet = !!mem && at - mem.lastAt > AD.gapMs
  const m: AdMemory = mem ? { ...mem } : { on: false, since: null, clearFrom: null, lastAt: at, switched: false }
  m.lastAt = at
  if (post.ad) {
    m.clearFrom = null
    if (m.on && !quiet) return { memory: m, started: false, ended: false }
    m.on = true
    m.since = at
    m.switched = false
    return { memory: m, started: true, ended: false }
  }
  if (!m.on) return { memory: m, started: false, ended: false }
  m.clearFrom ??= at
  if (quiet || at - m.clearFrom >= AD.endMs) {
    m.on = false
    m.clearFrom = null
    return { memory: m, started: false, ended: true }
  }
  return { memory: m, started: false, ended: false }
}

/** A page's title without the count of notifications some sites put before it ("(20) xQc - Twitch"). */
export const pageOf = (title: string) => title.replace(/^\(\d+\)\s*/, '')

/**
 * An ad break began on the stream being watched: what a tap of Alt+Q does. `again`: the break that
 * switched you away is still on and the desk was brought back by something other than you, so the
 * echo of a moment ago does not hold it back (your own presses are graceStep's).
 */
export function adStep(s: MayorlyState, deviceId: string, o: { sinceFireMs: number; again?: boolean }): PromptStep {
  const arm = adArm(s, deviceId)
  if (!arm.on) return { act: null, why: arm.why }
  if (!o.again && o.sinceFireMs < PROMPT_ECHO_MS) return { act: null, why: 'switched a moment ago' }
  const act = quickSwitch(s)
  if (!act) return { act: null, why: 'no recent task to switch to' }
  return { act, why: 'switched' }
}

// ---------------------------------------------------------------------------------------------
// What a death does

/** A death switches only when the rule may still run, no League match of yours is on, and it did not just switch for another. */
export function deathStep(s: MayorlyState, deviceId: string, o: { ownMatch: boolean; sinceFireMs: number; game?: StreamGame }): PromptStep {
  const arm = streamArm(s, deviceId)
  if (!arm.on) return { act: null, why: arm.why }
  // A League match of your own could be the death seen (never a stream's WASTED): League only.
  if (o.ownMatch && (o.game ?? 'league') === 'league') return { act: null, why: 'your own League match is running' }
  if (o.sinceFireMs < PROMPT_ECHO_MS) return { act: null, why: 'switched a moment ago' }
  const act = quickSwitch(s)
  if (!act) return { act: null, why: 'no recent task to switch to' }
  return { act, why: 'switched' }
}

/** A switch of yours this soon after the rule switched is the same death, seen by you too. */
export const GRACE_MS = 3000

/**
 * Your own Alt+Q right after the rule switched would take you back to the stream: you saw the death
 * too and pressed a beat later. Within GRACE_MS such a switch, or a pick of the stream's task, is let go.
 */
export function graceStep(a: Action, s: MayorlyState, fired: { at: number; taskId: Id; why?: 'death' | 'ad' } | null, now: number): { drop: boolean; why: string; by: 'death' | 'ad' } {
  const by = fired?.why ?? 'death'
  if (!fired || now - fired.at >= GRACE_MS || onDeskId(s) === fired.taskId) return { drop: false, why: '', by }
  const target = a.type === 'desk/switch' ? switchTarget(s) : a.type === 'desk/select' ? (a.leisureId ?? a.entryId ?? null) : null
  const back = target === fired.taskId
  return back ? { drop: true, why: `already switched: your switch ${((now - fired.at) / 1000).toFixed(1)} s after the ${by === 'ad' ? 'ad' : 'death'} let go`, by } : { drop: false, why: '', by }
}

/** Where the plain switch would take the desk now: the swap-back, else the parked session. */
export function switchTarget(s: MayorlyState): Id | null {
  const back = switchBack(s)
  if (back) return back.leisureId ?? back.entryId ?? null
  const held = switchSession(s)
  return held ? (held.block.leisureId ?? held.block.entryId ?? null) : null
}

/**
 * The task that watches streams the desk just left for one that does not (a death, an AI prompt,
 * Alt+Q, a pick, anything): every stream playing is then muted until the desk is back on it.
 * Null when the desk did not leave one, or went from one stream task to another.
 */
export function leftStream(before: MayorlyState, after: MayorlyState): Id | null {
  const task = (s: MayorlyState) => {
    const id = onDeskId(s)
    const t = id ? (s.entries.find((e) => e.id === id) ?? s.leisure.find((l) => l.id === id)) : undefined
    return t ? { id: id as Id, watched: isWatched(t) } : null
  }
  const was = task(before)
  const now = task(after)
  if (!was?.watched || was.id === now?.id || now?.watched) return null
  return was.id
}

/**
 * The stream's task the desk was taken off within the last `most` ms, and when, off the log: a Mayorly started anew does not
 * know whom it still had to mute. Null on a task that watches streams.
 */
export function leftLately(s: MayorlyState, now: number, most: number): { id: Id; at: number } | null {
  if (streamTask(s)) return null
  // The log is in the order things began, so what ended lately is among its last.
  for (const g of s.segments.slice(-12).reverse()) {
    if (g.end === null || now - g.end > most) continue
    const id = g.entryId ?? g.leisureId
    const task = s.entries.find((e) => e.id === id) ?? s.leisure.find((l) => l.id === id)
    if (task && isWatched(task)) return { id: task.id, at: g.end }
  }
  return null
}

/** The task on the desk, where it is one that watches streams. */
export function streamTask(s: MayorlyState): { id: Id; title: string } | null {
  const { taskId, title } = ruleOf(s)
  return taskId && title !== undefined ? { id: taskId, title } : null
}

/**
 * The couch item the desk just left for a task: television goes quiet then, whatever that item is called, and is heard
 * again back on it. Null for a rest, a pause, a stand down, or from one couch item to another.
 */
export function leftCouch(before: MayorlyState, after: MayorlyState): Id | null {
  const [was, now] = [onDeskId(before), onDeskId(after)]
  return was && now && was !== now && before.leisure.some((l) => l.id === was) && after.entries.some((e) => e.id === now) ? was : null
}

/** The sites by name, for a notice and the log. */
export const SITE_NAME: Record<StreamSite, string> = { twitch: 'Twitch', youtube: 'YouTube', youtubetv: 'YouTube TV', kick: 'Kick', bilibili: 'Bilibili', huya: 'Huya', douyu: 'Douyu' }

/** A death that switched this recently keeps a stream page brought to the front from switching back. */
export const OPEN_AFTER_DEATH_MS = 10_000

/**
 * A live stream page brought to the front (Twitch, Kick, Bilibili 直播, Huya, Douyu, a live YouTube
 * video) while the desk is on a task that watches no stream: onto the task that does. The one whose
 * name shares a word with the page's title first ("watch theBause" for Thebausffs), then the one
 * worked on last, then the first on the couch list. Not from a rest, an idle desk or another
 * computer's desk, not a moment after a death switched away from the stream, and not off the League
 * task while a match of yours runs (`leagueHeld`, shared/leagueplay.ts: a look at a stream while you
 * are dead in game is not leaving the game).
 */
export function openStep(s: MayorlyState, deviceId: string, page: { title: string; live: boolean }, o: { sinceFireMs: number; leagueHeld?: boolean }): PromptStep & { to?: string; toId?: Id } {
  if (!webOn(s.settings, 'streamOpen')) return { act: null, why: 'the rule is off' }
  if (!page.live) return { act: null, why: 'not a live stream' }
  const d = s.desk
  if (d.status === 'idle' || !d.block) return { act: null, why: 'the desk is idle' }
  if (d.block.kind === 'rest') return { act: null, why: 'resting' }
  if (d.heldAt != null || (d.device && d.device.id !== deviceId)) return { act: null, why: 'running on another computer' }
  const id = onDeskId(s)
  const here = id ? (s.entries.find((e) => e.id === id) ?? s.leisure.find((l) => l.id === id)) : undefined
  if (here && isWatched(here)) return { act: null, why: 'already on a stream task' }
  if (o.leagueHeld) return { act: null, why: 'your League match is running' }
  if (o.sinceFireMs < OPEN_AFTER_DEATH_MS) return { act: null, why: 'a death switched away a moment ago' }
  const tasks: FoundTask[] = [
    ...s.leisure.filter((l) => l.archivedAt === null && isWatched(l)).map((item) => ({ kind: 'leisure' as const, item })),
    ...s.entries.filter((e) => e.doneAt === null && isWatched(e)).map((entry) => ({ kind: 'entry' as const, entry })),
  ]
  if (!tasks.length) return { act: null, why: 'no task watches a stream' }
  const name = (f: FoundTask) => (f.kind === 'entry' ? f.entry.title : f.item.title)
  const idOf = (f: FoundTask) => (f.kind === 'entry' ? f.entry.id : f.item.id)
  const want = words(page.title)
  const named = tasks.find((f) => shareWord(words(name(f)), want))
  const recent = recentTasks(s, 50).map(idOf)
  const last = [...tasks].sort((a, b) => rank(recent, idOf(a)) - rank(recent, idOf(b)))[0]
  const pick = named ?? last
  // The couch runs only with a coin in hand: no switch to announce that the desk would refuse.
  if (pick.kind === 'leisure' && balance(s) < COUCH_COINS_PER_TOMATO) return { act: null, why: 'no coin for the couch' }
  const act = switchToAction(s, pick)
  return act ? { act, why: 'switched', to: name(pick), toId: idOf(pick) } : { act: null, why: 'already there' }
}

const rank = (order: Id[], id: Id) => {
  const i = order.indexOf(id)
  return i < 0 ? Number.MAX_SAFE_INTEGER : i
}

/** What the couch list says beside a watched rule. */
export type StreamWord =
  | 'Watching the stream'
  | 'Learning the stream'
  | 'No minimap in view'
  | 'Streamer is down'
  | 'No stream seen'
  | 'Stream hidden'
  | 'Stream cannot be read'
  | 'Not a game it knows'
  | 'Reload the extension'
  | 'Watching for ads'
  | 'Off in Settings'
  | 'Off for now'

export interface StreamStatus {
  taskId: Id | null
  word: StreamWord | null
}
