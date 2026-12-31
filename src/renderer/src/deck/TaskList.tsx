import { memo, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { Alarm, ArrowBendUpRight, Bell, CalendarBlank, Check, CookingPot, Copy, CopySimple, Flag, Hash, HourglassMedium, Lightning, ListChecks, Note, Paperclip, Play, Repeat, Robot, Trash, X } from '@phosphor-icons/react'
import {
  RECIPE_CAP,
  choresOf, entrySpentMs, entryTomatoes, filledNames, levelSaid, levelText, nextLevel, oftenSaid, putOff, ringOfTask, ringSaid, saidLike, sectionsOf, span, tomorrowIn, usualLength, waitSaid, type Action, type Entry, type EntryPatch, type Id, type MayorlyState,
} from '@core/index'
import { everOn } from '@core/logindex'
import { bridge } from '../bridge'
import { tasksMarkdown } from '../../../shared/export'
import { isEnter } from '../../../shared/ime'
import { linksIn } from '../../../shared/links'
import { say } from '../lib/a11y'
import type { Drop } from '../lib/Drops'
import { FilePop } from '../lib/FilePop'
import { Grip } from '../lib/Grip'
import { sameFields, useHeld } from '../lib/held'
import { fileTo } from '../lib/filing'
import { cycleLedger, reveal, useListKeys, type ListKey } from '../lib/listkeys'
import { actionFor, keymapOpen, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { field, lettered } from '../lib/letters'
import { holdMarks, useEscape } from '../lib/marks'
import { NumberBox } from '../lib/NumberBox'
import { noteOrigin } from '../lib/origin'
import { ledgerVars } from '../lib/themes'
import { tip } from '../lib/tips'
import { useLeave } from '../lib/useLeave'
import { current, dispatch } from '../store'
import { CueCount, CueToggle, Cues } from './Cues'
import { DueChip, DuePop, OftenField, OftenPop, WhenField } from './DueBox'
import { Linked, openLink } from '../lib/Linked'
import { FactChips, LevelField, SectionField, TagsField, TagsPop, WaitField, WaitPop, PlaceField } from './FactBoxes'
import { ByChip, TalkOf } from './ShareLedger'
import { LedgerOptions, LedgerSelect, placeOfOption } from './LedgerSelect'
import { NotesAndSteps } from '../hud/Drawer'
import { hotkeyLabel } from '../lib/keys'
import { RecipeForm } from './RecipeForm'
import { Tomatoes } from './Tomatoes'

// A list of tasks, wherever one stands: the flow, a ledger, a day. One row, one set of keys, and one way to change many
// at once (MAYOR-139): v or a click on its number marks a row, Shift with the arrows or a click marks on from there, and
// from then on every key and the strip at the foot act on all that is marked. Each act is one step, and one Undo.

export interface TaskList {
  s: MayorlyState
  ids: Id[]
  sel: Id | null
  marks: ReadonlySet<Id>
  open: Id | null
  rename: { id: Id; n: number }
  due: Id | 'marks' | null
  setDue: (id: Id | 'marks' | null) => void
  /** Whose box for how often it comes back is up. */
  often: Id | 'marks' | null
  setOften: (id: Id | 'marks' | null) => void
  /** Whose tags are being typed, and whose wait. */
  tags: Id | 'marks' | null
  setTags: (id: Id | 'marks' | null) => void
  wait: Id | 'marks' | null
  setWait: (id: Id | 'marks' | null) => void
  /** Whose ledger is being picked from the list of them. */
  file: Id | 'marks' | null
  setFile: (id: Id | 'marks' | null) => void
  /** A press on a tag shows only what has it, where the list can. */
  onTag?: (tag: string) => void
  toggleOpen: (id: Id) => void
  toggleMark: (id: Id) => void
  /** The row the keys are on. */
  pick: (id: Id) => void
  unmark: () => void
  /** A press on a row that is on no control of it: picked, marked with Cmd or Ctrl, marked on to it with Shift. */
  press: (e: ReactMouseEvent, id: Id) => void
  /** What a key or a button of the strip acts on. */
  targets: Id[]
  /** What is marked, else all of the list, as text on the clipboard; and whether that was just done. */
  copy: () => void
  copied: boolean
  /** The same on paper, where the list can. */
  print?: () => void
  /** All that the row of a task shows beside the task itself, in one line: the same line is the same row (`DragRow`, `PlainRow`). */
  look: (e: Entry, live: boolean, now: number) => string
}

/**
 * `more`: what this list does with a key itself; false for one it leaves to every list of tasks. `paper`: prints it, or only
 * these of it. `rows`: all that the keys go over, where there is more in the list than its tasks: the headings of a ledger.
 * `all`: its tasks where not every one of them shows, so that a copy or a print leaves nothing out.
 */
export function useTaskList(s: MayorlyState, ids: Id[], more: (k: ListKey) => boolean | void, enabled = true, onTag?: (tag: string) => void, paper?: (only: Id[] | null) => void, { rows = ids, all = ids }: { rows?: Id[]; all?: Id[] } = {}): TaskList {
  const [marked, setMarked] = useState<ReadonlySet<Id>>(new Set())
  const [open, setOpen] = useState<Id | null>(null)
  const [rename, setRename] = useState({ id: '', n: 0 })
  const [due, setDue] = useState<Id | 'marks' | null>(null)
  const [often, setOften] = useState<Id | 'marks' | null>(null)
  const [tags, setTags] = useState<Id | 'marks' | null>(null)
  const [wait, setWait] = useState<Id | 'marks' | null>(null)
  const [file, setFile] = useState<Id | 'marks' | null>(null)
  // What is gone from the list is no longer marked.
  const marks = useMemo(() => (ids.every((id) => !marked.has(id)) ? new Set<Id>() : new Set(ids.filter((id) => marked.has(id)))), [ids.join(), marked])
  const now = useRef({ marks, ids, rows, all })
  now.current = { marks, ids, rows, all }
  const byId = (id: Id) => s.entries.find((e) => e.id === id)
  const many = ids.filter((id) => marks.has(id))
  const mark = (on: Id[], off = false) => setMarked((m) => { const next = new Set(m); for (const id of on) off ? next.delete(id) : next.add(id); return next })

  const [copied, setCopied] = useState(false)
  const copy = () => {
    const { ids: list, marks, all } = now.current
    const only = marks.size ? list.filter((x) => marks.has(x)) : all
    if (!only.length) return
    void navigator.clipboard.writeText(tasksMarkdown(s, { only, days: false })).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
      say(only.length === 1 ? 'Copied one task as text' : `Copied ${only.length} tasks as text`)
    }, () => {})
  }

  const print = paper && (() => {
    const { ids: list, marks, all } = now.current
    if (all.length) paper(marks.size ? list.filter((x) => marks.has(x)) : null)
  })

  const { sel, setSel } = useListKeys(rows, (k) => {
    if (more(k) !== false) return true
    const { action, id, index } = k
    const list = now.current.ids
    const { marks, rows } = now.current
    const to = marks.size ? list.filter((x) => marks.has(x)) : id ? [id] : []
    const e = byId(to[0] ?? '')
    if (action === 'list.restore') { void bridge.undo(); return true }
    if (action === 'list.print') { print?.(); return !!print }
    if (action === 'list.markAll') { marks.size === list.length ? setMarked(new Set()) : mark(list); return list.length > 0 }
    if (action === 'list.markDown' || action === 'list.markUp') {
      // A heading on the way is gone over: there is nothing on it to change along with the others.
      const by = action === 'list.markDown' ? 1 : -1
      let to = index < 0 ? 0 : index + by
      while (rows[to] && !list.includes(rows[to])) to += by
      const next = rows[to] ?? (id && list.includes(id) ? id : null)
      if (!next) return false
      // Back over what was just marked lets go of it.
      if (id && marks.has(next) && marks.has(id) && next !== id) mark([id], true)
      else mark(id && list.includes(id) ? [id, next] : [next])
      setSel(next)
      return true
    }
    if (!e) return false
    const patch = (p: EntryPatch) => change(to, p)
    if (action === 'list.go') dispatch({ type: 'desk/deploy', mode: 'pomodoro', entryId: id ?? e.id })
    else if (action === 'list.mark') { if (id && list.includes(id)) mark([id], marks.has(id)); else return false }
    else if (action === 'list.clear') {
      if (to.length === 1) noteOrigin(document.querySelector(`[data-row="${CSS.escape(e.id)}"] [aria-label^="Clear"]`))
      done(to, 'clear')
    } else if (action === 'list.delete') done(to, 'delete')
    else if (action === 'list.rename') { if (id) setRename((r) => ({ id, n: r.n + 1 })) }
    else if (action === 'list.cues') { if (id) setOpen((o) => (o === id ? null : id)) }
    else if (action === 'list.ledgerNext' || action === 'list.ledgerPrev') patch({ ledgerId: cycleLedger(s, e.ledgerId, action === 'list.ledgerNext' ? 1 : -1) })
    // Its sheet has the box already.
    else if (action === 'list.due') { if (!marks.size && open === e.id) sheetDue(e.id)?.focus(); else setDue(marks.size ? 'marks' : e.id) }
    else if (action === 'list.often') setOften(marks.size ? 'marks' : e.id)
    else if (action === 'list.tags') setTags(marks.size ? 'marks' : e.id)
    else if (action === 'list.wait') setWait(marks.size ? 'marks' : e.id)
    else if (action === 'list.file') setFile(marks.size ? 'marks' : e.id)
    else if (action === 'list.twin') { for (const x of to) dispatch({ type: 'entry/duplicate', id: x }) }
    else if (action === 'list.copy') copyTasks(s, to)
    else if (action === 'list.link') { const href = linksOf(e)[0]; if (href) openLink(href); else return false }
    else if (action === 'list.later') later(s, to)
    else if (action === 'list.rush') patch({ rush: !e.rush })
    // One key round them all: what the first of them has now decides for all that is marked.
    else if (action === 'list.level') patch({ level: nextLevel(e.level) })
    else if (action === 'list.estimate') document.querySelector<HTMLInputElement>(marks.size ? '.mark-strip .est' : `[data-row="${CSS.escape(e.id)}"] .est`)?.focus()
    else return false
    return true
  }, enabled)

  // Cmd or Ctrl with A marks them all, as anywhere, and with P they are printed: with one of those held the list keys stand aside.
  const onPrint = useRef(print)
  onPrint.current = print
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || keymapOpen()) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]') || !now.current.all.length) return
      const st = current()
      if (!e.shiftKey && e.key.toLowerCase() === 'a') mark(now.current.ids)
      else if (onPrint.current && st && actionFor(e, 'list', st.settings) === 'list.print') {
        onPrint.current()
        recordUse('list.print')
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])

  useEscape(open !== null && ids.includes(open), () => setOpen(null))
  const any = marks.size > 0
  useEffect(() => {
    if (!any) return
    holdMarks(() => setMarked(new Set()))
    return () => holdMarks(null)
  }, [any])

  // What every row goes by.
  const shelf = useMemo(() => JSON.stringify([s.settings.calendar.tz, s.settings.reminders, saidLike(), s.ledgers.map((x) => [x.id, x.code, x.theme, x.sections]), choresOf(s).map((c) => c.title)]), [s.settings.calendar.tz, s.settings.reminders, saidLike(), s.ledgers, s.chores])
  const turn = useRef(0)
  // One object for as long as the list is up, since a row that is not drawn again keeps the one it was given.
  return useHeld<TaskList>({
    look: (e, live, now) => {
      // On the desk, or with something of it open, it is drawn every time.
      if (live || [open, due, often, tags, wait, file].includes(e.id)) return `${++turn.current}`
      return [
        sel === e.id, marks.has(e.id), rename.id === e.id && rename.n, entrySpentMs(s, e.id, now), entryTomatoes(s, e.id, now), everOn(s, e.id), e.wait ? waitSaid(s, e.wait) : '',
        // What it says of a day goes by the minute.
        e.due || e.notBefore || e.remindAt ? Math.floor(now / 60_000) : '', shelf,
      ].join()
    },
    s, ids, sel, marks, open, rename, due, setDue, often, setOften, tags, setTags, wait, setWait, file, setFile, onTag, targets: many.length ? many : sel && ids.includes(sel) ? [sel] : [],
    copy, copied, print,
    toggleOpen: (id) => { setOpen((o) => (o === id ? null : id)); setSel(id) },
    toggleMark: (id) => { mark([id], marks.has(id)); setSel(id) },
    unmark: () => setMarked(new Set()),
    pick: setSel,
    press: (e, id) => {
      // Whoever is at a task's sheet has the keys on it.
      if ((e.target as HTMLElement).closest('.row-sheet')) return setSel(id)
      if ((e.target as HTMLElement).closest('button, input, select, textarea, a, [role="button"], .row-sheet, .due-pop')) return
      if (e.shiftKey && sel) {
        const [a, b] = [rows.indexOf(sel), rows.indexOf(id)].sort((x, y) => x - y)
        mark(rows.slice(a, b + 1).filter((x) => ids.includes(x)))
        window.getSelection()?.removeAllRanges()
      } else if (e.metaKey || e.ctrlKey) mark([id], marks.has(id))
      setSel(id)
    },
  })
}

const sheetDue = (id: Id) => document.querySelector<HTMLInputElement>(`[data-row="${CSS.escape(id)}"] .row-sheet-facts input`)
const change = (ids: Id[], patch: EntryPatch) => dispatch(ids.length === 1 ? { type: 'entry/update', id: ids[0], patch } : { type: 'entry/batch', ids, patch })
const done = (ids: Id[], to: 'clear' | 'delete' | 'couch') => dispatch(
  ids.length > 1 || to === 'couch' ? { type: 'entry/batch', ids, to } : { type: to === 'clear' ? 'entry/complete' : 'entry/delete', id: ids[0] } as Action)
/** As text, to paste anywhere: a line each, with its checklist and notes under it. */
export function copyTasks(s: MayorlyState, ids: Id[]) {
  const tasks = ids.flatMap((id) => s.entries.find((e) => e.id === id) ?? [])
  if (!tasks.length) return
  void navigator.clipboard.writeText(tasksMarkdown(s, { only: ids, days: false }))
    .then(() => say(tasks.length === 1 ? `Copied: ${tasks[0].title}` : `Copied ${tasks.length} tasks`), () => {})
}
/** The addresses written on a task, its title's first. */
const linksOf = (t: Pick<Entry, 'title' | 'notes' | 'subtasks'>): string[] => linksIn(t.title, t.notes, ...(t.subtasks ?? []).map((x) => x.text))
/** Not today: off to tomorrow, a day it was due by then along with it. */
const later = (s: MayorlyState, ids: Id[]) => dispatch({ type: 'entry/batch', ids, to: { day: tomorrowIn(Date.now(), s.settings.calendar.tz) } })

/** What a row's own element needs, a plain one or one that can be dragged. */
export function rowProps(l: TaskList, e: Entry, now: number, live: boolean) {
  return {
    className: `row has-cues task-row ${live ? 'live' : ''} ${l.sel === e.id ? 'is-selected' : ''} ${l.marks.has(e.id) ? 'is-marked' : ''} ${l.open === e.id ? 'expanded' : ''} ${putOff(e, now) ? 'is-put-off' : ''}`,
    style: ledgerVars(l.s.ledgers.find((x) => x.id === e.ledgerId)),
    'data-row': e.id,
    ...lettered(l.open === e.id && l.sel === e.id),
    'aria-current': l.sel === e.id ? ('true' as const) : undefined,
    onClick: (ev: ReactMouseEvent) => l.press(ev, e.id),
  }
}

interface RowOf { l: TaskList; e: Entry; at: number; live: boolean; now: number; look: string; /** The number it shows, where that is not its place: headings stand among the rows of a ledger. */ n?: number }
/** Hundreds of rows stand in a long list and a key changes two of them: the others are left as they are (lib/held.ts). */
const sameRow = (a: RowOf & { of?: number; when?: string; said?: string }, b: typeof a) => a.look === b.look && a.at === b.at && a.n === b.n && a.of === b.of && a.when === b.when && a.said === b.said && sameFields(a.e, b.e)

/**
 * A row that can be moved: by its grip among the others, or with it onto a ledger (lib/Drops.tsx). `at` counts from 0,
 * and `look` is the list's own word for all else the row shows. `said`: where it stands in words, once the keys moved it.
 */
export const DragRow = memo(function DragRow({ l, e, at, of, live, now, drop, n = at + 1, said }: RowOf & { of: number; drop: Drop; said?: string }) {
  const controls = useDragControls()
  return (
    <Reorder.Item
      value={e.id}
      dragListener={false}
      dragControls={controls}
      onDragStart={() => drop.begin(e.id, () => controls.stop())}
      onDrag={(_, info) => drop.move(info.point)}
      onDragEnd={() => drop.end(e.id, at)}
      {...rowProps(l, e, now, live)}
    >
      <TaskCells l={l} e={e} n={n} now={now} live={live} grip={<Grip what={e.title} at={at} of={of} said={said} move={(to) => drop.put(e.id, to)} grab={(ev) => controls.start(ev)} />} />
    </Reorder.Item>
  )
}, sameRow)

/** One that stays where it is. `when`: what stands in the place of the grip, nothing for a ledger's that wait. */
export const PlainRow = memo(function PlainRow({ l, e, at, live, now, when, n = at + 1 }: RowOf & { when?: string }) {
  return (
    <li {...rowProps(l, e, now, live)} data-plain={when === undefined ? '' : undefined} data-at={when ? '' : undefined}>
      <TaskCells l={l} e={e} n={n} now={now} live={live} grip={when === undefined ? undefined : <span className={when ? 'row-at mono num' : undefined} title={when ? 'When the calendar has it on' : undefined}>{when}</span>} />
    </li>
  )
}, sameRow)

/** Everything in a row: its number, which marks it, its ledger, its title and day, what it has taken, and what can be done. */
export function TaskCells({ l, e, n, now, live, grip }: { l: TaskList; e: Entry; n: number; now: number; live: boolean; grip?: ReactNode }) {
  const { s } = l
  const tz = s.settings.calendar.tz
  const marked = l.marks.has(e.id)
  const spent = entrySpentMs(s, e.id, now)
  const steps = e.subtasks ?? []
  // An alarm says when it rings where that is its due as well; a reminder only what somebody asked for.
  const rings = e.alarm ? ringOfTask(e, s, now) : e.remindAt && e.remindAt > now ? e.remindAt : null
  return (
    <>
      {grip}
      <button type="button" data-no-letters className="row-n mono num dim" role="checkbox" aria-checked={marked} aria-label={`Mark ${e.title}`} title="Mark it, to change several at once" onClick={() => l.toggleMark(e.id)} {...tip('list.mark', 'mark the row, then every key acts on all that is marked')}>
        <span className="row-n-digits">{String(n).padStart(2, '0')}</span>
        <span className="row-n-box" aria-hidden>{marked && <Check size={12} weight="bold" />}</span>
      </button>
      <CueToggle open={l.open === e.id} onToggle={() => l.toggleOpen(e.id)} what="notes, checklist, dates and rules" />
      <span className="row-ledger" {...tip('list.file', 'file the row to a ledger, by its number or a letter')}><LedgerSelect e={e} s={s} /></span>
      <div className="row-main">
        {e.clerkFiled?.confidence === 'unsure' && (
          <button className="unsure" title="The clerk was not sure. Move it to teach a rule, or click to keep it here." aria-label="Clerk unsure, click to confirm" onClick={() => dispatch({ type: 'entry/confirm', id: e.id })}>?</button>
        )}
        <Title e={e} tick={l.rename.id === e.id ? l.rename.n : 0} sheet={l.open === e.id && l.sel === e.id} />
        {(e.by || e.talk?.length || e.due || e.repeat || rings || putOff(e, now) || e.rush || e.level || steps.length > 0 || e.notes || e.files?.length || e.cues?.length || e.wait || e.place || e.tags?.length || linksOf(e).length) ? (
          <span className="row-facts" data-no-letters>
            {e.rush && <span className="row-fact is-rush" title="Up next: ahead of every other on the calendar"><Lightning size={12} weight="fill" aria-hidden /> Up next</span>}
            {!!e.level && <button type="button" className={`row-fact is-often is-level is-p${e.level}`} title={`Priority ${e.level}`} aria-label={`${e.title}: ${levelSaid(e.level)}. Change how much it matters`} onClick={() => dispatch({ type: 'entry/update', id: e.id, patch: { level: nextLevel(e.level) } })} {...tip('list.level', 'say how much it matters')}><Flag size={12} weight={e.level === 3 ? 'regular' : 'fill'} aria-hidden /> {levelText(e.level)}</button>}
            <DueChip e={e} now={now} tz={tz} onClick={() => l.setDue(e.id)} />
            {e.repeat && <button type="button" className="row-fact is-often" aria-label={`${e.title} comes back ${oftenSaid(e.repeat)}. Change how often`} onClick={() => l.setOften(e.id)} {...tip('list.often', 'say how often it comes back')}><Repeat size={12} aria-hidden /> {oftenSaid(e.repeat)}</button>}
            <FactChips s={s} e={e} wait={() => l.setWait(e.id)} tag={l.onTag} />
            <ByChip e={e} />
            {rings && <span className="row-fact" title={e.alarm ? 'An alarm rings then, until it is answered' : 'It rings then'}>{e.alarm ? <Alarm size={12} weight="fill" aria-label="Alarm" /> : <Bell size={12} weight="fill" aria-hidden />} {ringSaid(rings, now, tz).replace(/^, rings /, '')}</span>}
            {steps.length > 0 && <span className="row-fact mono num" title="Its checklist"><ListChecks size={12} aria-hidden /> {steps.filter((t) => t.done).length}/{steps.length}</span>}
            {e.notes && <span className="row-fact" title={e.notes.slice(0, 200)}><Note size={12} aria-label="Has notes" /></span>}
            {!!e.files?.length && <span className="row-fact mono num" title={e.files.map((f) => f.name).join('\n')}><Paperclip size={12} aria-label={e.files.length === 1 ? 'Picture or file' : 'Pictures and files'} /> {e.files.length}</span>}
            <CueCount cues={e.cues} />
          </span>
        ) : null}
      </div>
      <span className="row-time mono num" data-no-letters>
        <Tomatoes n={entryTomatoes(s, e.id, now)} />
        {spent >= 60_000 ? span(spent) : ''}
        <NumberBox value={e.estimateMin} set={(estimateMin) => dispatch({ type: 'entry/update', id: e.id, patch: { estimateMin } })} label="Estimate in minutes" none="est" />
      </span>
      <span className="row-actions">
        <button className="icon-btn" aria-label={`When ${e.title} is due`} title="Due" onClick={() => l.setDue(e.id)} {...tip('list.due', 'say when the row is due')}>
          <CalendarBlank size={14} />
        </button>
        <button className="icon-btn" aria-label={`Focus on ${e.title}`} title="Pomodoro on this entry" onClick={() => dispatch({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })} {...tip('list.go', 'start the row you are on; j and k pick the row')}>
          <Play size={14} />
        </button>
        <button className="icon-btn" aria-label={`Clear ${e.title}`} title="Clear" onClick={(ev) => { noteOrigin(ev.currentTarget); dispatch({ type: 'entry/complete', id: e.id }) }} {...tip('list.clear', 'clear the row you are on; j and k pick the row')}>
          <Check size={14} />
        </button>
        <button className="icon-btn" aria-label={`Delete ${e.title}`} title="Delete" onClick={() => dispatch({ type: 'entry/delete', id: e.id })} {...tip('list.delete', 'delete the row you are on; j and k pick the row')}>
          <Trash size={14} />
        </button>
      </span>
      {l.due === e.id && <DuePop value={e.due} tz={tz} what={e.title} set={(due) => dispatch({ type: 'entry/update', id: e.id, patch: { due } })} close={() => l.setDue(null)} />}
      {l.often === e.id && <OftenPop e={e} tz={tz} what={e.title} set={(patch) => dispatch({ type: 'entry/update', id: e.id, patch })} close={() => l.setOften(null)} skip={() => dispatch({ type: 'entry/skip', id: e.id })} />}
      {l.tags === e.id && <TagsPop s={s} tags={e.tags ?? []} what={e.title} set={(tags) => dispatch({ type: 'entry/update', id: e.id, patch: { tags } })} close={() => l.setTags(null)} />}
      {l.wait === e.id && <WaitPop s={s} e={e} what={e.title} set={(wait) => dispatch({ type: 'entry/update', id: e.id, patch: { wait } })} close={() => l.setWait(null)} />}
      {l.file === e.id && <FilePop s={s} ids={[e.id]} what={e.title} close={() => l.setFile(null)} />}
      {l.open === e.id && <TaskSheet s={s} e={e} live={live} />}
    </>
  )
}

/** The title, and the box that renames it. It begins from what it is called now, so a name changed elsewhere meanwhile is never written over. */
function Title({ e, tick, sheet }: { e: Entry; tick: number; sheet: boolean }) {
  const [title, setTitle] = useState<string | null>(null)
  const start = () => setTitle(e.title)
  useEffect(() => { if (tick) start() }, [tick])
  const keep = () => {
    if (title?.trim() && title.trim() !== e.title) dispatch({ type: 'entry/update', id: e.id, patch: { title } })
    setTitle(null)
  }
  // The deck closed by its key, or the row gone to another place, takes the box away with the cursor in it.
  useLeave(keep)
  if (title === null) return <span className="row-title ellipsis" data-press="dblclick" {...(sheet ? field('title') : {})} onDoubleClick={start} title="Double-click to rename"><Linked text={e.title} /></span>
  return (
    <input
      className="row-edit"
      autoFocus
      value={title}
      aria-label="Name"
      onChange={(ev) => setTitle(ev.target.value)}
      onBlur={keep}
      onKeyDown={(ev) => {
        if (isEnter(ev)) (ev.target as HTMLInputElement).blur()
        if (ev.key === 'Escape') setTitle(null)
      }}
    />
  )
}

/** Everything about one task, under its row: notes and a checklist, when, how long and how it is placed, and when to leave it for something else. */
export function TaskSheet({ s, e, live }: { s: MayorlyState; e: Entry; live: boolean }) {
  const tz = s.settings.calendar.tz
  const patch = (p: EntryPatch) => dispatch({ type: 'entry/update', id: e.id, patch: p })
  const box = useRef<HTMLDivElement>(null)
  const ledger = s.ledgers.find((l) => l.id === e.ledgerId)
  const [recipe, setRecipe] = useState<'open' | 'kept' | null>(null)
  // What the last ones like it took, for one nobody has said it of but the clerk (core/record.ts); nothing with fewer than five.
  const guessed = !e.estimateMin || !!e.filled?.includes('estimate')
  const usual = useMemo(() => (guessed ? usualLength(s, e.title, e.ledgerId) : null), [s, e.title, e.ledgerId, guessed])
  // The foot of it into view first, then its row, which matters more where the two do not fit.
  useEffect(() => {
    const row = box.current?.closest('[data-row]')
    // Beside the calendar it is under what it is about, which is to be seen first.
    if (row) { reveal(box.current); reveal(row) }
  }, [])
  return (
    <div className="row-sheet" ref={box}>
      <div className="row-sheet-write"><NotesAndSteps task={e} autoFocus={false} /><TalkOf e={e} /></div>
      <div className="row-sheet-facts">
        <ByChip e={{ by: e.by }} />
        {!!e.filled?.length && (
          <span className="sheet-filled">
            <Robot size={15} aria-hidden /> <span>Filled in by the AI: {filledNames(e)}</span>
            <button type="button" className="btn ghost small" {...field('unfill')} onClick={() => dispatch({ type: 'entry/unfill', id: e.id })}>Take it off</button>
          </span>
        )}
        {/* Not a label round them: a press on its word would press the first. */}
        <div className="sheet-field" {...field('level')}><span>Priority</span><LevelField level={e.level} set={(level) => patch({ level })} /></div>
        {sectionsOf(s, e.ledgerId).length > 0 && <label className="sheet-field" {...field('section')}><span>Section</span><SectionField s={s} e={e} set={(sectionId) => patch({ sectionId })} /></label>}
        <label className="sheet-field" {...field('due')}><span>Due</span><WhenField value={e.due} set={(due) => patch({ due })} tz={tz} label="Due" /></label>
        <label className="sheet-field" {...field('from')}><span>Not before</span><WhenField value={e.notBefore} set={(notBefore) => patch({ notBefore })} tz={tz} label="Not before" from /></label>
        <label className="sheet-field" {...field('remind')}><span>Remind me</span><WhenField value={e.remindAt && e.remindAt > Date.now() ? e.remindAt : null} set={(remindAt) => patch({ remindAt })} tz={tz} label="Remind me" morning={s.settings.reminders.morningMin ?? 540} /></label>
        {(e.alarm || ringOfTask(e, s, Date.now())) && <Tick id="alarm" on={!!e.alarm} set={(alarm) => patch({ alarm })}>As an alarm, until it is answered</Tick>}
        {(e.alarm || e.place) && !s.settings.reminders.on && <span className="field-help">Reminders are off in Settings, so nothing rings.</span>}
        <label className="sheet-field" {...field('place')}><span>At a place</span><PlaceField s={s} e={e} set={(place) => patch({ place })} /></label>
        <label className="sheet-field" {...field('often')}><span>Comes back</span><OftenField e={e} set={patch} tz={tz} /></label>
        {e.repeat && <button type="button" className="btn ghost small sheet-skip" {...field('skip')} onClick={() => dispatch({ type: 'entry/skip', id: e.id })}><Repeat size={13} /> Skip this one</button>}
        <label className="sheet-field" {...field('tags')}><span>Tags</span><TagsField s={s} tags={e.tags ?? []} set={(tags) => patch({ tags })} /></label>
        <label className="sheet-field" {...field('wait')}><span>Waits for</span><WaitField s={s} e={e} set={(wait) => patch({ wait })} /></label>
        <label className="sheet-field" {...field('takes')}><span>Takes</span><span className="sheet-min"><NumberBox value={e.estimateMin} set={(estimateMin) => patch({ estimateMin })} label="Estimate in minutes" none="est" /> min</span></label>
        {usual && usual.min !== e.estimateMin && <button type="button" className="btn ghost small sheet-skip" {...field('usual')} title={`The one in the middle of the last ${usual.n} like it`} onClick={() => patch({ estimateMin: usual.min })}>Usually {usual.min} min</button>}
        <label className="sheet-field" {...field('sitting')}><span>Longest sitting</span><span className="sheet-min"><NumberBox value={e.maxChunkMin ?? null} set={(n) => patch({ maxChunkMin: n ?? 0 })} label="Longest sitting in minutes" none="any" /> min</span></label>
        <Tick by={tip('list.rush', 'put the row up next, or not')} on={!!e.rush} set={(rush) => patch({ rush })}>Up next, ahead of the others</Tick>
        <Tick id="piece" on={e.splittable === false} set={(on) => patch({ splittable: !on })}>In one piece on the calendar</Tick>
        <Tick id="off" on={!!e.offCalendar} set={(offCalendar) => patch({ offCalendar })}>Off the calendar</Tick>
        <span className="sheet-acts">
          <button type="button" className="btn ghost small" onClick={() => dispatch({ type: 'entry/duplicate', id: e.id })} {...tip('list.twin', 'make a copy of the row')}><CopySimple size={13} aria-hidden /> Make a copy</button>
          <button type="button" className="btn ghost small" onClick={() => copyTasks(s, [e.id])} {...tip('list.copy', 'copy the row as text')}><Copy size={13} aria-hidden /> Copy as text</button>
          {!recipe && <button type="button" className="btn ghost small" {...field('recipe')} title="One like it, with its notes and steps, on days of its own or with a key" disabled={s.recipes.length >= RECIPE_CAP} onClick={() => setRecipe('open')}><CookingPot size={13} aria-hidden /> Keep as a recipe</button>}
          {recipe === 'kept' && <span className="field-help" role="status">Kept as a recipe. Do anything ({hotkeyLabel(s.settings.hotkeys.palette)}) makes one at any time, and Settings, Clerk has it.</span>}
        </span>
      </div>
      {recipe === 'open' && <RecipeForm s={s} like={{ line: `${ledger ? `${ledger.code}: ` : ''}${e.title}`, estimateMin: e.estimateMin, notes: e.notes, steps: (e.subtasks ?? []).map((x) => x.text) }} done={(kept) => setRecipe(kept ? 'kept' : null)} />}
      <Cues inRow id={e.id} title={e.title} cues={e.cues ?? []} live={live} example="stuck 20 minutes: read the hint" />
    </div>
  )
}

/** `id`: the field its letter is for (lib/keymap.ts). `by`: the key of the list that does the same, which it wears instead. */
const Tick = ({ id, by, on, set, children }: { id?: string; by?: Record<string, string>; on: boolean; set: (on: boolean) => void; children: ReactNode }) => (
  <label className="check" {...(id ? field(id) : by)}><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} /><span className="check-box" aria-hidden /><span>{children}</span></label>
)

/** What can be done to all that is marked, at the foot of the list while anything is. */
export function MarkStrip({ l }: { l: TaskList }) {
  const { s, marks } = l
  const ids = l.targets
  const n = marks.size
  if (!n) return null
  const key = (id: string) => <i className="key">{keyLabel(keysFor(id, s.settings)[0] ?? '')}</i>
  const chosen = s.entries.filter((e) => marks.has(e.id))
  const same = <T,>(of: (e: Entry) => T): T | undefined => (chosen.every((e) => of(e) === of(chosen[0])) ? of(chosen[0]) : undefined)
  const level = same((e) => e.level ?? null)
  return (
    <div className="mark-strip" role="toolbar" aria-label={`${n} marked`}>
      <span className="mark-count"><span className="mono num">{n}</span> marked</span>
      <span className="mark-due">
        <select
          className="code-select mono"
          aria-label="File them to"
          value={same((e) => e.ledgerId ?? '') ?? '-'}
          onChange={(e) => {
            const v = e.target.value
            const under = placeOfOption(s, v, chosen[0].ledgerId)
            if (v === '@couch') done(ids, 'couch')
            else if (under) fileTo(s, ids, under.ledgerId, under.sectionId)
            else change(ids, { ledgerId: v || null })
          }}
        >
          <option value="-" disabled>File to</option>
          <option value="">TRAY</option>
          <LedgerOptions s={s} here={same((e) => e.ledgerId) === undefined ? [] : chosen} />
          <option value="@couch">COUCH</option>
        </select>
        <button type="button" className="mark-do" title="Pick a ledger by its number or a letter" onClick={() => l.setFile('marks')} {...tip('list.file', 'file them by one key')}>File {key('list.file')}</button>
        {l.file === 'marks' && <FilePop s={s} ids={ids} what={`${n} tasks`} close={() => l.setFile(null)} />}
      </span>
      <span className="mark-due">
        <button type="button" className="mark-do" onClick={() => l.setDue('marks')} {...tip('list.due', 'say when they are due')}><CalendarBlank size={14} /> Due {key('list.due')}</button>
        {l.due === 'marks' && <DuePop value={same((e) => e.due ?? null)} tz={s.settings.calendar.tz} what={`${n} tasks`} set={(due) => change(ids, { due })} close={() => l.setDue(null)} />}
      </span>
      <span className="mark-due">
        <button type="button" className="mark-do" onClick={() => l.setOften('marks')} {...tip('list.often', 'say how often they come back')}><Repeat size={14} /> Again {key('list.often')}</button>
        {l.often === 'marks' && <OftenPop e={{ ...chosen[0], repeat: chosen.every((e) => e.repeat && oftenSaid(e.repeat) === oftenSaid(chosen[0].repeat)) ? chosen[0].repeat : null }} tz={s.settings.calendar.tz} what={`${n} tasks`} set={(p) => change(ids, p)} close={() => l.setOften(null)} />}
      </span>
      <button type="button" className="mark-do" onClick={() => later(s, ids)} {...tip('list.later', 'put them off to tomorrow')}><ArrowBendUpRight size={14} /> Tomorrow {key('list.later')}</button>
      <button type="button" className="mark-do" aria-pressed={chosen.every((e) => e.rush)} onClick={() => change(ids, { rush: !chosen.every((e) => e.rush) })} {...tip('list.rush', 'put them up next')}><Lightning size={14} /> Up next {key('list.rush')}</button>
      <button type="button" className="mark-do" aria-pressed={!!level} title="Round p1, p2, p3 and none" onClick={() => change(ids, { level: nextLevel(s.entries.find((e) => e.id === ids[0])?.level) })} {...tip('list.level', 'say how much they matter')}><Flag size={14} weight={level ? 'fill' : 'regular'} /> {level ? `Priority ${level}` : 'Priority'} {key('list.level')}</button>
      <span className="mark-due">
        <button type="button" className="mark-do" onClick={() => l.setTags('marks')} {...tip('list.tags', 'give them tags')}><Hash size={14} /> Tags {key('list.tags')}</button>
        {l.tags === 'marks' && <TagsPop s={s} tags={(chosen[0].tags ?? []).filter((t) => chosen.every((e) => e.tags?.includes(t)))} what={`${n} tasks`} set={(tags) => change(ids, { tags })} close={() => l.setTags(null)} />}
      </span>
      <span className="mark-due">
        <button type="button" className="mark-do" onClick={() => l.setWait('marks')} {...tip('list.wait', 'say what they wait for')}><HourglassMedium size={14} /> Waits {key('list.wait')}</button>
        {l.wait === 'marks' && <WaitPop s={s} e={chosen[0]} what={`${n} tasks`} set={(wait) => change(ids, { wait })} close={() => l.setWait(null)} />}
      </span>
      <label className="mark-est"><NumberBox value={same((e) => e.estimateMin) ?? null} set={(estimateMin) => change(ids, { estimateMin })} label="Estimate for each, in minutes" none="est" /> min</label>
      <span className="grow" />
      <button type="button" className="icon-btn" aria-label="Copy them as text" title="Copy them as text" onClick={l.copy} {...tip('list.copy', 'copy them as text')}>{l.copied ? <Check size={15} /> : <Copy size={15} />}</button>
      <button type="button" className="mark-do" onClick={(ev) => { noteOrigin(ev.currentTarget); done(ids, 'clear') }} {...tip('list.clear', 'clear them')}><Check size={14} /> Clear {key('list.clear')}</button>
      <button type="button" className="mark-do is-warn" onClick={() => done(ids, 'delete')} {...tip('list.delete', 'delete them')}><Trash size={14} /> Delete {key('list.delete')}</button>
      <button type="button" className="icon-btn" aria-label="Let go of them" title="Let go of them (Esc)" onClick={l.unmark}><X size={15} /></button>
    </div>
  )
}
