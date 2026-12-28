import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { motion } from 'motion/react'
import { Check, Plus, X } from '@phosphor-icons/react'
import { blockView, type Entry, type MayorlyState } from '@core/index'
import { bridge } from '../bridge'
import { dispatch, useMayorly } from '../store'
import { isEnter } from '../../../shared/ime'
import { useDialog } from '../lib/a11y'
import { useDraft } from '../lib/useDraft'
import { useLeave } from '../lib/useLeave'

// The quick drawer: what is on the desk, with room to write under it. A task and a couch
// item alike get their context switch rules, a few lines of notes and a checklist. It hangs
// beside the pet, never the whole deck. Esc, a click outside or losing focus closes it.
// On a Mac it is the shell's own window (?drawer), so the pet's window never changes.

export function DrawerApp() {
  const s = useMayorly()
  if (!s) return null
  return <Drawer s={s} close={() => bridge.closeDrawer()} />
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
            <h2 className="drawer-title">{leisure.title}</h2>
          </header>
          <SwitchWhen task={leisure} example="one game, then the desk" />
          <NotesAndSteps task={leisure} />
        </>
      ) : entry ? (
        <>
          <header className="drawer-head">
            <span className="drawer-kicker caps">{ledger?.code ?? 'Tray'}</span>
            <h2 className="drawer-title">{entry.title}</h2>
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
          <p className="drawer-empty">{v ? 'Ledger time, no entry: nothing to write under.' : 'Deploy something first; the drawer is for what is on the desk.'}</p>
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
      />
    </>
  )
}

/** Notes and a checklist, the same under an entry and a couch item. */
export function NotesAndSteps({ task, autoFocus = true }: { task: Pick<Entry, 'id' | 'notes' | 'subtasks'>; autoFocus?: boolean }) {
  return (
    <>
      <Notes key={`notes:${task.id}`} id={task.id} text={task.notes ?? ''} />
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
      />
    </>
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
}) {
  const { what, draftOf, items, done, placeholder, autoFocus = true, onAdd, onEdit, onToggle, onDelete } = props
  const [draft, setDraft] = useDraft(draftOf)
  const hint = useId()
  return (
    <ol className="drawer-lines">
      {items.map((text, i) => (
        <li key={i} className={`drawer-line ${done?.[i] ? 'done' : ''}`}>
          {onToggle && (
            <button type="button" className={`drawer-tick ${done?.[i] ? 'on' : ''}`} role="checkbox" aria-checked={!!done?.[i]} aria-label={text} onClick={() => onToggle(i)}>
              {done?.[i] && <Check size={12} weight="bold" />}
            </button>
          )}
          <Line text={text} what={what} onCommit={(t) => onEdit(i, t)} />
          <button type="button" className="icon-btn drawer-x" aria-label={`Remove ${text}`} title="Remove" onClick={() => onDelete(i)}>
            <X size={13} />
          </button>
        </li>
      ))}
      <li className="drawer-line drawer-add">
        <Plus size={13} className="drawer-plus" aria-hidden />
        <input
          autoFocus={autoFocus}
          value={draft}
          placeholder={placeholder}
          aria-label={`Add a ${what}`}
          aria-describedby={hint}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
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

function Line({ text, what, onCommit }: { text: string; what: string; onCommit: (t: string) => void }) {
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
      }}
    />
  )
}
