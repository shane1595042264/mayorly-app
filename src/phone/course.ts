import { askedChore, clearing, cut, reduce, stopsAt, type Id, type MayorlyState } from '../core/index'
import { deskTitle, REST_COLOR } from '../shared/impact'
import { pulseColor } from '../shared/pulse'
import { light } from './endings'
import { glanceOf, phaseOf, type Glance } from './glance'

// The lock screen past the end of a block. Nothing of Mayorly runs with the phone locked, and iOS draws a Live Activity
// again only once by itself, as it goes stale. So what it shows (glance.ts) goes out with the blocks that come after this
// one, each with its own times, and with what its buttons do. Pure, and with no alias in its imports: the server works it
// out too (server/src/siri.ts), for what was pressed there or asked of Siri.

/** A block that comes after the one on the desk: it is on from `start` to `end`. One that waits to be started has no end. */
export interface Coming {
  title: string
  kind: string
  start: number
  end?: number
  color: string
  /** A rest: it can be skipped. */
  rest?: true
  /** How long one that waits will run, in ms. */
  left?: number
  /** What Done clears then, by its id. */
  done?: Id
}

/** The desk outside the app: what it shows now, what its buttons do, and what it goes on to with nobody there. */
export interface Shown extends Glance {
  /** A rest: Skip rest instead of Pause. */
  rest?: true
  /** It has not begun: Start instead of Resume. */
  waits?: true
  /** What Done clears, by its id: a task, a couch item or the chore a rest asks for. Without one there is no such button. */
  done?: Id
  /** The blocks after this one, the next first. */
  blocks?: Coming[]
}

/** As many blocks ahead as fit in what iOS takes for a Live Activity (4 KB): two hours of a pomodoro. */
export const COURSE = 6
/** The longest title sent out: more has no room on any of these. One that comes later is a line of a list. */
const LONG = 90
const LATER = 40
export const titled = (text: string, max = LONG): string => cut(text, max)

/** What a block is called, as glanceOf calls the one that is on. */
function named(s: MayorlyState, at: number): Omit<Coming, 'start' | 'end'> {
  const b = s.desk.block!
  const id = doneOf(s, at)
  const done = id ? { done: id } : {}
  if (b.kind !== 'rest') return { title: titled(deskTitle(s) ?? 'The desk', LATER), kind: phaseOf(s), color: pulseColor(s), ...done }
  const chore = askedChore(s)
  return { title: titled(chore?.chore && !chore.done ? chore.chore.title : b.label || 'Rest', LATER), kind: phaseOf(s), color: REST_COLOR, rest: true, ...done }
}

/**
 * The blocks that come after the one on the desk, as the desk will really run them with nobody there: the reducer is
 * run forward, as for the notifications (endings.ts). It ends where the sitting does, or with a block that waits.
 */
export function courseOf(s: MayorlyState, now: number, device: string, max = COURSE): Coming[] {
  const out: Coming[] = []
  let st = light(s)
  let n = 0
  // A few more steps than blocks: some may be over by now, where the app has not looked for a while.
  for (let i = 0; out.length < max && i < max * 4; i++) {
    const end = st.desk.status === 'running' && st.desk.block ? stopsAt(st) : null
    if (end === null) break
    st = reduce(st, { type: 'desk/tick' }, { now: end, newId: () => `sim-${n++}`, random: () => 0.5, device }).state
    const { block, status } = st.desk
    if (!block || status === 'idle') break
    if (status !== 'running') {
      out.push({ ...named(st, end), start: end, ...(block.durationMs ? { left: block.durationMs } : {}) })
      break
    }
    const to = stopsAt(st)
    if (to === null || to <= end) break
    if (to > now) out.push({ ...named(st, end), start: end, end: to })
  }
  return out
}

/** What the course goes by. While these are the same ones, so is the course. */
const parts = (s: MayorlyState): unknown[] => [s.desk, s.entries, s.leisure, s.ledgers, s.supersets, s.chores, s.tokens, s.segments, s.sittings, s.settings]
let kept: { of: unknown[]; device: string; blocks: Coming[]; until: number } | null = null
/** The same, worked out once for a state: the lock screen asks at every change, and most of those are not the desk's. */
function courseKept(s: MayorlyState, now: number, device: string): Coming[] {
  const of = parts(s)
  if (kept && kept.device === device && now < kept.until && kept.of.every((x, i) => x === of[i])) return kept.blocks
  const blocks = courseOf(s, now, device)
  kept = { of, device, blocks, until: stopsAt(s) ?? Infinity }
  return blocks
}

/** What Done clears now, as the app has it: what is on the desk, or in a rest only the chore it asks for, never the couch item behind it. */
export function doneOf(s: MayorlyState, now: number): Id | null {
  const c = clearing(s, now)
  if (!c || !('id' in c.action) || (s.desk.block?.kind === 'rest' && c.what !== 'chore')) return null
  return c.action.id as Id
}

/** The desk on the lock screen (glanceOf), with its buttons and the blocks to come. The same arguments, and null where that is. */
export function shownOf(s: MayorlyState, now: number, device: string, last: number | null = null, force: number | null = null): { key: string; show: Shown } | null {
  const g = glanceOf(s, now, device, last, force)
  if (!g) return null
  const done = doneOf(s, now)
  const blocks = g.show.paused ? [] : courseKept(s, now, device)
  const more = { ...(s.desk.block?.kind === 'rest' ? { rest: true as const } : {}), ...(s.desk.status === 'ready' ? { waits: true as const } : {}), ...(done ? { done } : {}), ...(blocks.length ? { blocks } : {}) }
  return { key: `${g.key} ${JSON.stringify(more)}`, show: { ...g.show, title: titled(g.show.title), next: titled(g.show.next), ...more } }
}
