import { againId, cut, dueText, filesChanged, oftenSaid, openFlow, levelSaid, placeSaid, putOff, switchToAction, type Action, type Ctx, type Entry, type EntryPatch, type FileChange, type Id, type MayorlyState, type TrashedEntry, fromText } from '../core/index'
import { eventDid } from './eventform'
import { backFrom, changedIn, type Changed } from './changed'
import { movesTo } from './ordering'
import { deskEnd } from './switchlog'

// Undo of what is done by hand: a task cleared by mistake, forty moved to the wrong ledger, a chore taken off. It goes by
// what each act changed (more.ts, which undoes what was asked for in words), so it puts back only what is still as that
// act left it, whatever came between, and works for every list there is. What the timer does is no part of it (Alt+Q goes
// back there), nor are settings, which have a control each. In memory only: a restart has nothing to undo.

/** What was just done or taken back, for the line that offers the way back. */
export interface UndoNote {
  /** "Cleared Fix the sink", "3 tasks due Fri", "Undone: cleared Fix the sink". */
  says: string
  at: number
  /** Undo, or, of something just taken back, Redo. */
  next: 'undo' | 'redo'
  /** Worth a line of its own: a task gone from the list or moved, not a letter typed into a box. */
  loud: boolean
}

interface Step {
  says: string
  at: number
  loud: boolean
  /** Null where it was pictures and files alone, which are told of by themselves. */
  changed: Changed | null
  files: FileChange[]
  /** Deleted from the trash, for good but for this: `back`, the way back puts it there again. In memory alone, as all of this. */
  binned?: { t: TrashedEntry; back: boolean }[]
  /** Rows moved in the flow, and nothing else: its order before and after. */
  flow?: { was: Id[]; is: Id[] }
  /** Put on the desk by the very act that made it, so it may have been worked on. */
  own: boolean
  /** Typed on into the same box, it is one change. */
  key: string
  /** The state it began from, while it may still go on. */
  before?: MayorlyState
  /** The task it took off the running desk, and what the desk went on to. */
  desk?: { id: Id; to: string | null }
}

export interface UndoShell {
  state(): MayorlyState
  ctx(): Ctx
  act(action: Action): void
  note(n: UndoNote): void
}

const KEPT = 60
/** So soon after the last letter it is the same change. */
const GOES_ON_MS = 4_000
/** And so soon after the last row was moved: a key held down, or the whole flow put into another order, a move at a time. */
const MOVES_ON_MS = 500

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const named = (title: string) => cut(title, 48)

/** What an act was, in a few words with a capital, from what it changed. */
export function didOf(action: Action, c: Changed, s: MayorlyState, now: number): { says: string; loud: boolean } {
  const tz = s.settings.calendar.tz
  // A task goes with its slots and its pins: it is the task that was cleared or deleted, not so many things changed.
  const along = /^entry\/(?:complete|delete|batch|reopen|restore|toLeisure|toChore)$/.test(action.type) && c.things.some((x) => x.list === 'entries') ? ['houseRules', 'supersets', 'events'] : ['houseRules']
  const things = c.things.filter((x) => !along.includes(x.list))
  const one = things.length === 1 ? named(things[0].title) : null
  const kind = (list: string) => (list === 'entries' ? 'task' : list === 'leisure' ? 'couch item' : list === 'chores' ? 'chore' : list === 'events' ? 'event' : 'thing')
  const all = one ?? plural(things.length, things.every((x) => x.list === things[0]?.list) ? kind(things[0]?.list ?? '') : 'thing')
  const patch = action.type === 'entry/update' || action.type === 'entry/batch' ? action.patch : undefined
  const loud = (says: string) => ({ says, loud: true })
  // One of an event that comes back, it and the later ones, or all of them.
  const event = eventDid(action, named(things.find((x) => x.list === 'events')?.title ?? ''), now, tz)
  if (event) return loud(event)
  const heading = sectionDid(action, c, s)
  if (heading) return heading
  const cleared = things.length > 0 && things.every((x) => x.was && x.is && ((x.list === 'entries' && x.is.doneAt) || (x.list === 'leisure' && x.is.archivedAt && x.is.doneAt) || (x.list === 'chores' && x.is.doneAt)))
  // One that comes back: when the next is.
  const again = cleared && things.length === 1 ? s.entries.find((e) => e.doneAt === null && e.createdAt === s.entries.find((x) => x.id === things[0].id)?.doneAt && e.id.startsWith(againId(things[0].id, ''))) : undefined
  if (cleared) return loud(`${things.every((x) => x.list === 'chores') ? 'Done' : 'Cleared'}: ${all}${again?.due ? `. Next: ${dueText(again.due, now, tz).text}` : ''}`)
  if (things.length && things.every((x) => x.is === null)) return loud(`Deleted: ${all}`)
  if (things.length && things.every((x) => x.was && x.is && (x.is.archivedAt || x.is.removedAt))) return loud(`Removed: ${all}`)
  if (action.type === 'entry/batch' && action.to === 'couch') return loud(`To the couch list: ${plural(action.ids.length, 'task')}`)
  if (things.length && things.every((x) => x.was === null)) return { says: `Added: ${all}`, loud: action.type !== 'entry/capture' }
  if (action.type === 'entry/batch' && typeof action.to === 'object') {
    const e = s.entries.find((x) => x.id === action.ids[0])
    return loud(`${all} put off${e?.notBefore && putOff(e, now) ? ` to ${fromText(e.notBefore, now, tz)}` : ''}`)
  }
  if (patch) return patchSays(patch, all, s, now)
  if (!things.length && c.order) return { says: 'Moved in the flow', loud: false }
  if (action.type === 'entry/skip') return loud(`Skipped: ${all}${((e) => (e?.due ? `. Next: ${dueText(e.due, now, tz).text}` : ''))(s.entries.find((x) => x.id === action.id))}`)
  if (action.type === 'entry/reopen' || action.type === 'entry/restore') return loud(`Back on the list: ${all}`)
  return { says: `Changed: ${all}`, loud: false }
}

/** A section made, renamed, moved or taken off. Only the last says so in a line of its own: the others are there to see. */
function sectionDid(a: Action, c: Changed, s: MayorlyState): { says: string; loud: boolean } | null {
  if (a.type !== 'section/add' && a.type !== 'section/rename' && a.type !== 'section/move' && a.type !== 'section/remove') return null
  const l = c.things.find((x) => x.list === 'ledgers')
  const list = (x: typeof l, at: 'was' | 'is') => (x?.[at]?.sections ?? []) as { id: Id; name: string }[]
  const name = named(a.type === 'section/add' ? a.name : (list(l, 'is').find((x) => x.id === a.id) ?? list(l, 'was').find((x) => x.id === a.id))?.name ?? '')
  if (a.type !== 'section/remove') return { says: `${a.type === 'section/add' ? 'New section' : a.type === 'section/rename' ? 'Section renamed' : 'Section moved'}: ${name}`, loud: false }
  const n = c.things.filter((x) => x.list === 'entries' && s.entries.some((e) => e.id === x.id && e.doneAt === null)).length
  return { says: `Section taken off: ${name}${n ? `, its ${n === 1 ? 'task stays' : `${n} tasks stay`} in ${s.ledgers.find((x) => x.id === a.ledgerId)?.name ?? 'the ledger'}` : ''}`, loud: true }
}

function patchSays(p: EntryPatch, what: string, s: MayorlyState, now: number): { says: string; loud: boolean } {
  const tz = s.settings.calendar.tz
  const section = p.sectionId ? s.ledgers.flatMap((l) => l.sections ?? []).find((x) => x.id === p.sectionId)?.name : undefined
  if (p.ledgerId !== undefined) return { says: `${what} to ${[s.ledgers.find((l) => l.id === p.ledgerId)?.name ?? 'the tray', section].filter(Boolean).join(', ')}`, loud: true }
  if (p.sectionId !== undefined) return { says: section ? `${what} under ${section}` : `${what}: no section`, loud: true }
  if (p.due !== undefined) return { says: p.due ? `${what} due ${dueText(p.due, now, tz).text.replace(/^late, since /, '')}` : `${what}: no due day`, loud: true }
  if (p.repeat !== undefined) return { says: `${what} ${p.repeat ? `comes back ${oftenSaid(p.repeat)}` : 'comes once'}`, loud: true }
  if (p.rush !== undefined) return { says: p.rush ? `${what} up next` : `${what} no longer up next`, loud: true }
  if (p.level !== undefined) return { says: `${what}: ${levelSaid(p.level)}`, loud: true }
  if (p.wait !== undefined) return { says: p.wait ? `${what}: ${p.wait.kind === 'someday' ? 'someday' : 'waiting'}` : `${what} back in the flow`, loud: true }
  if (p.tags !== undefined) return { says: p.tags.length ? `${what}: ${p.tags.map((t) => `#${t}`).join(' ')}` : `${what}: no tags`, loud: true }
  if (p.offCalendar !== undefined) return { says: `${what} ${p.offCalendar ? 'off' : 'on'} the calendar`, loud: true }
  if (p.alarm !== undefined) return { says: `${what}: ${p.alarm ? 'rings as an alarm' : 'no alarm'}`, loud: true }
  if (p.place !== undefined) return { says: `${what}: ${p.place ? `rings ${placeSaid(p.place)}` : 'rings at no place'}`, loud: true }
  if (p.title !== undefined) return { says: `Renamed: ${what}`, loud: false }
  if (p.estimateMin !== undefined) return { says: `${what}: ${p.estimateMin ? `${p.estimateMin} min` : 'no estimate'}`, loud: false }
  return { says: `Changed: ${what}`, loud: false }
}

/** What was done to the pictures and files on tasks, in a few words. */
export function filesDid(files: FileChange[]): { says: string; loud: boolean } {
  const f = files[0]
  const one = files.length === 1
  const on = files.every((x) => x.task === f.task) ? ` on ${named(f.title)}` : ''
  if (files.every((x) => x.did === 'named')) return { says: `Renamed: ${one ? named(f.file.name) : plural(files.length, 'file')}`, loud: false }
  const what = one ? named(f.file.name) : plural(files.length, 'file')
  return { says: files.every((x) => x.did === 'on') ? `Added: ${what}${on}` : files.every((x) => x.did === 'off') ? `Taken off: ${what}` : `Changed: files${on}`, loud: true }
}
/** The way back from each of them, of those that are still as they were left. */
function filesBackFrom(files: FileChange[], s: MayorlyState): Action[] {
  return [...files].reverse().flatMap((f): Action[] => {
    const at = s.entries.find((x) => x.id === f.task) ?? s.leisure.find((x) => x.id === f.task)
    const has = at?.files?.find((x) => x.id === f.file.id)
    if (f.did === 'off') return at && !has ? [{ type: 'task/file-add', id: f.task, file: f.file, to: f.at }] : []
    if (!has) return []
    return f.did === 'on' ? [{ type: 'task/file-remove', id: f.task, fileId: f.file.id }] : has.name === f.file.name ? [{ type: 'task/file-rename', id: f.task, fileId: f.file.id, name: f.was! }] : []
  })
}

/** One deleted for good was in the trash already: what it is goes along here, since nothing in the state has it any more. */
const binnedSays = (list: { t: TrashedEntry }[]) => `Deleted for good: ${list.length === 1 ? named(list[0].t.title) : plural(list.length, 'task')}`

const flowOf = (s: MayorlyState) => openFlow(s).map((e) => e.id)
/** What was moved in the flow between these two, if anything. */
const flowMoved = (before: MayorlyState, after: MayorlyState): Step['flow'] => {
  const [was, is] = [flowOf(before), flowOf(after)]
  return was.length === is.length && was.some((id, i) => is[i] !== id) ? { was, is } : undefined
}
const movedSays = ({ was, is }: NonNullable<Step['flow']>) => ((n) => ({ says: n > 1 ? `Moved ${n} tasks in the flow` : 'Moved in the flow', loud: n > 1 }))(movesTo(was, is).length)
/** The moves back, of those that are open still; none where somebody has put them into yet another order since. What is new since stays where it stands. */
function flowBack({ was, is }: NonNullable<Step['flow']>, s: MayorlyState): Action[] {
  const flow = flowOf(s)
  const [now, then] = [new Set(flow), new Set(is)]
  const left = is.filter((id) => now.has(id))
  if (flow.filter((id) => then.has(id)).some((id, i) => left[i] !== id)) return []
  const want = was.filter((id) => now.has(id))
  let n = 0
  return movesTo(flow, flow.map((id) => (then.has(id) ? want[n++] : id))).map((m) => ({ type: 'entry/move', ...m }))
}

/** What these acts are is no change of a list: the timer, a setting, what another device sent, the planner. */
const NOT_OURS = /^(?:desk|settings|sync|schedule|birthdays|voice)\/|^(?:chore\/another|chore\/later|calendar\/external|trash\/empty|market\/(?:buy|undo)|entry\/(?:file|confirm|watch))$/
/** Of what is new only what a person wrote counts as changed since: the clerk files it a moment later. */
const WRITTEN = ['title', 'notes', 'doneAt', 'subtasks', 'archivedAt', 'removedAt']

export function makeUndo(shell: UndoShell) {
  const done: Step[] = []
  const undone: Step[] = []
  /** Acts of one moment are one: "both of them", said in a sentence, or a line and the ledger made for it. */
  let open: { before: MayorlyState; first: Action; many: boolean; binned: Id[]; moves: boolean } | null = null
  let quiet = false

  const close = () => {
    const o = open
    open = null
    if (!o) return
    const after = shell.state()
    const { now } = shell.ctx()
    const last = done.at(-1)
    const key = keyOf(o.first)
    const goesOn = (!o.many || o.moves) && key !== '' && last?.key === key && last.before && now - last.at < (o.moves ? MOVES_ON_MS : GOES_ON_MS)
    const before = goesOn ? last!.before! : o.before
    const all = changedIn(before, after, now)
    if (all) delete all.settings
    // Rows moved, and nothing but that: the order alone, however long the flow is.
    const flow = o.moves && !all?.things.length ? flowMoved(before, after) : undefined
    const c = !flow && all && (all.things.length || all.order || all.marks) ? all : null
    const files = filesChanged(before, after)
    // One key does it, with no question before it, so it can be taken back like any other. Emptying the trash asks first, and is for good.
    const binned = before.trash.filter((t) => o.binned.includes(t.id) && !after.trash.some((x) => x.id === t.id) && !after.entries.some((x) => x.id === t.id)).map((t) => ({ t, back: true }))
    if (!c && !files.length && !binned.length && !flow) {
      if (goesOn) done.pop()
      return
    }
    for (const x of c?.things ?? []) if (!x.was && x.is) x.is = Object.fromEntries(Object.entries(x.is).filter(([k]) => WRITTEN.includes(k)))
    const { says, loud } = flow ? movedSays(flow) : binned.length && !c ? { says: binnedSays(binned), loud: true } : !c ? filesDid(files) : o.many ? { says: `Changed: ${c.things.length === 1 ? named(c.things[0].title) : plural(c.things.length, 'thing')}`, loud: true } : didOf(o.first, c, after, now)
    const was = o.before.desk
    const id = was.status === 'running' ? was.block?.entryId ?? was.block?.leisureId ?? null : null
    const step: Step = {
      says, loud, at: now, changed: c, files, ...(binned.length ? { binned } : {}), ...(flow ? { flow } : {}), key, before, own: 'start' in o.first && !!o.first.start,
      ...(id && after.desk.status === 'running' && deskEnd(after)?.key !== deskEnd(o.before)?.key ? { desk: { id, to: deskEnd(after)?.key ?? null } } : {}),
    }
    if (goesOn) done.pop()
    // Only the newest can go on, and a whole state is much to hold.
    if (last) delete last.before
    done.push(step)
    done.splice(0, done.length - KEPT)
    undone.length = 0
    shell.note({ says, at: now, next: 'undo', loud })
  }

  const go = (from: Step[], to: Step[], redo: boolean): string => {
    if (open) close()
    const step = from.pop()
    if (!step) return redo ? 'Nothing to do again' : 'Nothing to undo'
    const before = shell.state()
    const { actions, kept } = step.changed ? backFrom(step.changed, before, shell.ctx(), step.own) : { actions: [], kept: [] }
    quiet = true
    try {
      for (const a of actions) shell.act(a)
      if (step.flow) for (const a of flowBack(step.flow, before)) shell.act(a)
      for (const a of filesBackFrom(step.files, shell.state())) shell.act(a)
      for (const { t, back } of step.binned ?? []) shell.act({ type: 'trash/drop', id: t.id, ...(back ? { back: t } : {}) })
      // It was taken off the running desk by this, and the desk is still on what came after it: back to it, the clock where it is.
      const s = shell.state()
      const e = step.desk && !redo && s.desk.status === 'running' && deskEnd(s)?.key === step.desk.to ? found(s, step.desk.id) : null
      const back = e && switchToAction(s, e)
      if (back) shell.act(back)
    } finally { quiet = false }
    const after = shell.state()
    const now = shell.ctx().now
    const c = changedIn(before, after, now)
    if (c) delete c.settings
    const files = filesChanged(before, after)
    const binned = (step.binned ?? []).filter(({ t }) => before.trash.some((x) => x.id === t.id) !== after.trash.some((x) => x.id === t.id)).map((x) => ({ ...x, back: !x.back }))
    const flow = step.flow && flowMoved(before, after)
    const any = c || files.length > 0 || binned.length > 0 || !!flow
    const what = step.says.replace(/^([A-Z][a-z ]+): /, (_, did: string) => `${did.toLowerCase()} `).replace(/^Moved /, 'moved ')
    const says = !any ? `Changed since, so it stays: ${what}` : `${redo ? 'Done again' : 'Undone'}: ${what}${kept.length ? `. Stays: ${kept.slice(0, 2).join(', ')}` : ''}`
    if (any) to.push({ says: step.says, loud: step.loud, at: now, changed: flow ? null : c, files, ...(binned.length ? { binned } : {}), ...(flow ? { flow } : {}), own: false, key: '' })
    shell.note({ says, at: now, next: redo ? 'undo' : 'redo', loud: true })
    return says
  }

  return {
    /** Somebody did this here, and it is done. */
    acted(action: Action, before: MayorlyState) {
      if (quiet || NOT_OURS.test(action.type) || shell.state() === before) return
      const binned = action.type === 'trash/drop' ? [action.id] : []
      if (open) {
        // Dropped under a heading, or into another ledger, and at a place there: one act, called by the first half of it.
        const { first } = open
        if (action.type === 'entry/move' && first.type === 'entry/batch' && first.patch && first.ids.length === 1 && first.ids[0] === action.id) return
        open.moves &&= action.type === 'entry/move'
        // Several of them out of the trash at once are one act still.
        open.many ||= !binned.length || !open.binned.length
        return void open.binned.push(...binned)
      }
      open = { before, first: action, many: false, binned, moves: action.type === 'entry/move' }
      queueMicrotask(close)
    },
    undo: () => go(done, undone, false),
    redo: () => go(undone, done, true),
    /** What undo would take back now. */
    next: (): string | null => done.at(-1)?.says ?? null,
  }
}

/** The box somebody is typing in, for acts that come letter by letter; or the flow, for a row that is moved step by step. */
function keyOf(a: Action): string {
  if (a.type === 'entry/update') return `${a.id} ${Object.keys(a.patch).sort().join()}`
  if (a.type === 'entry/note') return `${a.id} note`
  if (a.type === 'entry/subtask-edit') return `${a.id} ${a.subId}`
  if (a.type === 'entry/move') return 'order'
  return ''
}

const found = (s: MayorlyState, id: Id) => {
  const entry = s.entries.find((e: Entry) => e.id === id && e.doneAt === null)
  if (entry) return { kind: 'entry' as const, entry }
  const item = s.leisure.find((x) => x.id === id && x.archivedAt === null)
  return item ? { kind: 'leisure' as const, item } : null
}
