import { useEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ArrowDown, ArrowUp, CaretDown, CaretRight, DotsThree, PencilSimple, Plus, Trash } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { SECTION_LONG, sectionRefused, sectionsOf, type Ledger, type Section } from '@core/index'
import { useLeave } from '../../renderer/src/lib/useLeave'
import { isEnter } from '../../shared/ime'
import { captured, tap } from '../feel'
import { tasksSaid } from '../marks'
import { foldSection } from '../sections'
import { act, current, useMayorly } from '../store'
import { showToast } from '../toast'
import { nudge, Sheet, useWhileUp } from './parts'

// The headings of a ledger's page (sections.ts): the heading among its rows, what can be done with one, and the line that
// makes another.

/** A tap on its name folds what stands under it, on this phone alone; the dots have the rest. `onMore` missing: rows are being marked, and nothing else is done meanwhile. */
export function SectionHead({ section, count, folded, onMore }: { section: Section; count: number; folded: boolean; onMore?: () => void }) {
  return (
    <div className={`sec-head ${count ? '' : 'is-empty'}`}>
      <h2>
        <button type="button" className="sec-name" aria-expanded={!folded} onClick={() => { tap(); foldSection(section.id, !folded) }}>
          <span>{section.name}</span>
          {folded ? <CaretRight size={14} weight="bold" aria-hidden /> : <CaretDown size={14} weight="bold" aria-hidden />}
          <span className="num sec-count" aria-hidden>{count || ''}</span>
          <span className="sr-only">, {count ? tasksSaid(count) : 'no tasks'}</span>
        </button>
      </h2>
      {onMore && <motion.button type="button" className="btn icon-btn sec-more" aria-label={`More about ${section.name}`} aria-haspopup="dialog" onClick={() => { tap(); onMore() }} whileTap={{ scale: 0.9 }}><DotsThree size={22} weight="bold" /></motion.button>}
    </div>
  )
}

/** What can be done with a section. `onAdd` is called within the tap, for the keyboard to come up with the box it puts the cursor in. */
export function SectionSheet({ ledger, id, onAdd, onClose }: { ledger: Ledger; id: string; onAdd: (section: Section) => void; onClose: () => void }) {
  const s = useMayorly()
  const live = sectionsOf(s, ledger.id)
  // As it was while it was up: taken off, it slides away with its name still on it.
  const { list, at, count } = useWhileUp({ list: live, at: live.findIndex((x) => x.id === id), count: s.entries.filter((e) => e.sectionId === id && e.doneAt === null).length })
  const [naming, setNaming] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const section = list[at]
  if (!section) return <Sheet title="Section" short onClose={onClose}><p className="empty">This one is gone: it was taken off on another device.</p></Sheet>
  const move = (to: number) => { tap(); act({ type: 'section/move', ledgerId: ledger.id, id, to }) }
  const rename = () => {
    flushSync(() => setNaming(true))
    box.current?.focus()
    box.current?.select()
  }
  return (
    <Sheet title={section.name} label="Section" short onClose={onClose}>
      <p className="help sec-place" aria-live="polite">{list.length > 1 ? `${at + 1} of ${list.length} sections in ${ledger.name}` : `The one section in ${ledger.name}`}</p>
      <div className="menu">
        <button type="button" onClick={() => onAdd(section)}><Plus size={20} />Add a task here</button>
        {!naming && <button type="button" onClick={() => { tap(); rename() }}><PencilSimple size={20} />Rename</button>}
      </div>
      {naming && <NameBox boxRef={box} label={`A name for ${section.name}`} first={section.name} refused={(name) => sectionRefused({ ...ledger, sections: live }, name, id)} onName={(name) => { setNaming(false); if (name === section.name) return; act({ type: 'section/rename', ledgerId: ledger.id, id, name }); captured() }} />}
      <div className="menu sec-moves">
        <button type="button" disabled={at === 0} onClick={() => move(at - 1)}><ArrowUp size={20} />Move up</button>
        <button type="button" disabled={at === list.length - 1} onClick={() => move(at + 1)}><ArrowDown size={20} />Move down</button>
        <button type="button" className="danger" onClick={() => { tap(); onClose(); removeSection(ledger.id, section) }}><Trash size={20} />{count ? `Remove, its ${count === 1 ? 'task stays' : 'tasks stay'}` : 'Remove'}</button>
      </div>
    </Sheet>
  )
}

/** The heading goes and the tasks stay, under none; Undo puts it back where it was, with those it had. */
export function removeSection(ledgerId: string, section: Section) {
  const was = current()
  const to = sectionsOf(was, ledgerId).findIndex((x) => x.id === section.id)
  if (to < 0) return
  // Those that were cleared as well: opened again, one of them stands where it did.
  const entries = was.entries.filter((e) => e.sectionId === section.id).map((e) => e.id)
  act({ type: 'section/remove', ledgerId, id: section.id })
  const open = was.entries.filter((e) => e.sectionId === section.id && e.doneAt === null).length
  showToast(`Removed ${section.name}${open ? `. Its ${open === 1 ? 'task stays' : `${tasksSaid(open)} stay`}` : ''}`, {
    name: section.name,
    undo: () => act({ type: 'section/add', ledgerId, name: section.name, to, id: section.id, entries }),
    still: () => { const l = current().ledgers.find((x) => x.id === ledgerId); return !!l && !sectionRefused(l, section.name) },
  })
}

/** A name typed for a section, taken with Return, as the box is left and as it goes; one it cannot have says why and stays to be changed. */
function NameBox({ label, first = '', placeholder, boxRef, refused, onName }: { label: string; first?: string; placeholder?: string; boxRef?: RefObject<HTMLInputElement | null>; refused: (name: string) => string | null; onName: (name: string) => void }) {
  const [text, setText] = useState(first)
  const [no, setNo] = useState<string | null>(null)
  const line = useRef<HTMLLabelElement>(null)
  /** Typed and not taken yet, so that Return and the blur behind it take it once. */
  const owed = useRef<string | null>(null)
  const keep = () => {
    const name = owed.current?.trim() ?? null
    if (name === null || (!name && !first)) return
    const why = refused(name)
    if (why) {
      nudge(line.current)
      return setNo(why)
    }
    owed.current = null
    onName(name)
    if (first) return
    setText('')
    setMade((n) => n + 1)
  }
  useLeave(() => { const name = owed.current?.trim(); if (name && !refused(name)) onName(name) })
  // Each one made puts the line for the next further down, and why one was refused stands under it: both are kept in view.
  const [made, setMade] = useState(0)
  const all = useRef<HTMLDivElement>(null)
  useEffect(() => { if ((made || no) && all.current?.contains(document.activeElement)) all.current.scrollIntoView({ block: 'nearest' }) }, [made, no])
  return (
    <div ref={all} className="sec-name-box">
      <label ref={line} className={`row add-line ${first ? 'sec-rename' : 'sec-new'}`}>
        {first ? <PencilSimple size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
        <input
          ref={boxRef} value={text} aria-label={label} placeholder={placeholder} maxLength={SECTION_LONG} enterKeyHint="done" autoComplete="off" onBlur={keep}
          onChange={(e) => { owed.current = e.target.value; setText(e.target.value); setNo(null) }}
          onKeyDown={(e) => { if (isEnter(e)) { e.preventDefault(); if (owed.current === null && first) onName(first); else keep() } }}
        />
      </label>
      {no && <p className="error" role="alert">{no}</p>}
    </div>
  )
}

/** The quiet line at the foot of a ledger's page: one more heading, the last of them. */
export function NewSection({ ledger }: { ledger: Ledger }) {
  return <NameBox label="New section" placeholder="New section" refused={(name) => sectionRefused(ledger, name)} onName={(name) => { act({ type: 'section/add', ledgerId: ledger.id, name }); captured() }} />
}
