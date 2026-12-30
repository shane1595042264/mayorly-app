import { choresOf, onDeskId, type Block, type DeskStatus, type HudEvent, type Id, type ImpactMoment, type ImpactStyle, type MayorlyState, type Segment } from '../core/index'
import { titleShown } from './links'
import { THEME_COLORS } from './themes'
import { COUCH_COLOR, pulseColor, switchedIn, taskColor } from './pulse'

// What hits the screen when something happens on the desk, the same on the Windows overlay, a Mac's
// effects windows and the browser: which moment one step of the reducer makes, in what colour and
// words, and the geometry that keeps a tsunami in step from one screen to the next. Pure.

export const IMPACT_STYLES: { id: ImpactStyle; label: string }[] = [
  { id: 'lightning', label: 'Lightning' },
  { id: 'fire', label: 'Fire' },
  { id: 'water', label: 'Great wave' },
  { id: 'shadow', label: 'Shadow' },
  { id: 'domain', label: 'Another space' },
  { id: 'ripple', label: 'Tsunami' },
  { id: 'shockwave', label: 'Shockwave' },
  { id: 'edges', label: 'Edge glow' },
  { id: 'sweep', label: 'Sweep' },
  { id: 'tide', label: 'Tide' },
  { id: 'silence', label: 'Silence' },
  { id: 'shatter', label: 'Breaks open' },
  { id: 'off', label: 'None' },
]

/** Settings' list, in the order a day meets them. */
export const IMPACT_MOMENTS: { id: ImpactMoment; label: string }[] = [
  { id: 'switch', label: 'Task switch' },
  { id: 'done', label: 'Task done' },
  { id: 'start', label: 'Start' },
  { id: 'rest', label: 'Focus ends' },
  { id: 'work', label: 'Rest ends' },
  { id: 'pause', label: 'Pause' },
  { id: 'resume', label: 'Resume' },
  { id: 'tomato', label: 'Tomato grown' },
  { id: 'stop', label: 'Sitting ends' },
  { id: 'asleep', label: 'Voice falls asleep' },
  { id: 'awake', label: 'Voice wakes up' },
]

/** A rest's colour: cool, where the work is warm. */
export const REST_COLOR = THEME_COLORS.sky
/** A pause or the end of a sitting: no task's colour. */
export const QUIET_COLOR = THEME_COLORS.slate
/** Voice asleep, and awake: the night, and the first light. */
const NIGHT = THEME_COLORS.indigo
const DAWN = THEME_COLORS.amber

/** One moment, ready to play: how, in what colour, and its words (a small line over a big one). */
export interface Impact {
  moment: ImpactMoment
  style: ImpactStyle
  color: string
  kicker: string
  title: string | null
  /** A block that ended, where it went to more than one ledger or its task is not named: each with its colour and its time, the most first. */
  parts?: { code: string; color: string; ms: number }[]
}

/** How lightning comes down (hud/strike.ts grows it): a bolt that strikes again and again, two from both sides, one that jumps from thing to thing, one that crawls along the sky and drops others, one that runs round a frame. */
export const STRIKES = ['bolt', 'twin', 'chain', 'crawler', 'rim'] as const
export type StrikeKind = (typeof STRIKES)[number]

/** One strike: all of it is grown from these three, the same on every page that is told them. */
export interface Strike {
  kind: StrikeKind
  seed: number
  /** Where along the top of the screen it leaves the sky, 0 to 1. */
  from: number
}

/** What stands on a screen for lightning to hit, in that window's pixels. */
export interface Conductors {
  pointer: { x: number; y: number } | null
  /** Windows whose upper edge is in sight, the one in front first. */
  frames: Rect[]
}

/** The next one: never the way the last came down, nor from the same part of the sky. `random` is the caller's. */
export function nextStrike(last: Strike | null, random: () => number): Strike {
  const kinds = STRIKES.filter((k) => k !== last?.kind)
  const kind = kinds[Math.min(kinds.length - 1, Math.floor(random() * kinds.length))]
  // The part of the sky within a quarter of the last one is left out, and what is left is all as likely.
  const [low, high] = [0.05, 0.95]
  const gap: [number, number] = last ? [Math.max(low, last.from - 0.25), Math.min(high, last.from + 0.25)] : [low, low]
  let from = low + random() * (high - low - (gap[1] - gap[0]))
  if (from >= gap[0]) from += gap[1] - gap[0]
  return { kind, seed: 1 + Math.floor(random() * 2 ** 31), from }
}

/** Of the windows on a screen, front to back, those lightning can strike from above: not one that fills it, nor one whose upper edge is behind another. */
export function framesOn(windows: readonly Rect[], area: Rect, most = 3): Rect[] {
  const out: Rect[] = []
  const before: Rect[] = []
  for (const w of windows) {
    if (out.length >= most) break
    const over = before.slice()
    before.push(w)
    if (w.width < 240 || w.height < 160) continue
    if (w.width >= area.width * 0.97 && w.height >= area.height * 0.95) continue
    // Its upper edge at nine places: on this screen, and nothing in front of it there.
    let seen = 0
    for (let i = 1; i <= 9; i++) {
      const [x, y] = [w.x + (w.width * i) / 10, w.y + 1]
      const inside = (r: Rect) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
      if (inside(area) && !over.some(inside)) seen++
    }
    if (seen >= 6) out.push(w)
  }
  return out
}

/** What the desk looked like before a step: a pause, a resume and a rest ending show only as a change. */
export interface DeskSeen {
  status: DeskStatus
  kind: Block['kind'] | null
  /** The task on the desk, so a block started again is told from the next one. */
  id: Id | null
  /** That task's colour: focus that ends is the task's it was for, whatever is on the desk by then. */
  color: string
  /** How far the block had got, and since when it runs on from there: what it went to is read off the log for so long. */
  bankMs: number
  runStartedAt: number | null
}

export const deskSeen = (s: MayorlyState): DeskSeen => ({ status: s.desk.status, kind: s.desk.block?.kind ?? null, id: onDeskId(s), color: pulseColor(s), bankMs: s.desk.bankMs, runStartedAt: s.desk.runStartedAt })

/** A ledger's part of a block that has ended, and the task that had the most of it. */
interface Went { key: string; code: string; color: string; ms: number; title: string | null; most: number }

/**
 * What the `ran` milliseconds up to `until` went to, by ledger, the most first. A desk that goes to and fro between two
 * tasks ends its block on whichever has it just then, and that alone looks like the wrong one's colour.
 */
export function wentTo(s: MayorlyState, ran: number, until: number): Went[] {
  const tasks = new Map<string, { of: Segment; ms: number }>()
  let left = ran
  for (let i = s.segments.length - 1; i >= 0 && left > 0; i--) {
    const g = s.segments[i]
    // The rest that has begun by now, and nothing from before the rest before it.
    if (g.end === null || g.start >= until) continue
    if (g.kind === 'rest') break
    const ms = Math.min(g.end - g.start, left)
    if (ms <= 0) continue
    left -= ms
    const key = g.leisureId ?? g.entryId ?? g.ledgerId ?? ''
    const had = tasks.get(key)
    tasks.set(key, { of: g, ms: (had?.ms ?? 0) + ms })
  }
  const by = new Map<string, Went>()
  for (const { of: g, ms } of tasks.values()) {
    const entry = g.entryId ? s.entries.find((e) => e.id === g.entryId) : undefined
    const couch = g.leisureId ? s.leisure.find((l) => l.id === g.leisureId) : undefined
    // Filed elsewhere since, it is that ledger's.
    const ledgerId = g.kind === 'leisure' ? null : entry ? entry.ledgerId : g.ledgerId
    const ledger = s.ledgers.find((l) => l.id === ledgerId)
    const key = g.kind === 'leisure' ? 'couch' : ledger?.id ?? ''
    const title = entry ? titleShown(entry.title, 36) : couch ? titleShown(couch.title, 36) : ledger?.name ?? null
    const part = by.get(key) ?? { key, code: g.kind === 'leisure' ? 'COUCH' : ledger?.code ?? (g.entryId ? 'TRAY' : 'FREE'), color: g.kind === 'leisure' ? COUCH_COLOR : ledgerColor(s, ledgerId), ms: 0, title: null, most: 0 }
    part.ms += ms
    if (ms > part.most) Object.assign(part, { most: ms, title })
    by.set(key, part)
  }
  return [...by.values()].sort((a, b) => b.ms - a.ms)
}

/** The task on the desk in words: the entry's title, the couch item's, else the block's (a ledger's time). */
export function deskTitle(s: MayorlyState): string | null {
  const id = onDeskId(s)
  const entry = id ? s.entries.find((e) => e.id === id) : undefined
  if (entry) return titleShown(entry.title, 36)
  const couch = id ? s.leisure.find((l) => l.id === id) : undefined
  if (couch) return titleShown(couch.title, 36)
  const b = s.desk.block
  return b && b.kind !== 'rest' ? b.label : null
}

function ledgerColor(s: MayorlyState, ledgerId: Id | null | undefined): string {
  const theme = s.ledgers.find((l) => l.id === ledgerId)?.theme
  return THEME_COLORS[theme ?? 'amber'] ?? THEME_COLORS.amber
}

const minutes = (ms: number | null) => (ms ? `${Math.round(ms / 60_000)} min` : null)

/**
 * The moment one step makes, the strongest when it makes several: a task done, then a switch, then a
 * block changing (focus ending, rest ending, a start), a sitting ending, a pause or resume, a tomato.
 * Only on the computer running the desk: one that holds a desk running elsewhere shows nothing.
 */
export function momentOf(events: HudEvent[], before: DeskSeen, s: MayorlyState, device: Id): Omit<Impact, 'style'> | null {
  if (s.desk.device && s.desk.device.id !== device) return null
  const cleared = events.find((e): e is Extract<HudEvent, { type: 'cleared' }> => e.type === 'cleared')
  if (cleared) {
    const entry = cleared.entryId ? s.entries.find((x) => x.id === cleared.entryId) : undefined
    return { moment: 'done', color: cleared.leisureId ? COUCH_COLOR : ledgerColor(s, entry?.ledgerId), kicker: 'Done', title: titleShown(cleared.title, 36) }
  }
  const chore = events.find((e): e is Extract<HudEvent, { type: 'chore' }> => e.type === 'chore')
  if (chore) return { moment: 'done', color: REST_COLOR, kicker: 'Chore done', title: chore.title }
  if (switchedIn(events)) return { moment: 'switch', color: pulseColor(s), kicker: 'Switched to', title: deskTitle(s) }
  const block = [...events].reverse().find((e): e is Extract<HudEvent, { type: 'block' }> => e.type === 'block')
  if (block) {
    const b = block.block
    // The same block going again: one that was waiting for you, started, or one paused before a second of it ran.
    if ((before.status === 'ready' || before.status === 'paused') && before.kind === b.kind && before.id === onDeskId(s) && block.started) {
      return { moment: 'resume', color: b.kind === 'rest' ? REST_COLOR : pulseColor(s), kicker: before.status === 'ready' ? 'Started' : 'Resumed', title: b.kind === 'rest' ? 'Rest' : deskTitle(s) }
    }
    if (b.kind === 'rest') {
      const len = minutes(b.durationMs)
      // In the colour of what was worked on, not of rests: with a blue ledger or a red one, any colour of its own reads as
      // another task's. And of what most of the block went to, by name, since a prompt to an AI may have moved the desk a minute ago.
      const went = before.kind === null || before.kind === 'rest' ? [] : wentTo(s, before.bankMs + (before.runStartedAt === null ? 0 : Math.max(0, block.at - before.runStartedAt)), block.at)
      const color = went[0]?.color ?? (before.kind === null ? pulseColor(s) : before.color)
      const kicker = `${went[0]?.key === 'couch' ? 'Couch time over' : 'Focus done'}, rest${len ? ` ${len}` : ''}`
      // A rest that asks for a chore says that big.
      const asks = b.chore && (choresOf(s).find((c) => c.id === b.chore!.id)?.title ?? (b.chore.id === null ? 'Pick a chore' : null))
      // Under a minute is on the way from one to the other. Under a chore's name one alone is said too: nothing else says whose colour it is.
      const shown = went.filter((x) => x.ms >= 60_000)
      const parts = shown.length > (asks ? 0 : 1) ? { parts: shown.slice(0, 4).map(({ code, color, ms }) => ({ code, color, ms })) } : {}
      return { moment: 'rest', color, kicker, title: asks || went[0]?.title || 'Rest', ...parts }
    }
    const color = b.kind === 'leisure' ? COUCH_COLOR : pulseColor(s)
    if (before.kind === null) return { moment: 'start', color, kicker: 'Starting', title: deskTitle(s) }
    if (before.kind === 'rest') return { moment: 'work', color, kicker: block.started ? 'Back to work' : 'Rest over', title: deskTitle(s) }
    return { moment: 'work', color, kicker: 'Next', title: deskTitle(s) }
  }
  const end = events.find((e): e is Extract<HudEvent, { type: 'sitting-end' }> => e.type === 'sitting-end')
  if (end) {
    const title = end.reason === 'complete' ? 'Rotation complete' : end.reason === 'flow-clear' ? (end.today ? 'Today is clear' : 'Flow clear') : 'Stood down'
    return { moment: 'stop', color: QUIET_COLOR, kicker: end.tomatoes > 0 ? `${end.tomatoes} ${end.tomatoes === 1 ? 'tomato' : 'tomatoes'} this sitting` : 'Sitting over', title }
  }
  if (before.status === 'running' && s.desk.status === 'paused') return { moment: 'pause', color: QUIET_COLOR, kicker: 'Paused', title: deskTitle(s) }
  if ((before.status === 'paused' || before.status === 'ready') && s.desk.status === 'running') {
    // On another task than the one that stood here: an agent's start, heard of later (the Mac was asleep).
    if (before.id !== onDeskId(s)) return { moment: 'switch', color: pulseColor(s), kicker: 'Switched to', title: deskTitle(s) }
    return { moment: 'resume', color: pulseColor(s), kicker: 'Resumed', title: deskTitle(s) }
  }
  const tomato = events.find((e): e is Extract<HudEvent, { type: 'tomato' }> => e.type === 'tomato')
  if (tomato) {
    const entry = tomato.entryId ? s.entries.find((x) => x.id === tomato.entryId) : undefined
    return { moment: 'tomato', color: taskColor(s, tomato.entryId, s.desk.block?.ledgerId), kicker: 'Tomato grown', title: entry?.title ?? deskTitle(s) }
  }
  return null
}

/** The moment one step makes, in the style chosen for it; null when there is none or its style is off. */
export function impactFor(events: HudEvent[], before: DeskSeen, s: MayorlyState, device: Id): Impact | null {
  const m = momentOf(events, before, s, device)
  if (!m) return null
  const style = s.settings.impact.styles[m.moment]
  return style === 'off' ? null : { ...m, style }
}

/** Voice falls asleep or wakes up, because somebody said so or pressed its key; null when its style is off. */
export function voiceImpact(moment: 'asleep' | 'awake', s: MayorlyState): Impact | null {
  const style = s.settings.impact.styles[moment]
  return style === 'off' ? null : previewImpact(moment, style, s)
}

/** Settings' Try: the moment as it would look now, in the style given. */
export function previewImpact(moment: ImpactMoment, style: ImpactStyle, s: MayorlyState): Impact {
  const task = deskTitle(s) ?? 'Your next task'
  const words: Record<ImpactMoment, [string, string | null, string]> = {
    switch: ['Switched to', task, pulseColor(s)],
    done: ['Done', task, pulseColor(s)],
    start: ['Starting', task, pulseColor(s)],
    rest: [`Focus done, rest ${s.settings.shortRestMin} min`, task, pulseColor(s)],
    work: ['Back to work', task, pulseColor(s)],
    pause: ['Paused', task, QUIET_COLOR],
    resume: ['Resumed', task, pulseColor(s)],
    tomato: ['Tomato grown', task, pulseColor(s)],
    stop: ['Sitting over', 'Stood down', QUIET_COLOR],
    asleep: ['Voice is asleep', 'Silence', NIGHT],
    awake: ['Voice listens', 'Awake', DAWN],
  }
  const [kicker, title, color] = words[moment]
  return { moment, style, color, kicker, title }
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * How far the farthest corner of every screen it plays on is from the tomato. Each screen's waves run
 * to that one distance in the same time, so a wave leaving one screen's edge arrives at the next one's
 * as it would on one big screen.
 */
export function reachOf(origin: { x: number; y: number }, rects: Rect[]): number {
  let far = 0
  for (const r of rects) {
    for (const [x, y] of [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]]) {
      far = Math.max(far, Math.hypot(x - origin.x, y - origin.y))
    }
  }
  return Math.max(1, Math.ceil(far))
}

/** A screen's edges a wave crashes into, by side. */
export interface Walls {
  left: boolean
  right: boolean
  top: boolean
  bottom: boolean
}

/**
 * The edges of `r` a wave crashes into: every one but those another of the screens touches along it,
 * where the wave runs on into the next screen instead. A few pixels of slack, as screens line up.
 */
export function wallsOf(r: Rect, others: Rect[]): Walls {
  const slack = 4
  const near = (a: number, b: number) => Math.abs(a - b) <= slack
  const spanY = (o: Rect) => o.y < r.y + r.height - slack && o.y + o.height > r.y + slack
  const spanX = (o: Rect) => o.x < r.x + r.width - slack && o.x + o.width > r.x + slack
  const rest = others.filter((o) => o !== r)
  return {
    left: !rest.some((o) => near(o.x + o.width, r.x) && spanY(o)),
    right: !rest.some((o) => near(o.x, r.x + r.width) && spanY(o)),
    top: !rest.some((o) => near(o.y + o.height, r.y) && spanX(o)),
    bottom: !rest.some((o) => near(o.y, r.y + r.height) && spanX(o)),
  }
}

/** A sweep runs away from the tomato: to the far left of every screen from a tomato on the right half, else to the far right. */
export function sweepOf(origin: { x: number; y: number }, rects: Rect[]): { dir: 1 | -1; reachX: number } {
  const left = Math.min(...rects.map((r) => r.x))
  const right = Math.max(...rects.map((r) => r.x + r.width))
  const dir = origin.x - left > right - origin.x ? -1 : 1
  return { dir, reachX: Math.max(1, Math.ceil(dir < 0 ? origin.x - left : right - origin.x)) }
}

/** At most this many impacts play at once: a new one lets the last finish its wave under it, its words gone. */
export const IMPACTS_KEPT = 2

/** What a page plays once `e` arrives: older impacts beyond the kept few go; coins keep flying. */
export function withEffect<T extends { kind: string }>(list: T[], e: T): T[] {
  if (e.kind !== 'impact') return [...list, e]
  const impacts = list.filter((x) => x.kind === 'impact')
  const drop = new Set(impacts.slice(0, Math.max(0, impacts.length - (IMPACTS_KEPT - 1))))
  return [...list.filter((x) => !drop.has(x)), e]
}

/** Only the newest impact shows its words. */
export const lastImpact = <T extends { kind: string; seq: number }>(list: T[]): number | null => list.filter((x) => x.kind === 'impact').at(-1)?.seq ?? null
