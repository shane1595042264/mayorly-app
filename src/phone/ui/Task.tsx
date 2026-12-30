import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChatCircleDots, ArrowCounterClockwise, ArrowDown, ArrowLineDown, ArrowLineUp, ArrowUp, Bell, CalendarBlank, Check, Copy, CopySimple, Flag, Hash, HourglassMedium, ListChecks, Minus, MoonStars, NoteBlank, Paperclip, Play, Repeat, Robot, SkipForward, SunHorizon, Trash, X, Alarm, MapPin } from '@phosphor-icons/react'
import { choreNamed, choresOf, choreTitle, dayAt, entryTomatoes, epochOf, everOn, filledNames, lastSaid, LEVELS, levelSaid, oftenSaid, placeInShelf, sectionOf, sectionsOf, NOTES_MAX, onDeskId, openFlow, span, tagsOf, tomatoLabel, typedTags, typedWait, waitSaid, wallClock, type Action, type ChoreRepeat, type Entry, type FileRef, type LeisureItem, type Level, type Subtask, type TrashedEntry, placeSaid, ringOfTask, ringSaid } from '@core/index'
import { isList } from '../../shared/chores'
import { tasksMarkdown } from '../../shared/export'
import { startOfDayIn } from '../../shared/windows'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { dayTimeLabel, fromFields, MIN, runningOn, shortDate, toFields } from '../calendar'
import { onFeel, refuse, tap } from '../feel'
import { act, actAll, current, currentEngine, useMayorly, useNow } from '../store'
import { showToast } from '../toast'
import type { Seen } from '../flowlist'
import { onItsPage, seenUnder, stepOn } from '../sections'
import { daysLeft, daysLeftSaid, tookOf } from '../past'
import { clearTask, closeTask, deleteTask, putOff, reopenTask, restoreTask, skipTask, startTask, toChores, toCouch, useOpenTask } from '../taskacts'
import { AtPlace } from './AtPlace'
import { RepeatPicker } from './Chores'
import { KeepAsRecipe } from './Recipes'
import { daysOffered, dueLabel, oftenOffered, endOf, hasOf, ringsAt, ringsOffered, isPutOff, listLines, placeOf, putOffTo, taskById } from '../tasks'
import { Files } from '../../renderer/src/lib/Files'
import { Linked, LinkStrip } from '../../renderer/src/lib/Linked'
import { alarmWords, askAlarm, useAlarmLeave } from '../alarmkit'
import { startFiles } from '../files'
import { FileLook, lookAt, lookAway, useLook } from './FileLook'
import { spring } from './motion'
import { ByGuest, TalkOf } from './ShareLedger'
import { AddLine, Kept, LedgerDot, LevelFlag, Said, Sheet, SwipeRow, Toggle, Tomato, useArm, useLast, useWhileUp, type RowAct } from './parts'
import { titleShown } from '../../shared/links'

// A task, whole: everything the account keeps of one, on one sheet, whichever row or card it was opened
// from. The same sheet for a thing on the couch, which has notes, a checklist and rules like a task and no
// day, no ledger and no place in the flow. And a task as a row: its circle clears it, a swipe does what is
// done most, a tap opens the sheet.

/** The task's sheet over whatever is up, drawn once by App. */
export function TaskHost() {
  const open = useOpenTask()
  // A start takes you to the timer, from wherever it was asked for.
  useEffect(() => onFeel((f) => { if (f === 'start') { closeTask(); lookAway() } }), [])
  // Where its pictures and files are kept is known by the time a strip of them is drawn.
  useState(() => void startFiles(currentEngine()))
  const file = useLook()
  return (
    <>
      <AnimatePresence>{open && <TaskSheet key={`task-${open.n}`} id={open.id} seen={open.seen} onClose={closeTask} />}</AnimatePresence>
      <AnimatePresence>{file && <FileLook key={`file-${file.n}`} task={file.task} />}</AnimatePresence>
    </>
  )
}

// ------------------------------------------------------------------ rows

const colorOf = (s: ReturnType<typeof current>, e: Entry) => THEME_COLORS[s.ledgers.find((l) => l.id === e.ledgerId)?.theme ?? 'amber']

/** What a task has beside its title, quietly: how much it matters, its day, its estimate, its checklist, that it has notes. Nothing for a task with none of it. */
export function TaskMarks({ t, now, tz }: { t: Pick<Entry, 'due' | 'notBefore' | 'notes' | 'subtasks' | 'remindAt' | 'repeat' | 'tags' | 'wait' | 'files' | 'alarm' | 'place' | 'createdAt' | 'talk' | 'level'> & { estimateMin?: number | null }; now: number; tz: string }) {
  const s = useMayorly()
  const has = hasOf(t, now, tz)
  const tags = t.tags ?? []
  const last = lastSaid(t)
  // An alarm says when it rings where that is its due as well.
  const alarm = t.alarm ? ringOfTask(t, s, now) : null
  const rings = alarm === null ? has.rings : ringSaid(alarm, now, tz).replace(/^, rings /, '')
  if (!t.level && !has.due && !has.from && !rings && !t.place && !has.often && !has.notes && !has.steps && !t.estimateMin && !tags.length && !t.wait && !t.files?.length && !last) return null
  const waits = t.wait ? waitSaid(s, t.wait) : ''
  return (
    <span className="row-sub marks">
      <LevelFlag level={t.level} />
      {t.wait && <Said show={waits} say={waits} icon={t.wait.kind === 'someday' ? <MoonStars size={13} /> : <HourglassMedium size={13} />} className="is-wait" />}
      {has.due && <Said show={has.due.text} say={has.due.said} icon={<CalendarBlank size={13} />} className={has.due.late ? 'is-late' : ''} />}
      {has.from && <Said show={has.from} say={has.from} icon={<SunHorizon size={13} />} />}
      {has.often && <Said show={has.often} say={`comes back ${has.often}`} icon={<Repeat size={13} />} />}
      {rings && <Said show={rings} say={alarm === null ? `rings ${rings}` : `an alarm, ${rings}`} icon={alarm === null ? <Bell size={13} weight="fill" /> : <Alarm size={14} weight="fill" />} />}
      {t.place && <Said show={placeSaid(t.place)} say={`rings ${placeSaid(t.place)}`} icon={<MapPin size={13} weight="fill" />} className="is-place" />}
      {t.estimateMin ? <Said show={span(t.estimateMin * MIN)} say={span(t.estimateMin * MIN)} /> : null}
      {has.steps && <Said show={`${has.steps.done}/${has.steps.of}`} say={`${has.steps.done} of ${has.steps.of} steps done`} icon={<ListChecks size={14} />} />}
      {has.notes && <Said say="has notes" icon={<NoteBlank size={13} />} />}
      {!!t.files?.length && <Said show={String(t.files.length)} say={t.files.length === 1 ? '1 picture or file' : `${t.files.length} pictures and files`} icon={<Paperclip size={13} />} />}
      {last && <Said show={last.by} say={`${last.by} wrote: ${last.text}`} icon={<ChatCircleDots size={14} weight="fill" />} />}
      {tags.map((x) => <Said key={x} show={x} say={`tagged ${x}`} icon={<Hash size={12} />} />)}
    </span>
  )
}

/** What a swipe to the left opens on a task: all three are on its sheet as well. */
export const taskSwipes = (id: string): RowAct[] => {
  const s = current()
  const e = s.entries.find((x) => x.id === id)
  const live = s.desk.status !== 'idle' && onDeskId(s) === id
  return [
    ...(live ? [] : [
      { label: 'Start', icon: <Play size={20} weight="fill" />, act: () => startTask(id), tone: 'go' as const },
      { label: e && isPutOff(e, Date.now()) ? 'Today' : 'Tomorrow', icon: <SunHorizon size={20} />, act: () => { tap(); putOff(id) } },
    ]),
    { label: 'Delete', icon: <Trash size={20} />, act: () => deleteTask(id), tone: 'danger' as const },
  ]
}
export const clearSwipe = (id: string): RowAct => ({ label: 'Clear', icon: <Check size={20} weight="bold" />, act: () => clearTask(id) })

/** The circle that clears a task, in its ledger's colour. */
export const Tick = ({ title, onDone }: { title: string; onDone: () => void }) => (
  <button type="button" className="chore-tick" aria-label={`Clear ${title}`} onClick={onDone}><i><Check size={15} weight="bold" /></i></button>
)

/** An open task as a row: the circle clears it, the words open its sheet, a swipe is quicker. */
export function TaskRow({ e, i, now, onTap, still, children }: { e: Entry; i: number; now: number; onTap: () => void; still?: boolean; children?: ReactNode }) {
  const s = useMayorly()
  return (
    <SwipeRow i={i} right={clearSwipe(e.id)} acts={taskSwipes(e.id)} still={still} style={{ '--rest': colorOf(s, e) } as CSSProperties}>
      <div className="row chore-line" data-task={e.id}>
        <Tick title={e.title} onDone={() => clearTask(e.id)} />
        <button type="button" className="chore-open" onClick={onTap}>
          <span className="row-main">
            <span className="row-title">{titleShown(e.title)}</span>
            <TaskMarks t={e} now={now} tz={s.settings.calendar.tz} />
          </span>
          {children}
        </button>
      </div>
    </SwipeRow>
  )
}

/** What has ripened on a task so far, at its row's end. */
export function RowCrop({ e, now }: { e: Entry; now: number }) {
  const crop = entryTomatoes(useMayorly(), e.id, now)
  return crop >= 0.1 ? <span className="row-end num row-crop"><Tomato /><b>{tomatoLabel(crop)}</b><span className="sr-only"> {tomatoLabel(crop) === '1' ? 'tomato' : 'tomatoes'}</span></span> : null
}

// ------------------------------------------------------------------ the sheet

/** What the ledger list calls the two places a task can go that are no ledger. */
const CHORES = '@chores'
const COUCH = '@couch'
const TITLE_MAX = 160

function TaskSheet({ id, seen, onClose }: { id: string; seen: Seen | null; onClose: () => void }) {
  const s = useWhileUp(useMayorly())
  const live = taskById(s, id)
  const t = useLast(live)
  // A box still being typed in keeps what is in it first, so what is done next is done to the task as it reads.
  const leave = () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    onClose()
  }
  const go = (what: (id: string) => void) => () => {
    leave()
    what(id)
  }
  const title = t?.kind === 'couch' ? 'On the couch' : 'Task'
  if (!t || !live) return <Sheet title={title} short onClose={onClose}><p className="empty">This one is gone: it was deleted on another device.</p></Sheet>
  return (
    <Sheet title={title} short className="task-sheet" onClose={leave}>
      {t.kind === 'couch' ? <CouchBody s={s} x={t.it} go={go} /> : t.it.doneAt !== null || isThrown(t.it) ? <OverBody s={s} e={t.it} go={go} /> : <EntryBody s={s} e={t.it} seen={seen} go={go} />}
    </Sheet>
  )
}

type State = ReturnType<typeof current>
type Go = (what: (id: string) => void) => () => void

const isThrown = (e: Entry): e is TrashedEntry => 'deletedAt' in e

function EntryBody({ s, e, seen, go }: { s: State; e: Entry; seen: Seen | null; go: Go }) {
  const now = useNow(30_000)
  const [armed, yes] = useArm()
  // What it says about the desk is read as it opens: a Start here must not read On the desk now as the sheet leaves.
  const onDesk = s.desk.status !== 'idle' && onDeskId(s) === e.id
  const update = (patch: Extract<Parameters<typeof act>[0], { type: 'entry/update' }>['patch']) => act({ type: 'entry/update', id: e.id, patch })
  const crop = entryTomatoes(s, e.id, now)
  const sections = sectionsOf(s, e.ledgerId)
  return (
    <>
      <Title value={e.title} max={TITLE_MAX} onKeep={(title) => update({ title })} />
      <ByGuest e={e} />
      <div className="task-acts">
        {runningOn(s, e.id)
          ? <button type="button" className="btn white" disabled><Play size={18} weight="fill" />On the desk now</button>
          : <button type="button" className="btn white" data-field="go" onClick={go(startTask)}><Play size={18} weight="fill" />{onDesk ? 'Go on with it' : 'Start now'}</button>}
        <button type="button" className="btn" data-field="clear" onClick={go(clearTask)}><Check size={18} />Clear</button>
        {!onDesk && <button type="button" className="btn" data-field="later" onClick={go(putOff)}><SunHorizon size={18} />{isPutOff(e, now) ? 'Today' : 'Tomorrow'}</button>}
      </div>
      <TalkOf e={e} />
      <Next t={e} />
      <Checklist t={e} />
      <Notes t={e} />
      <Days e={e} now={now} tz={s.settings.calendar.tz} update={update} />
      <AtPlace s={s} e={e} set={(place) => update({ place })} />
      {!!e.filled?.length && (
        <p className="help task-filled">
          <Robot size={16} aria-hidden /> <span>Filled in by the AI: {filledNames(e)}.</span>
          <button type="button" className="btn small" data-field="unfill" onClick={() => { tap(); act({ type: 'entry/unfill', id: e.id }) }}>Take it off</button>
        </p>
      )}
      <div className="task-pair">
        <div>
          <label className="label" htmlFor="task-ledger">Ledger</label>
          <select id="task-ledger" className="field" value={e.ledgerId ?? ''} onChange={(ev) => { const to = ev.target.value; if (to === CHORES) go(toChores)(); else if (to === COUCH) go(toCouch)(); else update({ ledgerId: to || null }) }}>
            <option value="">Tray</option>
            {s.ledgers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            <option value={COUCH}>Couch</option>
            {/* Its time on the desk belongs to a task, and no two chores have one name. */}
            {!onDesk && !everOn(s, e.id) && !choreNamed(choresOf(s), choreTitle(e.title)) && <option value={CHORES}>Chores</option>}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="task-est">Estimate, minutes</label>
          <Kept id="task-est" data-field="takes" className="field num" numeric value={e.estimateMin ? String(e.estimateMin) : ''} placeholder="None" onKeep={(v) => update({ estimateMin: Number(v) > 0 ? Number(v) : null })} />
        </div>
        {sections.length > 0 && (
          <div className="is-wide">
            <label className="label" htmlFor="task-section">Section</label>
            <select id="task-section" data-field="section" className="field" value={sectionOf(s, e)?.id ?? ''} onChange={(ev) => { tap(); update({ sectionId: ev.target.value || null }) }}>
              <option value="">None</option>
              {sections.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </div>
        )}
      </div>
      <Waits s={s} e={e} />
      <Tags s={s} e={e} />
      <Cues t={e} hint="after 20 minutes: read the hint" />
      <Place s={s} e={e} seen={seen} />
      <div className="menu task-end">
        <button type="button" data-field="twin" onClick={go((id) => { act({ type: 'entry/duplicate', id }); showToast(`Copied: ${e.title}`, { name: e.title }) })}><CopySimple size={20} />Make a copy</button>
        <button type="button" data-field="copy" onClick={() => { tap(); void navigator.clipboard.writeText(tasksMarkdown(current(), { only: [e.id], days: false })).then(() => showToast('Copied as text'), () => refuse()) }}><Copy size={20} />Copy as text</button>
        <KeepAsRecipe e={e} />
        <button type="button" className="danger" data-armed={armed || undefined} onClick={() => { if (yes()) go(deleteTask)() }}>
          <Trash size={20} />{armed ? (crop >= 0.1 ? 'Delete: its tomatoes go too' : 'Tap again to delete') : 'Delete'}
        </button>
      </div>
    </>
  )
}

/** One that is over: cleared, or in the trash. What it took, what was written on it, and the way back; nothing of it is changed here. */
function OverBody({ s, e, go }: { s: State; e: Entry; go: Go }) {
  const now = useNow(60_000)
  const [armed, yes] = useArm()
  const thrown = isThrown(e)
  const took = tookOf(s, { id: e.id, kind: 'entry' }, now)
  const ledger = s.ledgers.find((l) => l.id === e.ledgerId)
  const steps = e.subtasks ?? []
  const at = (t: number) => dayTimeLabel(t, Intl.DateTimeFormat().resolvedOptions().timeZone)
  const count = tomatoLabel(took.tomatoes)
  return (
    <>
      <p className="task-name"><Linked text={e.title} /></p>
      <p className="ledger-line over-ledger"><LedgerDot ledger={ledger} />{placeInShelf(s, e)}</p>
      <p className="help">
        {thrown ? `Deleted ${at(e.deletedAt)}, ${daysLeftSaid(daysLeft(e.deletedAt, now))}.` : `Cleared ${at(e.doneAt!)}.`}{' '}
        {took.ms >= 60_000 ? `${span(took.ms)} at the desk, ${count} ${count === '1' ? 'tomato' : 'tomatoes'}.` : 'No time at the desk.'}
      </p>
      <div className="task-acts">
        {thrown
          ? <button type="button" className="btn white" data-field="go" onClick={go(restoreTask)}><ArrowCounterClockwise size={18} />Put it back</button>
          : <button type="button" className="btn white" data-field="go" onClick={go(reopenTask)}><ArrowCounterClockwise size={18} />Open it again</button>}
      </div>
      {!!e.notes?.trim() && <><h3 className="section-title">Notes</h3><p className="past-notes"><Linked text={e.notes} /></p></>}
      {steps.length > 0 && (
        <>
          <h3 className="section-title">Checklist<span className="num">{steps.filter((x) => x.done).length}/{steps.length}</span></h3>
          <ul className="past-steps">{steps.map((x) => <li key={x.id} className={x.done ? 'is-done' : ''}>{x.done ? <Check size={14} weight="bold" /> : <Minus size={14} />}<span>{x.text}{x.done && <span className="sr-only">, done</span>}</span></li>)}</ul>
        </>
      )}
      {!!e.files?.length && <><h3 className="section-title">Pictures and files</h3><Files task={e} onLook={(f) => lookAt(e.id, f)} fixed /></>}
      <div className="menu task-end">
        {/* Out of the trash there is no way back, so that one asks; into it there is an Undo. */}
        <button type="button" className="danger" data-armed={armed || undefined} onClick={() => { if (!thrown) return go(deleteTask)(); if (yes()) go((id) => act({ type: 'trash/drop', id }))() }}>
          <Trash size={20} />{!thrown ? 'Delete' : armed ? 'Tap again: it goes for good' : 'Delete for good'}
        </button>
      </div>
    </>
  )
}

function CouchBody({ s, x, go }: { s: State; x: LeisureItem; go: Go }) {
  const [armed, yes] = useArm()
  const onDesk = s.desk.status !== 'idle' && onDeskId(s) === x.id
  if (x.archivedAt !== null) {
    return (
      <>
        <p className="task-name"><Linked text={x.title} /></p>
        <p className="help">{x.doneAt ? `Cleared ${dayTimeLabel(x.doneAt, s.settings.calendar.tz)}.` : 'Taken off the list.'}</p>
        <div className="task-acts"><button type="button" className="btn white" data-field="go" onClick={go(reopenTask)}><ArrowCounterClockwise size={18} />Back on the list</button></div>
      </>
    )
  }
  return (
    <>
      <Title value={x.title} max={120} onKeep={(title) => act({ type: 'leisure/update', id: x.id, patch: { title } })} />
      <div className="task-acts">
        {runningOn(s, x.id)
          ? <button type="button" className="btn white" disabled><Play size={18} weight="fill" />On the desk now</button>
          : <button type="button" className="btn white" data-field="go" onClick={go(startTask)}><Play size={18} weight="fill" />{onDesk ? 'Go on with it' : 'Sit down now'}</button>}
        <button type="button" className="btn" data-field="clear" onClick={go(clearTask)}><Check size={18} />Clear</button>
      </div>
      <Next t={x} />
      <Checklist t={x} />
      <Notes t={x} />
      <Cues t={x} hint="after 2 hours: back to work" />
      <div className="menu task-end">
        {/* What is on the desk is not taken off the list under it; stand down first. */}
        <button type="button" className="danger" disabled={onDesk} data-armed={armed || undefined} onClick={() => { if (yes()) go(deleteTask)() }}>
          <Trash size={20} />{onDesk ? 'Stand down to remove it' : armed ? 'Tap again to remove it' : 'Remove from the list'}
        </button>
      </div>
    </>
  )
}

/** The name, as large as a heading and typed in where it stands. */
function Title({ value, max, onKeep }: { value: string; max: number; onKeep: (title: string) => void }) {
  return <Kept className="field task-name" data-field="title" label="Title" value={value} max={max} onKeep={(v) => { const title = v.replace(/\s+/g, ' ').trim(); if (!title) return false; onKeep(title) }} />
}

type Has = { id: string; title: string; files?: FileRef[]; notes?: string; subtasks?: Subtask[]; cues?: string[]; next?: string }

/** Where one left off, in a line. The timer says it the next time this is on. */
function Next({ t }: { t: Has }) {
  return (
    <>
      <h3 className="section-title">Next</h3>
      <Kept className="field is-line" label="Next, where you left off" data-field="next" value={t.next ?? ''} max={200} placeholder="Where you left off, for when you come back" onKeep={(text) => act({ type: 'entry/next', id: t.id, text: text.replace(/\s+/g, ' ') })} />
    </>
  )
}

/** Words that go across ledgers, typed as one writes them, and the ones used most to tap. */
function Tags({ s, e }: { s: State; e: Entry }) {
  const has = e.tags ?? []
  const set = (tags: string[]) => act({ type: 'entry/update', id: e.id, patch: { tags } })
  const more = tagsOf(s).filter((x) => !has.includes(x.tag)).slice(0, 6)
  return (
    <>
      <h3 className="section-title" id="task-tags">Tags</h3>
      <Kept className="field is-line" label="Tags" data-field="tags" value={has.map((x) => `#${x}`).join(' ')} placeholder="phone, errand" onKeep={(text) => set(typedTags(text))} />
      {(has.length > 0 || more.length > 0) && (
        <div className="cal-chips" role="group" aria-labelledby="task-tags">
          {has.map((x) => <button key={x} type="button" className="cal-chip pick" aria-pressed onClick={() => { tap(); set(has.filter((y) => y !== x)) }}>{x}</button>)}
          {more.map((x) => <button key={x.tag} type="button" className="cal-chip pick" aria-pressed={false} onClick={() => { tap(); set([...has, x.tag]) }}>{x.tag}</button>)}
        </div>
      )}
    </>
  )
}

/** What keeps it from going on: with that it is out of the flow, and back once the task it waits for is done or somebody says so. */
function Waits({ s, e }: { s: State; e: Entry }) {
  const is = e.wait ? waitSaid(s, e.wait) : ''
  const set = (text: string) => act({ type: 'entry/update', id: e.id, patch: { wait: typedWait(current(), e.id, text, Date.now()) } })
  const chip = (label: string, on: boolean, text: string) => <button key={label} type="button" className="cal-chip pick" aria-pressed={on} onClick={() => { tap(); set(text) }}>{label}</button>
  return (
    <>
      <h3 className="section-title" id="task-waits">Waits for{e.wait && <span>out of the flow</span>}</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-waits">
        {chip('Nothing', !e.wait, '')}
        {chip('A reply', e.wait?.said === 'a reply', 'for a reply')}
        {chip('Someday', e.wait?.kind === 'someday', 'someday')}
      </div>
      <Kept className="field is-line" label="Waits for" data-field="wait" value={is} max={160} placeholder="Or say what, or another task's name" onKeep={(text) => { if (text.trim() !== is) set(text) }} />
    </>
  )
}

function Notes({ t }: { t: Has }) {
  return (
    <>
      <h3 className="section-title">Notes</h3>
      <Kept className="field task-notes" data-field="note" label="Notes" lines value={t.notes ?? ''} max={NOTES_MAX} placeholder="Anything to know about it" onKeep={(text) => act({ type: 'entry/note', id: t.id, text })} />
      <LinkStrip of={[t.title, t.notes, ...(t.subtasks ?? []).map((x) => x.text)]} />
      <Files task={t} onLook={(f) => lookAt(t.id, f)} />
    </>
  )
}

function Checklist({ t }: { t: Has }) {
  const steps = t.subtasks ?? []
  const done = steps.filter((x) => x.done).length
  const add = (lines: string[]) => actAll(lines.map((text) => ({ type: 'entry/subtask-add', id: t.id, text })))
  return (
    <>
      <h3 className="section-title">Checklist{steps.length > 0 && <span className="num" aria-label={`${done} of ${steps.length} done`}>{done}/{steps.length}</span>}</h3>
      <div className="list steps">
        <AnimatePresence initial={false}>
          {steps.map((x) => (
            <Line key={x.id} className={x.done ? 'is-done' : ''}>
              <button type="button" className="chore-tick" role="checkbox" aria-checked={x.done} aria-label={x.text} onClick={() => act({ type: 'entry/subtask-toggle', id: t.id, subId: x.id })}><i><Check size={15} weight="bold" /></i></button>
              {/* Emptied, it is a step nobody wants any more. */}
              <Kept className="line-box" label={`Step: ${x.text}`} value={x.text} max={160} onKeep={(text) => act(text.trim() ? { type: 'entry/subtask-edit', id: t.id, subId: x.id, text } : { type: 'entry/subtask-delete', id: t.id, subId: x.id })} />
              <button type="button" className="btn" aria-label={`Delete the step ${x.text}`} onClick={() => act({ type: 'entry/subtask-delete', id: t.id, subId: x.id })}><X size={16} /></button>
            </Line>
          ))}
        </AnimatePresence>
        <AddLine label="A new step" data-field="step" placeholder="A step" onAdd={(text) => add([text])} onPaste={(text) => { if (!isList(text)) return false; add(listLines(text)); return true }} />
      </div>
    </>
  )
}

/** Context switch rules: when to leave this for something else, in the person's own words. */
function Cues({ t, hint }: { t: Has; hint: string }) {
  const cues = t.cues ?? []
  return (
    <>
      <h3 className="section-title">Switch when</h3>
      <div className="list">
        {cues.map((c, i) => (
          <Line key={`${i}-${c}`} className="is-cue">
            <Kept className="line-box" label={`Rule: ${c}`} value={c} max={160} onKeep={(text) => act(text.trim() ? { type: 'entry/cue-edit', id: t.id, index: i, text } : { type: 'entry/cue-delete', id: t.id, index: i })} />
            <button type="button" className="btn" aria-label={`Delete the rule ${c}`} onClick={() => act({ type: 'entry/cue-delete', id: t.id, index: i })}><X size={16} /></button>
          </Line>
        ))}
        <AddLine label="A new rule" data-field="cue" placeholder={`A rule: ${hint}`} onAdd={(text) => act({ type: 'entry/cue-add', id: t.id, text })} />
      </div>
    </>
  )
}

const Line = ({ className, children }: { className?: string; children: ReactNode }) => (
  <motion.div className={`row chore-line ${className ?? ''}`} initial={{ opacity: 0.3, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, minHeight: 0, transition: { duration: 0.18 } }} transition={spring}>{children}</motion.div>
)

const capital = (x: string) => x[0].toUpperCase() + x.slice(1)

/** iOS's own picker for a day, saying what it is for while it is empty. */
const When = ({ type, label, hint, value, onChange, 'data-field': field }: { 'data-field'?: string; type: 'date' | 'datetime-local'; label: string; hint: string; value: string; onChange: (value: string) => void }) => (
  <div className={`when-box ${value ? '' : 'is-empty'}`} data-hint={hint}><input data-field={field} className="field num" type={type} aria-label={label} value={value} onChange={(ev) => onChange(ev.target.value)} /></div>
)

/** When it is due and the first day it may be planned on: a tap for the days said most, a field for the rest. */
function Days({ e, now, tz, update }: { e: Entry; now: number; tz: string; update: (patch: { due?: number | null; notBefore?: number | null; remindAt?: number | null; alarm?: boolean; repeat?: ChoreRepeat | null; level?: Level | null; rush?: boolean; offCalendar?: boolean }) => void }) {
  const [no, setNo] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const leave = useAlarmLeave()
  const { settings } = current()
  // One that has nothing to ring at is no alarm: its switch comes with the time.
  const alarmAt = ringOfTask(e, { settings }, now)
  const words = !e.alarm ? 'Through silent mode, until you answer it' : !settings.reminders.on ? 'Reminders are off in Settings, so nothing rings.' : alarmWords(leave) ?? 'It rings through silent mode, until you answer it.'
  const days = daysOffered(now, tz)
  const today = days[0].day
  const due = e.due != null ? toFields(e.due, tz) : null
  const first = isPutOff(e, now) ? e.notBefore! : null
  const chip = (label: string, on: boolean, act: () => void) => <button key={label} type="button" className="cal-chip pick" aria-pressed={on} onClick={() => { tap(); setNo(null); act() }}>{label}</button>
  const setDue = (value: string) => {
    const [date, time] = value.split('T')
    const at = value ? fromFields(date ?? '', time ?? '', tz, e.due ?? undefined) : null
    if (value && at === null) return
    if (at !== (e.due ?? null)) update({ due: at })
  }
  const rings = e.remindAt && e.remindAt > now ? toFields(e.remindAt, tz) : null
  const setRings = (value: string) => {
    const [date, time] = value.split('T')
    const at = value ? fromFields(date ?? '', time ?? '', tz) : null
    if (value && at === null) return
    if (at !== null && at <= now) {
      refuse()
      return setNo('That time has gone by.')
    }
    setNo(null)
    update({ remindAt: at })
  }
  // A first day past its due is one the account would drop: the due goes along with a tap on a day, and a date typed says why not.
  const setFirst = (value: string) => {
    const day = value ? fromFields(value, '00:00', tz) : null
    if (value && day === null) return
    if (day !== null && e.due != null && day > e.due) {
      refuse()
      return setNo(`It is due before that, ${dueLabel(e.due, now, tz)}. Move the due first.`)
    }
    setNo(null)
    update({ notBefore: day !== null && day <= today ? null : day })
  }
  return (
    <>
      <h3 className="section-title" id="task-due">Due{e.due != null && <span className={e.due < now ? 'chore-late' : undefined}>{dueLabel(e.due, now, tz)}{e.due < now ? ', late' : ''}</span>}</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-due">
        {days.map((d) => chip(d.label, e.due === endOf(d.day, tz), () => update({ due: endOf(d.day, tz) })))}
        {chip('None', e.due == null, () => update({ due: null }))}
      </div>
      <When type="datetime-local" label="Due, day and time" data-field="due" hint="Another day, or a time" value={due ? `${due.date}T${due.time}` : ''} onChange={setDue} />
      <h3 className="section-title" id="task-often">Comes back{e.repeat && <span>{oftenSaid(e.repeat)}</span>}</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-often">
        {chip('Once', !e.repeat, () => { setPicking(false); update({ repeat: null }) })}
        {oftenOffered(e, now, tz).map((o) => chip(o.label, oftenSaid(e.repeat) === oftenSaid(o.repeat), () => update({ repeat: o.repeat })))}
        <button type="button" className="cal-chip pick" aria-expanded={picking} data-field="often" onClick={() => { tap(); setPicking(!picking) }}>Other</button>
      </div>
      {picking && <RepeatPicker value={e.repeat ?? null} due={e.due ? dayAt(e.due, tz) : null} today={dayAt(now, tz)} from="This one is for" onChange={(w) => update({ repeat: w.repeat, ...(w.due && w.repeat ? { due: epochOf({ day: w.due, min: e.due ? wallClock(e.due, tz).minutes : null }, tz), notBefore: w.due > dayAt(now, tz) ? epochOf({ day: w.due, min: null }, tz, 'start') : null } : {}) })} />}
      {e.repeat && <button type="button" className="btn task-skip" data-field="skip" onClick={() => { tap(); skipTask(e.id) }}><SkipForward size={18} />Skip this one</button>}
      <h3 className="section-title" id="task-first">Not before{first !== null && <span>{shortDate(startOfDayIn(first, tz), tz)}</span>}</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-first">
        {chip('Any day', first === null, () => update({ notBefore: null }))}
        {days.slice(1).map((d) => chip(d.label, first !== null && startOfDayIn(first, tz) === d.day, () => update(putOffTo(e, d.day, tz).patch)))}
      </div>
      <When type="date" data-field="from" label="Not before, a day" hint="Another day" value={first !== null ? toFields(first, tz).date : ''} onChange={setFirst} />
      {no && <p className="error" role="status">{no}</p>}
      <h3 className="section-title" id="task-rings">Remind me{ringsAt(e, now, tz) && <span>{ringsAt(e, now, tz)}</span>}</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-rings">
        {chip('No', !ringsAt(e, now, tz), () => update({ remindAt: null }))}
        {ringsOffered(now, tz, current().settings.reminders.morningMin).map((d) => chip(d.label, e.remindAt === d.at, () => update({ remindAt: d.at })))}
      </div>
      <When type="datetime-local" label="Remind me, day and time" data-field="remind" hint="Another time" value={rings ? `${rings.date}T${rings.time}` : ''} onChange={setRings} />
      {(e.alarm || alarmAt !== null) && (
        <div className="list task-switches">
          <div className="row" data-field="alarm"><Alarm size={20} /><span className="row-main"><span className="row-title">As an alarm{alarmAt !== null && !e.remindAt ? `, ${ringSaid(alarmAt, now, tz).replace(/^, rings /, '')}` : ''}</span><span className="row-sub wrap">{words}</span></span><Toggle on={!!e.alarm} onChange={(alarm) => { update({ alarm }); if (alarm) void askAlarm() }} label="Ring as an alarm" /></div>
        </div>
      )}
      <h3 className="section-title" id="task-level">Priority</h3>
      <div className="cal-chips" role="group" aria-labelledby="task-level" data-field="level">
        {chip('None', !e.level, () => update({ level: null }))}
        {LEVELS.map((l) => <button key={l} type="button" className="cal-chip pick" aria-pressed={e.level === l} aria-label={capital(levelSaid(l))} onClick={() => { tap(); update({ level: l }) }}><Flag size={14} weight="fill" aria-hidden />{l}</button>)}
      </div>
      <p className="help task-level-help">1 matters most. The calendar goes by it between two that are due at the same time.</p>
      <div className="list task-switches">
        <div className="row"><span className="row-main"><span className="row-title">Up next</span><span className="row-sub wrap">Planned ahead of everything that is due</span></span><Toggle on={!!e.rush} onChange={(rush) => update({ rush })} label="Up next, ahead of every due" /></div>
        <div className="row" data-field="off"><span className="row-main"><span className="row-title">On the calendar</span><span className="row-sub wrap">Off, the plan gives it no time</span></span><Toggle on={!e.offCalendar} onChange={(on) => update({ offCalendar: !on })} label="On the calendar" /></div>
      </div>
    </>
  )
}

/** Where it stands among everything there is to do, and in the list it was opened from, and its way up and down. */
function Place({ s, e, seen }: { s: State; e: Entry; seen: Seen | null }) {
  const flow = openFlow(s)
  // On its ledger's page it goes by the headings there: past the last under one, it stands first under the next.
  const paged = onItsPage(s, e, seen)
  const p = placeOf(flow, e.id, paged ? seenUnder(s, e) : seen)
  if (!p || (p.of < 2 && !paged)) return null
  const to = (toIndex: number) => { tap(); act({ type: 'entry/move', id: e.id, toIndex }) }
  const past = (toIndex: number | null): Action[] => (toIndex === null ? [] : [{ type: 'entry/move', id: e.id, toIndex }])
  const [up, down] = paged ? [stepOn(s, e, -1), stepOn(s, e, 1)] : [past(p.up), past(p.down)]
  const go = (actions: Action[]) => { tap(); actAll(actions) }
  return (
    <>
      <h3 className="section-title">In the flow</h3>
      <p className="help task-place" aria-live="polite">{p.words}</p>
      <div className="task-acts even is-place">
        <button type="button" className="btn" disabled={p.index === 0} onClick={() => to(0)}><ArrowLineUp size={18} />First</button>
        <button type="button" className="btn" disabled={!up.length} onClick={() => go(up)}><ArrowUp size={18} />Earlier</button>
        <button type="button" className="btn" disabled={!down.length} onClick={() => go(down)}><ArrowDown size={18} />Later</button>
        <button type="button" className="btn" disabled={p.index === p.of - 1} onClick={() => to(p.of - 1)}><ArrowLineDown size={18} />Last</button>
      </div>
    </>
  )
}
