import { useSyncExternalStore } from 'react'
import { againId, choresOf, dueText, onDeskId, openFlow, startAction, type Action } from '@core/index'
import { filedText, movedBack } from '../shared/chores'
import { announce } from './feel'
import type { Seen } from './flowlist'
import { act, actAll, current } from './store'
import { isPutOff, newLines, takenBack, taskById, tomorrowOf } from './tasks'
import { showToast } from './toast'

// What can be done to a task from wherever it shows: its sheet, its row in a ledger, the Desk, the calendar.
// Each act says what happened in a toast with the name of the thing, and Undo puts back exactly that.

/** The task whose sheet is up (ui/Task.tsx, drawn once by App), and the list it was opened from; each opening is a new sheet, as with useOpen. */
let open: { id: string; n: number; seen: Seen | null } | null = null
let opened = 0
const subs = new Set<() => void>()
const set = (to: typeof open) => {
  open = to
  subs.forEach((f) => f())
}
export const openTask = (id: string, seen: Seen | null = null) => set({ id, n: ++opened, seen })
export const closeTask = () => set(null)
export const useOpenTask = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => open)

/** The Calendar tab at a day, asked for from outside the page (rings.ts). App says how; what is asked before it is up waits. */
let turn: ((t: number) => void) | null = null
let waits: number | null = null
export const onShowCalendar = (f: (t: number) => void) => {
  turn = f
  if (waits !== null) f(waits)
  waits = null
  return () => void (turn = null)
}
export const showCalendar = (t: number) => (turn ? turn(t) : void (waits = t))

const titleOf = (id: string) => taskById(current(), id)?.it.title ?? ''
const openEntry = (id: string) => current().entries.find((e) => e.id === id && e.doneAt === null) ?? null

/** Start now, or sit down: as a pick anywhere else, so a task the desk came from has its clock back. */
export function startTask(id: string) {
  const s = current()
  const t = taskById(s, id)
  if (!t) return
  const a = startAction(s, t.kind === 'entry' ? { kind: 'entry', entry: t.it } : { kind: 'leisure', item: t.it })
  // The desk is running it already: the tap still takes you to it.
  if (!a) return announce('start')
  act(a)
  // A resume or the end of a rest is not a pick, so it says start itself: the timer comes forward.
  if (a.type === 'desk/resume' || a.type === 'desk/skipRest') announce('start')
}

/** On the desk, and not only behind a rest: clearing it moves the desk on, and Undo puts it back there. */
const timed = (id: string) => {
  const s = current()
  return s.desk.status !== 'idle' && s.desk.block?.kind !== 'rest' && onDeskId(s) === id
}

/** Done with it. Undo opens it again in its old place, and on the desk where it was there, on the same block. */
export function clearTask(id: string) {
  const s = current()
  const t = taskById(s, id)
  if (!t || (t.kind === 'entry' ? t.it.doneAt !== null : t.it.archivedAt !== null)) return
  const { title } = t.it
  const onDesk = timed(id)
  if (t.kind === 'couch') {
    act({ type: 'leisure/clear', id })
    return showToast(`Cleared ${title}`, {
      name: title,
      undo: () => {
        act({ type: 'leisure/restore', id })
        if (onDesk) act({ type: 'desk/select', leisureId: id })
      },
      still: () => current().leisure.some((x) => x.id === id && x.archivedAt !== null),
    })
  }
  const place = openFlow(s).findIndex((x) => x.id === id)
  const { ledgerId } = t.it
  act({ type: 'entry/complete', id })
  const next = t.it.repeat ? current().entries.find((x) => x.doneAt === null && x.id.startsWith(againId(id, ''))) : undefined
  showToast(`Cleared ${title}${next?.due ? `, next ${dueText(next.due, Date.now(), s.settings.calendar.tz).text}` : ''}`, {
    name: title,
    undo: () => {
      actAll([{ type: 'entry/reopen', id }, { type: 'entry/move', id, toIndex: place }])
      if (onDesk) act({ type: 'desk/select', entryId: id, ledgerId })
    },
    still: () => current().entries.some((x) => x.id === id && x.doneAt !== null),
  })
}

/** One that comes back, not this time. */
export function skipTask(id: string) {
  const e = openEntry(id)
  if (!e?.repeat) return
  const { due, notBefore, remindAt, title } = e
  act({ type: 'entry/skip', id })
  const is = openEntry(id)
  if (!is?.due) return
  const to = is.due
  showToast(`Skipped ${title}, next ${dueText(to, Date.now(), current().settings.calendar.tz).text}`, {
    name: title,
    undo: () => act({ type: 'entry/update', id, patch: { due: due ?? null, notBefore: notBefore ?? null, remindAt: remindAt ?? null } }),
    still: () => openEntry(id)?.due === to,
  })
}

/** Into the trash, or off the couch list. */
export function deleteTask(id: string) {
  const s = current()
  const t = taskById(s, id)
  if (!t) return
  const { title } = t.it
  if (t.kind === 'couch') {
    act({ type: 'leisure/delete', id })
    return showToast(`Took ${title} off the couch list`, { name: title, undo: () => act({ type: 'leisure/restore', id }), still: () => current().leisure.some((x) => x.id === id && x.archivedAt !== null) })
  }
  // One that was cleared has no place in the flow to go back to.
  const place = openFlow(s).findIndex((x) => x.id === id)
  act({ type: 'entry/delete', id })
  showToast(`Deleted ${title}`, {
    name: title,
    undo: () => actAll([{ type: 'entry/restore', id }, ...(place < 0 ? [] : [{ type: 'entry/move', id, toIndex: place } as const])]),
    still: () => current().trash.some((x) => x.id === id),
  })
}

/** Cleared after all not done: open again, where it stood in the flow. Undo clears it again, and nothing is paid twice for it. */
export function reopenTask(id: string) {
  const t = taskById(current(), id)
  if (!t) return
  const { title } = t.it
  if (t.kind === 'couch') {
    if (t.it.archivedAt === null) return
    const cleared = !!t.it.doneAt
    act({ type: 'leisure/restore', id })
    return showToast(`${title} is back on the couch list`, {
      name: title,
      undo: () => act({ type: cleared ? 'leisure/clear' : 'leisure/delete', id }),
      still: () => current().leisure.some((x) => x.id === id && x.archivedAt === null),
    })
  }
  if (t.it.doneAt === null) return
  act({ type: 'entry/reopen', id })
  showToast(`${title} is open again`, { name: title, undo: () => act({ type: 'entry/complete', id }), still: () => openEntry(id) !== null })
}

/** Out of the trash, to where it was: open in its old place in the flow, or among the cleared ones. */
export function restoreTask(id: string) {
  const s = current()
  const e = s.trash.find((x) => x.id === id)
  if (!e) return
  act({ type: 'entry/restore', id })
  const is = current().entries.find((x) => x.id === id)
  if (!is) return
  const where = current().ledgers.find((l) => l.id === is.ledgerId)?.name
  showToast(`${e.title} is back ${is.doneAt !== null ? 'among the cleared' : where ? `in ${where}` : 'in the tray'}`, {
    name: e.title,
    undo: () => act({ type: 'entry/delete', id }),
    still: () => current().entries.some((x) => x.id === id),
  })
}

/** Off the calendar until tomorrow, its due along with it where that came sooner; or, put off already, back to today. */
export function putOff(id: string) {
  const e = openEntry(id)
  if (!e) return
  const s = current()
  if (isPutOff(e, Date.now())) {
    const was = e.notBefore ?? null
    act({ type: 'entry/update', id, patch: { notBefore: null } })
    return showToast(`${e.title} can start today`, { name: e.title, undo: () => act({ type: 'entry/update', id, patch: { notBefore: was } }), still: () => { const x = openEntry(id); return !!x && x.notBefore == null } })
  }
  const { patch, back, dueToo } = tomorrowOf(e, Date.now(), s.settings.calendar.tz)
  act({ type: 'entry/update', id, patch })
  showToast(`${e.title} is off until tomorrow${dueToo ? ', and due then' : ''}`, {
    name: e.title,
    undo: () => act({ type: 'entry/update', id, patch: back }),
    still: () => openEntry(id)?.notBefore === patch.notBefore,
  })
}

/** A task that is a chore: onto the chore list, which rests ask from. */
export function toChores(id: string) {
  const was = current()
  act({ type: 'entry/toChore', id })
  const c = choresOf(current()).find((x) => !choresOf(was).some((y) => y.id === x.id))
  if (!c) return
  const back = movedBack(was, current())
  showToast(`${c.title} ${filedText(c)}.`, { name: c.title, undo: () => actAll(back), still: () => choresOf(current()).some((x) => x.id === c.id) })
}

/** A task that is entertainment: onto the couch list, with its notes, its checklist and its rules. */
export function toCouch(id: string) {
  const was = current()
  const title = titleOf(id)
  const onDesk = onDeskId(was) === id && was.desk.status !== 'idle'
  act({ type: 'entry/toLeisure', id, start: onDesk, log: `couch '${title.length > 40 ? `${title.slice(0, 39)}…` : title}': moved by hand` })
  const made = current().leisure.find((x) => !was.leisure.some((y) => y.id === x.id))
  if (!made) return
  // From the desk the clock went along with it, and there is no taking that back.
  const back: Action[] = [{ type: 'leisure/delete', id: made.id }, { type: 'entry/restore', id }]
  showToast(`${title} is on the couch list`, onDesk ? { name: title } : { name: title, undo: () => actAll(back), still: () => current().leisure.some((x) => x.id === made.id && x.archivedAt === null) })
}

/** How long a list just added can be taken back, and how long the clerk leaves its lines alone. */
export const LIST_UNDO_MS = 7000

/**
 * A pasted list as so many tasks, each filed as a line typed by itself would be with nobody to read it: by its first
 * word, else in the tray, where the clerk finds them all at once later (Capture). Lines on the list already stay off.
 */
export function addList(text: string): number {
  const was = current()
  const lines = newLines(was, text)
  if (lines.length === 0) return 0
  actAll(lines.map((line) => ({ type: 'entry/capture', text: line })))
  const made = takenBack(was, current())
  if (made.length === 0) return 0
  const there = () => { const s = current(); return made.filter((a) => (a.type === 'entry/delete' ? s.entries.some((e) => e.id === a.id && e.doneAt === null) : a.type === 'leisure/delete' ? s.leisure.some((x) => x.id === a.id && x.archivedAt === null) : a.type === 'chore/remove' && choresOf(s).some((c) => c.id === a.id))) }
  const words = made.length === 1 ? '1 task' : `${made.length} tasks`
  showToast(`Added ${words}`, { ms: LIST_UNDO_MS, undo: () => actAll(there()), still: () => there().length > 0 })
  return made.length
}
