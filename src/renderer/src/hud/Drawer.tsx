import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { ArrowElbowDownRight, Check, Plus, X } from '@phosphor-icons/react'
import { blockView, type Entry, type MayorlyState } from '@core/index'
import { CueClock } from '../lib/CueClock'
import { bridge } from '../bridge'
import { dispatch, useMayorly } from '../store'
import { isEnter } from '../../../shared/ime'
import { isList, unmarked } from '../../../shared/lines'
import { useDialog } from '../lib/a11y'
import { field, lettered } from '../lib/letters'
import { Letters, lettersBy } from './Letters'
import { Linked, LinkStrip } from '../lib/Linked'
import '../lib/filesDesk'
import { Files } from '../lib/Files'
import { FileView } from '../lib/FileView'
import { useDraft } from '../lib/useDraft'
import { useLeave } from '../lib/useLeave'

// The quick drawer: what is on the desk, with room to write under it. A task and a couch
// item alike get their context switch rules, a few lines of notes and a checklist. It hangs
// beside the pet, never the whole deck. Esc, a click outside or losing focus closes it.
// On a Mac it is the shell's own window (?drawer), so the pet's window never changes.

export function DrawerApp() {
  const s = useMayorly()
  if (!s) return null
  return <><Drawer s={s} close={() => bridge.closeDrawer()} /><Letters on of=".drawer" by={lettersBy(s.settings)} /></>
}

/** `style` places it in the Windows overlay, in the box the Mac gives the drawer's own window. */
export function Drawer({ s, close, style }: { s: MayorlyState; close: () => void; style?: CSSProperties }) {
  const v = blockView(s, Date.now())
  const entry = v?.entry ?? null
  const leisure = v?.block.kind === 'leisure' ? s.leisure.find((x) => x.id === v.block.leisureId) ?? null : null
  const ledger = v?.ledger ?? null
  const box = useRef<HTMLDivElement>(null)
  useDialog(box, { modal: false })

  return (
    <motion.section
      ref={box}
      className="drawer"
      style={style}
      data-hit
      data-files-of={leisure?.id ?? entry?.id}
      {...lettered(true)}
      role="dialog"
      aria-label={`Quick drawer: ${leisure?.title ?? entry?.title ?? v?.block.label ?? 'nothing on the desk'}`}
      tabIndex={-1}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
        e.stopPropagation()
      }}
    >
      {leisure ? (
        <>
          <header className="drawer-head">
            <span className="drawer-kicker caps">Couch</span>
            <h2 className="drawer-title"><Linked text={leisure.title} /></h2>
          </header>
          <SwitchWhen task={leisure} example="one game, then the desk" />
          <NotesAndSteps task={leisure} />
        </>
      ) : entry ? (
        <>
          <header className="drawer-head">
            <span className="drawer-kicker caps">{ledger?.code ?? 'Tray'}</span>
            <h2 className="drawer-title"><Linked text={entry.title} /></h2>
          </header>
          <SwitchWhen task={entry} example="stuck 20 minutes, read the hint" />
          <NotesAndSteps task={entry} />
        </>
      ) : (
        <>
          <header className="drawer-head">
            <span className="drawer-kicker caps">Desk</span>
            <h2 className="drawer-title">{v ? v.block.label : 'Nothing on the desk'}</h2>
          </header>
          <p className="drawer-empty">{v ? 'Ledger time, no entry: nothing to write under.' : 'Start something first; the drawer is for what is on the desk.'}</p>
        </>
      )}
      <footer className="drawer-foot hint-row">
        <span><i className="key">Enter</i> Add</span>
        <span><i className="key">Esc</i> Close</span>
      </footer>
    </motion.section>
  )
}

/** Context switch rules: when to leave this for something else, in your words. The same under an entry and a couch item. */
function SwitchWhen({ task, example }: { task: Pick<Entry, 'id' | 'cues'>; example: string }) {
  const cues = task.cues ?? []
  return (
    <>
      <p className="drawer-label caps">Switch when</p>
      <Lines
        key={task.id}
        draftOf={`rule:${task.id}`}
        what="rule"
        items={cues}
        placeholder={`A rule, in your words: ${example}`}
        onAdd={(text) => dispatch({ type: 'entry/cue-add', id: task.id, text })}
        onEdit={(i, text) => dispatch({ type: 'entry/cue-edit', id: task.id, index: i, text })}
        onDelete={(i) => dispatch({ type: 'entry/cue-delete', id: task.id, index: i })}
        known={(text) => <CueClock text={text} short />}
      />
    </>
  )
}

/** Notes, pictures and files, and a checklist, the same under an entry and a couch item. */
export function NotesAndSteps({ task, autoFocus = true }: { task: Pick<Entry, 'id' | 'title' | 'notes' | 'subtasks' | 'next' | 'files'>; autoFocus?: boolean }) {
  // A couch item is no task: a step of one stays a step.
  const grows = 'ledgerId' in task
  return (
    <>
      <NextStep key={`next:${task.id}`} id={task.id} text={task.next ?? ''} />
      <Notes key={`notes:${task.id}`} id={task.id} text={task.notes ?? ''} />
      <LinkStrip of={[task.title, task.notes, ...(task.subtasks ?? []).map((t) => t.text)]} />
      <Files key={`files:${task.id}`} task={task} View={FileView} />
      <p className="drawer-label caps">Checklist</p>
      <Lines
        key={`steps:${task.id}`}
        draftOf={`step:${task.id}`}
        what="step"
        items={(task.subtasks ?? []).map((t) => t.text)}
        done={(task.subtasks ?? []).map((t) => t.done)}
        placeholder="A step"
        autoFocus={autoFocus}
        onAdd={(text) => dispatch({ type: 'entry/subtask-add', id: task.id, text })}
        onEdit={(i, text) => dispatch({ type: 'entry/subtask-edit', id: task.id, subId: task.subtasks![i].id, text })}
        onToggle={(i) => dispatch({ type: 'entry/subtask-toggle', id: task.id, subId: task.subtasks![i].id })}
        onDelete={(i) => dispatch({ type: 'entry/subtask-delete', id: task.id, subId: task.subtasks![i].id })}
        onMove={(i, to) => dispatch({ type: 'entry/subtask-move', id: task.id, subId: task.subtasks![i].id, to })}
        onGrow={grows ? (i) => dispatch({ type: 'entry/subtask-promote', id: task.id, subId: task.subtasks![i].id }) : undefined}
      />
    </>
  )
}

/** Where one left off, or what comes next: one line, said by the pet as the desk comes back to this. */
function NextStep({ id, text }: { id: string; text: string }) {
  const [value, setValue] = useState(text)
  useEffect(() => setValue(text), [text])
  const commit = () => { if (value.trim() !== text) dispatch({ type: 'entry/next', id, text: value }) }
  useLeave(commit)
  return (
    <label className="drawer-next" title="Said beside the tomato as you come back to this" {...field('next')}>
      <span className="caps">Next</span>
      <input value={value} placeholder="Where you left off, for when you come back" aria-label="Next step, for when you come back" maxLength={160} spellCheck={false}
        onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (isEnter(e)) e.currentTarget.blur() }} />
    </label>
  )
}

function Notes({ id, text }: { id: string; text: string }) {
  const [value, setValue] = useState(text)
  useEffect(() => setValue(text), [text])
  const commit = () => {
    if (value.trim() !== text.trim()) dispatch({ type: 'entry/note', id, text: value })
  }
  // The desk went on to another task, or the drawer closed, with the cursor in here: what was typed is this task's.
  useLeave(commit)
  return (
    <span className="drawer-notes-box" {...field('note')}>
      <textarea
        className="drawer-notes"
        value={value}
        placeholder="Notes"
        aria-label="Notes"
        rows={3}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onBlur={commit}
      />
    </span>
  )
}

/** A short editable list: click a line to edit it, Enter in the last box adds one. */
function Lines(props: {
  /** One of them, in a word: a step, a rule. */
  what: string
  /** Under what a line begun and not added is kept, when the desk goes on to another task or the drawer closes. */
  draftOf: string
  items: string[]
  done?: boolean[]
  placeholder: string
  /** The cursor goes into its last box as it opens; so it does in the drawer. */
  autoFocus?: boolean
  onAdd: (text: string) => void
  onEdit: (i: number, text: string) => void
  onToggle?: (i: number) => void
  onDelete: (i: number) => void
  /** Option with the arrows moves a line. */
  onMove?: (i: number, to: number) => void
  /** A line that grew into a task of its own. */
  onGrow?: (i: number) => void
  /** What is known of a line, behind it. */
  known?: (text: string) => ReactNode
}) {
  const { known, what, draftOf, items, done, placeholder, autoFocus = true, onAdd, onEdit, onToggle, onDelete, onMove, onGrow } = props
  const list = useRef<HTMLOListElement>(null)
  const move = (i: number, by: number) => {
    const to = i + by
    if (!onMove || to < 0 || to >= items.length) return
    onMove(i, to)
    // The cursor goes along with the line.
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLInputElement>('.drawer-text')[to]?.focus())
  }
  const [draft, setDraft] = useDraft(draftOf)
  const hint = useId()
  return (
    <ol className="drawer-lines" ref={list}>
      {items.map((text, i) => (
        <li key={i} className={`drawer-line ${done?.[i] ? 'done' : ''}`}>
          {onToggle && (
            <button type="button" className={`drawer-tick ${done?.[i] ? 'on' : ''}`} role="checkbox" aria-checked={!!done?.[i]} aria-label={text} onClick={() => onToggle(i)}>
              {done?.[i] && <Check size={12} weight="bold" />}
            </button>
          )}
          <Line text={text} what={what} onCommit={(t) => onEdit(i, t)} onMove={onMove && ((by) => move(i, by))} />
          {known?.(text)}
          {onGrow && !done?.[i] && (
            <button type="button" className="icon-btn drawer-x" aria-label={`Make ${text} a task of its own`} title="A task of its own" onClick={() => onGrow(i)}>
              <ArrowElbowDownRight size={13} />
            </button>
          )}
          <button type="button" className="icon-btn drawer-x" aria-label={`Remove ${text}`} title="Remove" onClick={() => onDelete(i)}>
            <X size={13} />
          </button>
        </li>
      ))}
      <li className="drawer-line drawer-add" {...field(what === 'rule' ? 'cue' : 'step')}>
        <Plus size={13} className="drawer-plus" aria-hidden />
        <input
          autoFocus={autoFocus}
          value={draft}
          placeholder={placeholder}
          aria-label={`Add a ${what}`}
          aria-describedby={hint}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            // A list pasted here is that many lines.
            const words = e.clipboardData.getData('text')
            if (!isList(words)) return
            e.preventDefault()
            for (const line of words.split(/\r?\n/).map((x) => unmarked(x).trim()).filter(Boolean).slice(0, 100)) onAdd(line)
          }}
          onKeyDown={(e) => {
            if (isEnter(e) && draft.trim()) {
              e.preventDefault()
              onAdd(draft)
              setDraft('')
            }
          }}
        />
        <span id={hint} hidden>{placeholder}</span>
      </li>
    </ol>
  )
}

function Line({ text, what, onCommit, onMove }: { text: string; what: string; onCommit: (t: string) => void; onMove?: (by: 1 | -1) => void }) {
  const [value, setValue] = useState(text)
  useEffect(() => setValue(text), [text])
  const commit = () => { if (value.trim() && value.trim() !== text) onCommit(value) }
  useLeave(commit)
  return (
    <input
      className="drawer-text"
      value={value}
      aria-label={`Change the ${what}`}
      spellCheck={false}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (isEnter(e)) (e.target as HTMLInputElement).blur()
        if (onMove && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); e.stopPropagation(); commit(); onMove(e.key === 'ArrowDown' ? 1 : -1) }
      }}
    />
  )
}
