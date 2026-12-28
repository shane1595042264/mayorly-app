import { dayEdges, dayOfTask, dayPlace, openFlow, todayOf, waitingOf, type Entry, type MayorlyState } from '@core/index'
import { flowCounts, flowGroups, type FlowGroup } from '../shared/flowview'

// The whole flow as the phone shows it, the part with no screen: its sides, what each holds, and where a row
// that was carried to another place, or sent there from a task's sheet, stands afterwards. The groups are the ones
// the deck has (shared/flowview.ts), always in the person's own order.

export type FlowSide = 'all' | 'today' | 'late' | 'later' | 'waiting'
export const FLOW_SIDES: [FlowSide, string][] = [['all', 'All'], ['today', 'Today'], ['late', 'Late'], ['later', 'Later'], ['waiting', 'Waiting']]
/** The sides there is something to turn to in: what waits has one once something does. */
export const sidesOf = (s: MayorlyState, side: FlowSide): [FlowSide, string][] => FLOW_SIDES.filter(([id]) => id !== 'waiting' || side === 'waiting' || waitingOf(s).length > 0)
export const isFlowSide = (x: string | null): x is FlowSide => FLOW_SIDES.some(([id]) => id === x)

/** What stands on one side: today with what is late first and what the calendar planned last, and later day by day. */
export function sideGroups(s: MayorlyState, side: FlowSide, now: number): FlowGroup[] {
  if (side === 'late') return flowGroups(s, 'today', 'yours', '', now).filter((g) => g.key === 'late').map((g) => ({ ...g, title: null }))
  return flowGroups(s, side === 'later' ? 'coming' : side, 'yours', '', now)
}

/** Whether a group stands in the flow's own order, so that its rows can be carried: late ones go by their due, planned ones by the calendar. */
export const inOrder = (g: Pick<FlowGroup, 'key'>): boolean => g.key === 'list' || g.key === 'today' || g.key.startsWith('day:')

/** "23 open, 4 for today, 1 late": what the way in says. The late ones are today's as well, and said apart. */
export function flowSaid(s: MayorlyState, now: number): string {
  const n = flowCounts(s, now)
  const late = todayOf(s, now).late.length
  const today = n.today - late
  return [`${n.all} open`, ...(today ? [`${today} for today`] : []), ...(late ? [`${late} late`] : [])].join(', ')
}

/** A list a task's sheet was opened from: how it is said ("in Home") and whether a task stands in it, asked of the task as it is by then. `ledgerId`: the page of that ledger, whose sections it is moved by. */
export interface Seen { said: string; holds: (e: Entry) => boolean; ledgerId?: string | null }

/** The list a row of a group is seen in; null where that is the whole flow, or one that goes by something else than the flow's order. */
export function seenIn(s: MayorlyState, g: FlowGroup): Seen | null {
  if (!inOrder(g) || g.key === 'list') return null
  const tz = s.settings.calendar.tz
  const at = (e: Entry) => dayPlace(e, Date.now(), dayEdges(Date.now(), tz))
  if (g.key === 'today') return { said: 'for today', holds: (e) => ['today', 'earlier'].includes(at(e)) }
  const day = g.key.slice('day:'.length)
  return { said: 'for that day', holds: (e) => at(e) === 'coming' && dayOfTask(e, Date.now(), tz) === day }
}

/**
 * Where in the flow a task goes to take the place of another one (entry/move): before it on the way up and after it on
 * the way down, as the row under the finger does. Null for one that is not there any more.
 */
export function placeAt(s: MayorlyState, over: string): number | null {
  const i = openFlow(s).findIndex((e) => e.id === over)
  return i < 0 ? null : i
}
