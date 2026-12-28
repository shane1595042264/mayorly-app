import { awaySince, reduce, toldOf, type Action, type Block, type Ctx, type HudEvent, type MayorlyState } from '../core/index'

// Coming back to a computer that was closed or locked with the timer left going (MAYOR-77): what ended while
// nobody was there, told once in a line instead of rung hours late. Pure.

/** An event this much older than now is told, not rung: the computer slept through it. */
export const LATE_MS = 60_000

/** One thing that ended while nobody was at the computer. */
export interface Missed {
  at: number
  what: Block['kind'] | 'sitting' | 'paused'
}

/** What ended in one step of the reducer, given the desk before it and after. */
export function endedIn(before: MayorlyState, events: HudEvent[], after: MayorlyState): Missed[] {
  const out: Missed[] = []
  if (before.desk.status !== 'running') return out
  let on = before.desk.block?.kind ?? null
  for (const e of events) {
    if (e.type === 'block') {
      if (on) out.push({ at: e.at, what: on })
      on = e.block.kind
    } else if (e.type === 'sitting-end') {
      out.push({ at: e.at, what: 'sitting' })
    }
  }
  // A block with no end (`timed` in the reducer) stopped by itself: only the desk says so.
  if (!out.length && after.desk.status === 'paused') {
    out.push({ at: Math.max(...after.segments.filter((x) => x.sittingId === after.desk.sittingId).map((x) => x.end ?? 0)), what: 'paused' })
  }
  return out
}

/** What had ended before this launch, on a desk left going with nobody there: read off the log, since nobody was told. */
export function endedSince(s: MayorlyState): Missed[] {
  const d = s.desk
  const away = awaySince(d)
  if (away === null) return []
  // Since the last thing it was told: what an agent switched meanwhile ended nothing.
  const since = Math.max(away, d.device?.at ?? 0)
  const out: Missed[] = s.segments.flatMap((x) => (x.end !== null && x.end > since ? [{ at: x.end, what: x.kind }] : [])).sort((a, b) => a.at - b.at)
  const last = out.at(-1)
  if (last && s.sittings.some((x) => x.endedAt === last.at)) out.push({ at: last.at, what: 'sitting' })
  else if (last && d.status === 'paused') out.splice(0, out.length, { at: last.at, what: 'paused' })
  return out
}

/**
 * Something a person did on a phone, which has the desk from there on. But a line captured there is nobody sitting
 * down at the desk a closed computer left going: a phone never pauses, and its blocks would follow each other all
 * night. It goes on to the end of its block, as it would have over there, and the next one waits for somebody.
 */
export function actOnPhone(state: MayorlyState, action: Action, name: string, ctx: Ctx): { state: MayorlyState; events: HudEvent[] } {
  const left = awaySince(state.desk) !== null && !action.type.startsWith('desk/')
  const events: HudEvent[] = []
  const step = (a: Action) => {
    const r = reduce(state, a, ctx)
    state = r.state
    events.push(...r.events)
  }
  step({ type: 'desk/claim', name })
  const told = toldOf(state)
  step(action)
  if (left && toldOf(state) === told) step({ type: 'desk/leave', at: ctx.now, on: true })
  return { state, events }
}

const ENDED: Record<Missed['what'], string> = { focus: 'Focus ended', rest: 'the rest', leisure: 'Couch time ended', sitting: 'The sitting ended', paused: 'Paused' }

/** The line for somebody coming back: what ended and when, and what waits. Null when nothing did. */
export function awayLine(missed: Missed[], s: MayorlyState, clock: (at: number) => string): string | null {
  const [first, ...rest] = missed
  if (!first) return null
  const last = missed[missed.length - 1]
  const over = last.what === 'sitting'
  // A sitting ends with its last block: one of the two is enough.
  const one = over ? last : first
  let line = `${one.what === 'rest' ? 'Your rest ended' : ENDED[one.what]} at ${clock(one.at)}`
  const then = over ? undefined : rest.find((m) => m.what === 'rest')
  if (then) line += `, ${ENDED.rest} at ${clock(then.at)}`
  const { status, block } = s.desk
  if (over || one.what === 'paused' || !block) return `${line}.`
  if (status === 'running') return `${line}. ${block.kind === 'rest' ? 'Resting now.' : 'Going again.'}`
  return `${line}. ${block.kind === 'rest' ? 'Your rest is waiting.' : 'The next block is waiting.'}`
}
