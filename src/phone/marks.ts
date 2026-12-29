import { useSyncExternalStore } from 'react'
import { BATCH_MAX, levelSaid, onDeskId, switchToAction, type Action, type Id, type Level, type MayorlyState } from '@core/index'
import { dayKey, startOfDayIn } from '../shared/windows'
import { backFrom, changedIn } from '../shared/changed'
import { deskEnd } from '../shared/switchlog'
import { DAY } from './calendar'
import { act, actAll, current, deviceId } from './store'
import { dayWord } from './tasks'
import { showToast } from './toast'

// Many tasks at once: Select in a list's head, a tap on each that is meant, and what is to be done to them all at the
// foot of the screen (ui/MarkBar.tsx). Holding a row carries it and a swipe is one task's, as ever; both are let be while
// rows are marked. The part with no screen: what is marked, the one act it comes to, and the way back from it.

let marked: ReadonlySet<Id> | null = null
/** What the list on the screen has, in its order: nothing else can be marked, so nothing out of sight is ever changed. */
let shown: readonly Id[] = []
/** Whose list that is: a page still sliding away takes nothing from the one that came after it. */
let owner: object | null = null
const subs = new Set<() => void>()
function set(to: ReadonlySet<Id> | null) {
  marked = to
  subs.forEach((f) => f())
}

/** What is marked, in no order; null while nobody is marking. */
export const marking = () => marked !== null
export const useMarks = (): ReadonlySet<Id> | null => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => marked)
/** Marked ones in the order they stand, which is the order they are done in. */
export const markedOnes = (): Id[] => shown.filter((id) => marked?.has(id))
export const startMarks = () => set(new Set())
export const stopMarks = () => { if (marked) set(null) }
export function toggleMark(id: Id) {
  if (!marked) return
  const to = new Set(marked)
  if (!to.delete(id)) to.add(id)
  set(to)
}
export const allMarked = (): boolean => shown.length > 0 && marked?.size === shown.length
/** All of the list, or none of it once it has all. */
export const markAll = () => set(new Set(allMarked() ? [] : shown))
/** The list on the screen has these now. One that left it (another side, a sync) is let go of. */
export function showMarkable(list: object, ids: readonly Id[]) {
  if (owner !== list) stopMarks()
  owner = list
  shown = ids
  if (!marked) return
  const to = ids.filter((id) => marked!.has(id))
  if (to.length !== marked.size) set(new Set(to))
}
/** The list is gone, and with it what was marked in it. */
export function hideMarkable(list: object) {
  if (owner !== list) return
  owner = null
  shown = []
  stopMarks()
}

/** What the bar does to them. A day is any moment of it. */
export type ToAll = { to: 'clear' | 'delete' | 'couch' } | { day: number } | { ledgerId: Id | null } | { rush: boolean } | { level: Level | null }

/** The one act it is: the plan is made again once, the account is written once, and one Undo has all of it. */
export function batchOf(ids: Id[], what: ToAll, tz: string): Action {
  if ('to' in what) return { type: 'entry/batch', ids, to: what.to }
  if ('day' in what) return { type: 'entry/batch', ids, to: { day: dayKey(startOfDayIn(what.day, tz) + DAY / 2, tz) } }
  return { type: 'entry/batch', ids, patch: what }
}

/** "3 tasks", in what is said of them. */
export const tasksSaid = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`
export function saidOf(n: number, what: ToAll, s: MayorlyState, now: number): string {
  const all = tasksSaid(n)
  if ('to' in what) return what.to === 'clear' ? `Cleared ${all}` : what.to === 'delete' ? `Deleted ${all}` : `${all} moved to the couch list`
  if ('ledgerId' in what) return `${all} moved to ${s.ledgers.find((l) => l.id === what.ledgerId)?.name ?? 'the tray'}`
  if ('rush' in what) return what.rush ? `${all} up next` : `${all} no longer up next`
  if ('level' in what) return `${all} with ${levelSaid(what.level)}`
  const tz = s.settings.calendar.tz
  return `${all} for ${dayWord(startOfDayIn(what.day, tz), startOfDayIn(now, tz), tz)}`
}

/** Longer than for one: it is read before it is taken back. */
const UNDO_MS = 8_000

/** Does it to all that is marked, lets go of them, and says so with an Undo that puts back exactly what is still as this left it. */
export function doToMarked(what: ToAll) {
  const ids = markedOnes().slice(0, BATCH_MAX)
  if (!ids.length) return
  const before = current()
  act(batchOf(ids, what, before.settings.calendar.tz))
  const after = current()
  const changed = changedIn(before, after, Date.now())
  stopMarks()
  // They were so already, or are on the desk and cannot go where they were sent.
  if (!changed) return showToast('Nothing to change')
  const n = changed.things.filter((x) => x.list === 'entries' && ids.includes(x.id)).length || ids.length
  // What was on the running desk goes back onto it, as with one that was cleared alone.
  const desk = before.desk.status !== 'idle' && before.desk.block?.kind !== 'rest' && deskEnd(after)?.key !== deskEnd(before)?.key ? onDeskId(before) : null
  const went = deskEnd(after)?.key
  const back = () => backFrom(changed, current(), { now: Date.now(), newId: () => crypto.randomUUID(), random: Math.random, device: deviceId() })
  showToast(saidOf(n, what, after, Date.now()), {
    ms: UNDO_MS,
    undo: () => {
      actAll(back().actions)
      const s = current()
      const entry = desk && ids.includes(desk) && deskEnd(s)?.key === went ? s.entries.find((e) => e.id === desk && e.doneAt === null) : undefined
      const a = entry && switchToAction(s, { kind: 'entry', entry })
      if (a) act(a)
    },
    still: () => back().actions.length > 0,
  })
}
