import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Reorder } from 'motion/react'
import { ArrowDown, ArrowLeft, ArrowUp, CaretDown, CaretRight, Check, Copy, PencilSimple, Play, Plus, Printer, RowsPlusBottom, X } from '@phosphor-icons/react'
import {
  bySection, completionHistory, dayStats, droppedOn, entrySpentMs, entryTomatoes, ledgerEntries, newSectionId, SECTION_LONG, SECTIONS_MAX, sectionName, sectionOf, sectionRefused, span, steppedBy, todayFrom, weekOf,
  type Action, type Id, type Ledger, type MayorlyState, type Section,
} from '@core/index'
import { takenBack, type Pasted } from '../../../shared/import'
import { isEnter } from '../../../shared/ime'
import { placeAmong } from '../../../shared/ordering'
import { say } from '../lib/a11y'
import { ledgerUp, onHeading, requestShare, takeHeading } from '../lib/deckTab'
import { Drops, useDrop } from '../lib/Drops'
import { fold, useFolded } from '../lib/folded'
import { Glyph } from '../lib/glyphs'
import { landing, linesOf, orderOf, type Line } from '../lib/headings'
import { actionFor, keymapOpen, recordUse } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { lettered } from '../lib/letters'
import { useLineRead } from '../lib/lineRead'
import { lineUnder, listUnder } from '../lib/lineUnder'
import { reveal } from '../lib/listkeys'
import { PartChips } from '../lib/PartChips'
import { printTasks } from '../lib/print'
import { ledgerVars } from '../lib/themes'
import { tip } from '../lib/tips'
import { useDraft } from '../lib/useDraft'
import { useLeave } from '../lib/useLeave'
import { current, dispatch } from '../store'
import { EntryHistory } from './EntryHistory'
import { ShareButton } from './ShareLedger'
import { DragRow, MarkStrip, PlainRow, useTaskList, type TaskList } from './TaskList'
import { Tomatoes } from './Tomatoes'

// Inside one ledger, opened on the Shelf: its open entries, and what was cleared today. Its sections stand in it as headings
// with their tasks under them, tasks with none first. A heading is a row the keys go over like any other, and folds. Without
// a section the page is one list.

/** What a ledger has had this week beside what one would like it to have. It says how far, and never that it is too little. */
export function Aim({ ms, aimMin }: { ms: number; aimMin: number }) {
  return (
    <span className="ledger-week" title="Focus this week, of the hours you would like it to have">
      <i aria-hidden><b style={{ width: `${Math.min(100, (ms / 60_000 / aimMin) * 100)}%` }} /></i>
      <span className="num">{span(ms)} of {span(aimMin * 60_000)} this week</span>
    </span>
  )
}

/** The acts of one press or one drop, all in one step. */
const go = (acts: Action[]): boolean => {
  for (const a of acts) void dispatch(a)
  return acts.length > 0
}

const LEDGER_KEYS = [
  'list.top', 'list.bottom', 'list.clear', 'list.delete', 'list.rename', 'list.mark',
  'list.due', 'list.often', 'list.wait', 'list.estimate', 'list.level', 'list.twin',
  'list.copy', 'list.link', 'list.file', 'list.moveDown', 'list.moveUp', 'list.later',
  'list.new', 'list.section', 'list.restore', 'list.history',
  'shelf.share', 'shelf.focus',
] as const

export function LedgerView({ s, ledger, now, back, edit }: { s: MayorlyState; ledger: Ledger; now: number; back: () => void; edit: () => void }) {
  const [history, setHistory] = useState<string | null>(null)
  const entries = ledgerEntries(s, ledger.id)
  const today = todayFrom(s, now)
  const cleared = s.entries.filter((e) => e.ledgerId === ledger.id && e.doneAt !== null && e.doneAt >= today).sort((a, b) => b.doneAt! - a.doneAt!)
  const ms = dayStats(s, today, now).byLedger.find((b) => b.ledgerId === ledger.id)?.focusMs ?? 0
  const live = s.desk.block?.entryId

  const sections = ledger.sections ?? []
  const folded = useFolded()
  const groups = bySection(s, ledger.id, entries)
  // Its rows and headings, in the order they are dragged into; what waits stands behind the others of its heading, and has no place in the flow.
  const flat = orderOf(groups, folded)
  const [order, setOrder] = useState(flat)
  const flatKey = flat.join()
  useEffect(() => setOrder(flat), [flatKey])
  const lines = linesOf(order, groups, folded)
  const tasks = lines.flatMap((x) => (x.kind === 'task' ? [x.id] : []))
  const headOf = (id: Id | null) => sections.find((x) => x.id === id)

  /** The heading whose name is being typed. */
  const [naming, setNaming] = useState<Id | null>(null)
  /** The box of a new section, and the place it is to have among them. */
  const [writing, setWriting] = useState<number | null>(null)
  /** The box for a new task, under that heading; null is the top of the ledger. */
  const [adding, setAdding] = useState<{ under: Id | null; n: number } | null>(null)
  /** The heading the keys go to as soon as it is on the page. */
  const [want, setWant] = useState<Id | null>(null)

  const put = (id: Id, to: number) => {
    if (!sections.length) {
      // Past the next one of this ledger, wherever that is in the whole flow.
      const toIndex = placeAmong(s, flat, id, to)
      if (toIndex !== null) dispatch({ type: 'entry/move', id, toIndex })
      return
    }
    const next = order.filter((x) => x !== id)
    next.splice(to, 0, id)
    const at = landing(next, id, groups, folded)
    const e = entries.find((x) => x.id === id)
    // One of those that are marked takes the others along under another heading. Under its own it is moved alone, as in the flow.
    const along = e && list.marks.has(id) && (sectionOf(s, e)?.id ?? null) !== at.sectionId ? tasks.filter((x) => list.marks.has(x)) : [id]
    // Dropped on a folded one it is put away in there. The keys of its grip go on with it, so it stays in sight.
    if (!drop.drag && at.sectionId) fold(at.sectionId, false)
    if (!go(droppedOn(s, along, { ledgerId: ledger.id, ...at }))) setOrder(flat)
  }
  /** One place up or down by a key: a task past the next one or over to the next heading, a heading past the next with all under it. */
  const step = (id: Id, by: 1 | -1) => {
    const head = sections.findIndex((x) => x.id === id)
    if (head >= 0) {
      if (sections[head + by]) dispatch({ type: 'section/move', ledgerId: ledger.id, id, to: head + by })
      return
    }
    const g = groups.findIndex((x) => x.tasks.some((e) => e.id === id))
    if (!sections.length) return put(id, flat.indexOf(id) + by)
    // What waits has no place in the flow to give up: it goes from heading to heading.
    const acts = entries.find((e) => e.id === id)?.wait
      ? groups[g + by] ? droppedOn(s, [id], { ledgerId: ledger.id, sectionId: groups[g + by].section?.id ?? null }) : []
      : steppedBy(s, groups.map((x) => ({ ...x, tasks: x.tasks.filter((e) => !e.wait) })), id, by)
    // It is not to go out of sight under the hand that moves it.
    for (const a of acts) if (a.type === 'entry/batch' && a.patch?.sectionId) fold(a.patch.sectionId, false)
    go(acts)
  }
  /** The heading at which something new goes, by the row the keys are on: that heading, or the one its task stands under. */
  const underRow = (id: Id | null): Id | null => headOf(id)?.id ?? ((e) => (e && sectionOf(s, e)?.id) ?? null)(entries.find((e) => e.id === id))
  const write = (under: Id | null) => {
    if (under) fold(under, false)
    setWriting(null)
    // Asked for once more it has the cursor again.
    setAdding((was) => ({ under, n: (was?.n ?? 0) + 1 }))
  }
  const writeSection = (id: Id | null) => {
    setAdding(null)
    // Under what the keys are on: the first of them, where that is a task with none; the last, where they are on nothing.
    setWriting(id === null ? sections.length : sections.findIndex((x) => x.id === underRow(id)) + 1)
  }
  const keepSection = (name: string, more: boolean) => {
    const id = newSectionId(sections, ledger.id, sectionName(name))
    dispatch({ type: 'section/add', ledgerId: ledger.id, name, to: writing ?? sections.length })
    // A new one of a name that was folded once shows what is in it all the same.
    fold(id, false)
    setWant(id)
    if (more) setAdding((was) => ({ under: id, n: (was?.n ?? 0) + 1 }))
  }
  const turn = (id: Id) => {
    fold(id, !folded.has(id))
    list.pick(id)
  }

  // The keyboard: the list keys on the rows and the headings; Backspace back to the shelf, f focuses here.
  const list: TaskList = useTaskList(s, tasks, ({ action, id }) => {
    if (action === 'list.new') return write(underRow(id)), true
    if (action === 'list.section') return writeSection(id), true
    if (id && (action === 'list.moveDown' || action === 'list.moveUp')) return step(id, action === 'list.moveDown' ? 1 : -1), true
    if (action === 'list.history') return setHistory(''), true
    const head = headOf(id)
    if (!head) return false
    if (action === 'list.cues') turn(head.id)
    else if (action === 'list.go' || action === 'list.rename') setNaming(head.id)
    // With tasks marked it is those that go: every key acts on them then.
    else if (action === 'list.delete' && !list.marks.size) dispatch({ type: 'section/remove', ledgerId: ledger.id, id: head.id })
    else return false
    return true
  }, history === null, undefined, (only) => printTasks(s, ledger.name, groups.map((g) => ({ title: g.section?.name ?? null, tasks: g.tasks.filter((e) => !only || only.includes(e.id)) }))), { rows: lines.map((x) => x.id), all: entries.map((e) => e.id) })
  const drop = useDrop(s, list.marks, tasks, put, () => setOrder(flat))
  useEffect(() => {
    if (!want || !order.includes(want)) return
    list.pick(want)
    setWant(null)
  }, [want, order])

  useEffect(() => {
    ledgerUp(ledger.id)
    // Asked for from Do anything or Find: one of its headings, or the box of a new one.
    const take = () => {
      const to = takeHeading(ledger.id)
      if (to === undefined) return
      setHistory(null)
      if (to === null) return setWriting(current()?.ledgers.find((l) => l.id === ledger.id)?.sections?.length ?? 0)
      fold(to, false)
      setWant(to)
      setAdding(null)
    }
    take()
    const off = onHeading(take)
    return () => {
      off()
      ledgerUp(null)
    }
  }, [ledger.id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      const st = current()
      const a = st ? actionFor(e, 'shelf', st.settings) : null
      if (a === 'shelf.back') back()
      else if (a === 'shelf.share') requestShare(ledger.id)
      else if (a === 'shelf.focus') dispatch({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: ledger.id })
      else return
      e.preventDefault()
      recordUse(a)
    }
    if (history !== null) return
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back, ledger.id, history])

  if (history !== null) return <EntryHistory s={s} ledgerId={ledger.id} initialOpen={history} back={() => setHistory(null)} />

  // Under which heading a row that is being dragged has come to stand.
  const into = sections.length > 0 && drop.drag && !drop.over() && drop.drag.row ? landing(order, drop.drag.row, groups, folded).sectionId : null
  const place = new Map(order.map((id, i) => [id, i]))
  // Which one each is under its heading, and of how many, said as it is moved there by the keys of its grip.
  const nth = new Map<Id, number>()
  const many = new Map<Id | null, number>()
  if (sections.length) for (const x of lines) if (x.kind === 'task') {
    const k = (many.get(x.under?.id ?? null) ?? 0) + 1
    many.set(x.under?.id ?? null, k)
    nth.set(x.id, k)
  }
  const rowOf = (x: Extract<Line, { kind: 'task' }>) => {
    const on = live === x.id
    const look = list.look(x.e, on, now)
    if (x.e.wait) return <PlainRow key={x.id} l={list} e={x.e} at={x.n - 1} live={on} now={now} look={look} when="" />
    const said = sections.length ? `${x.under ? `under ${x.under.name}` : 'under no section'}, ${nth.get(x.id)} of ${many.get(x.under?.id ?? null)}` : undefined
    return <DragRow key={x.id} l={list} e={x.e} at={place.get(x.id)!} of={order.length} n={x.n} said={said} live={on} now={now} look={look} drop={drop} />
  }
  /** What stands behind the last task under a heading: the box for one more, and behind that the one for a new section. */
  const foot = (under: Section | null) => (
    <Fragment key={`foot:${under?.id ?? ''}`}>
      {adding && adding.under === (under?.id ?? null) && <AddBox key={adding.n} s={s} ledger={ledger} section={under} done={() => setAdding(null)} />}
      {writing === (under ? sections.indexOf(under) + 1 : 0) && (
        <li className="section-row is-new">
          <NameBox value="" label={`New section in ${ledger.name}`} placeholder="Garden" full={sections.length >= SECTIONS_MAX} refuse={(name) => sectionRefused(ledger, name)} keep={keepSection} done={() => setWriting(null)} />
        </li>
      )}
    </Fragment>
  )
  let under: Section | null = null
  const page = lines.flatMap((x) => {
    if (x.kind === 'task') return [rowOf(x)]
    const before = foot(under)
    under = x.section
    const at = sections.indexOf(x.section)
    return [before, (
      <Reorder.Item
        key={x.id}
        value={x.id}
        dragListener={false}
        layout="position"
        className={`section-row ${list.sel === x.id ? 'is-selected' : ''} ${x.count ? '' : 'is-empty'} ${into === x.id ? 'is-into' : ''}`}
        style={ledgerVars(ledger)}
        data-row={x.id}
        aria-current={list.sel === x.id ? 'true' : undefined}
        onClick={(e: ReactMouseEvent) => { if (!(e.target as HTMLElement).closest('button, input')) list.pick(x.id) }}
      >
        <button type="button" className="icon-btn section-fold" aria-expanded={!x.folded} aria-label={`${x.folded ? 'Open' : 'Fold'} ${x.section.name}`} onClick={() => turn(x.id)} {...tip('list.cues', 'fold the section you are on, or open it')}>
          {x.folded ? <CaretRight size={14} /> : <CaretDown size={14} />}
        </button>
        {naming === x.id
          ? <NameBox value={x.section.name} label="Name of the section" refuse={(name) => sectionRefused(ledger, name, x.id)} keep={(name) => void dispatch({ type: 'section/rename', ledgerId: ledger.id, id: x.id, name })} done={() => setNaming(null)} />
          : <h3 className="section-name ellipsis" title="Double-click to rename" onDoubleClick={() => setNaming(x.id)}>{x.section.name}</h3>}
        <span className="section-n mono num" title={x.count === 1 ? '1 task in it' : `${x.count} tasks in it`}>{x.count}</span>
        <span className="section-line" aria-hidden />
        <span className="row-actions">
          <button type="button" className="icon-btn" aria-label={`New task under ${x.section.name}`} title="New task in it" onClick={() => write(x.id)} {...tip('list.new', 'write a task under the section you are on')}><Plus size={14} /></button>
          <button type="button" className="icon-btn" aria-label={`Move ${x.section.name} up`} title="Up, with all in it" disabled={at === 0} onClick={() => step(x.id, -1)} {...tip('list.moveUp', 'move the section you are on up')}><ArrowUp size={14} /></button>
          <button type="button" className="icon-btn" aria-label={`Move ${x.section.name} down`} title="Down, with all in it" disabled={at === sections.length - 1} onClick={() => step(x.id, 1)} {...tip('list.moveDown', 'move the section you are on down')}><ArrowDown size={14} /></button>
          <button type="button" className="icon-btn" aria-label={`Rename ${x.section.name}`} title="Rename" onClick={() => setNaming(x.id)} {...tip('list.rename', 'rename the section you are on')}><PencilSimple size={14} /></button>
          <button type="button" className="icon-btn" aria-label={`Take the section ${x.section.name} off`} title="Take it off. Its tasks stay" onClick={() => dispatch({ type: 'section/remove', ledgerId: ledger.id, id: x.id })} {...tip('list.delete', 'take the section you are on off; its tasks stay')}><X size={14} /></button>
        </span>
      </Reorder.Item>
    )]
  })
  page.push(foot(under))

  return (
    <div className="ledger-view" {...lettered(true, 'ledger', LEDGER_KEYS)}>
      <div className="ledger-head">
        <button className="btn ghost" onClick={back} {...tip('shelf.back', 'go back to the shelf')}><ArrowLeft size={14} /> Shelf</button>
        <span className="bay-glyph"><Glyph name={ledger.glyph} size={22} /></span>
        <span className="bay-code mono">{ledger.code}</span>
        <h2 className="ledger-name">{ledger.name}</h2>
        <span className="ledger-stats mono num dim">{entries.length} open, {span(ms)} today</span>
        {!!ledger.aimMin && <Aim ms={weekOf(s, ledger.id, now)} aimMin={ledger.aimMin} />}
        <span className="ledger-actions">
          <button className="btn" onClick={() => dispatch({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: ledger.id })} title={`Runs the timer on ${ledger.name}, with no task`} {...tip('shelf.focus', 'focus here, no entry')}>
            <Play size={14} /> Focus here
          </button>
          <ShareButton ledger={ledger} />
          <button className="btn ghost" onClick={edit}><PencilSimple size={14} /> Edit ledger</button>
          <button type="button" className="icon-btn flow-copy" data-letter-show="" onClick={() => write(underRow(list.sel))} aria-label={`New task in ${ledger.name}`} title="New task" {...tip('list.new', 'write a task in the ledger')}><Plus size={16} /></button>
          <button type="button" className="icon-btn flow-copy" data-letter-show="" onClick={() => writeSection(list.sel)} aria-label={`New section in ${ledger.name}`} title="New section: a heading its tasks stand under" {...tip('list.section', 'put a heading in the ledger')}><RowsPlusBottom size={16} /></button>
          <button type="button" className="icon-btn flow-copy" data-letter-show="" disabled={!entries.length} onClick={list.copy} aria-label={list.marks.size ? 'Copy what is marked as text' : 'Copy the list as text'} title="Copy the list as text" {...tip('list.copy', 'copy the list as text')}>{list.copied ? <Check size={16} /> : <Copy size={16} />}</button>
          <button type="button" className="icon-btn flow-copy" data-letter-show="" disabled={!entries.length} onClick={list.print} aria-label={list.marks.size ? 'Print what is marked' : 'Print the list'} title="Print the list" {...tip('list.print', 'print the list')}><Printer size={16} /></button>
        </span>
      </div>
      <p className="shelf-note dim">{ledger.criterion || 'What belongs in it is not written yet.'}</p>

      {entries.length === 0 && !sections.length && !adding && writing === null ? (
        <div className="empty">
          <p className="empty-title">Nothing open in {ledger.name}.</p>
          <p>{s.settings.hotkeys.capture ? `${hotkeyLabel(s.settings.hotkeys.capture)} writes something down from any app.` : 'Write something down.'} It comes here when it fits the line above, or when it begins with {ledger.code.toLowerCase()}:</p>
        </div>
      ) : (
        <Reorder.Group axis="y" values={order} onReorder={(to) => { if (!drop.over()) setOrder(to) }} className="flow-list" as="ol">
          {page}
        </Reorder.Group>
      )}
      <MarkStrip l={list} />
      <Drops s={s} drop={drop} />

      {s.entries.some(e => e.ledgerId === ledger.id && completionHistory(s, e).some(h => h.kind === 'cleared')) && (
        <section className="flow-cleared">
          <div className="history-heading"><h3 className="side-title caps">Cleared today</h3><button type="button" className="btn ghost small" title="Everything cleared in this ledger, and its trash (H)" onClick={() => setHistory('')} {...tip('list.history', 'open the history')}>History</button></div>
          <ol className="flow-list">
            {cleared.map((e) => (
              <li key={e.id} className="row done">
                <button className="row-title history-title" onClick={() => setHistory(e.id)}>{e.title}</button>
                <span className="row-time mono num">
                  <Tomatoes n={entryTomatoes(s, e.id, now)} showZero />
                  {span(entrySpentMs(s, e.id, now))}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}

/** The name of a section, typed where it stands: Enter keeps it, and so does leaving the box; Esc leaves all as it was. */
function NameBox({ value, label, placeholder, full, refuse, keep, done }: { value: string; label: string; placeholder?: string; full?: boolean; refuse: (name: string) => string | null; keep: (name: string, byEnter: boolean) => void; done: () => void }) {
  const [text, setText] = useState(value)
  const [why, setWhy] = useState(() => (full ? refuse('x') : null))
  const box = useRef<HTMLInputElement>(null)
  // Kept or left once: taken off the page with the cursor in it, the box hears of both.
  const settled = useRef(false)
  const end = (how: 'enter' | 'leave' | 'esc') => {
    if (settled.current) return
    const name = sectionName(text)
    const no = how === 'esc' || !name || name === value ? null : refuse(name)
    if (no && how === 'enter') {
      setWhy(no)
      return void box.current?.animate([0, -4, 4, -3, 2, 0].map((x) => ({ translate: `${x}px` })), 240)
    }
    settled.current = true
    if (!no && how !== 'esc' && name && name !== value) keep(name, how === 'enter')
    done()
  }
  useLeave(() => end('leave'))
  useEffect(() => {
    box.current?.select()
    reveal(box.current?.closest('li') ?? null)
  }, [])
  return (
    <span className="section-box">
      <input ref={box} autoFocus value={text} maxLength={SECTION_LONG} aria-label={label} placeholder={placeholder} spellCheck={false} autoComplete="off"
        onChange={(e) => { setText(e.target.value); setWhy(null) }} onBlur={() => end('leave')}
        onKeyDown={(e) => {
          if (isEnter(e)) { e.preventDefault(); end('enter') }
          if (e.key === 'Escape') { e.stopPropagation(); end('esc') }
        }} />
      {why && <span className="field-error" role="alert">{why}</span>}
    </span>
  )
}

/** In a ledger's own box no word of the line says which one it goes in. */
const NO_LEDGERS: Ledger[] = []

/** The box for a new task, at the end of what stands under a heading: a line goes in with Enter, and the box is there for the next. */
function AddBox({ s, ledger, section, done }: { s: MayorlyState; ledger: Ledger; section: Section | null; done: () => void }) {
  const draft = `ledger:${ledger.id}:${section?.id ?? ''}`
  const [text, setText] = useDraft(draft, 'ledger-add')
  const read = useLineRead(useMemo(() => ({ ...s, ledgers: NO_LEDGERS }), [s]), text, draft)
  const [came, setCame] = useState<Pasted | null>(null)
  const row = useRef<HTMLLIElement>(null)
  // It moves down as the list over it grows, and is taller with what was read of the line under it.
  const n = s.entries.length
  const chips = read.parts.length + read.kept.length > 0
  useEffect(() => reveal(row.current), [n, chips, !!came])
  const where = section ? `${ledger.name}, ${section.name}` : ledger.name
  return (
    <li className="section-add" ref={row} onBlur={(e) => { if (!text.trim() && !e.currentTarget.contains(e.relatedTarget)) done() }}>
      <span className="section-add-line">
        <Plus size={14} aria-hidden />
        <input id="ledger-add" autoFocus value={text} aria-label={`New task in ${where}`} placeholder={`Add to ${where}`} spellCheck={false} autoComplete="off"
          onChange={(e) => { read.changed(e.target.value, e.target.selectionStart ?? e.target.value.length); setText(e.target.value); setCame(null) }}
          onPaste={(e) => {
            const list = listUnder(s, e.clipboardData.getData('text'), text, ledger, section, Date.now(), () => crypto.randomUUID())
            if (!list) return
            e.preventDefault()
            go(list.many as Action[])
            setText('')
            read.clear()
            setCame(list)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || read.key(e)) return
            if (isEnter(e)) {
              e.preventDefault()
              if (!text.trim()) return done()
              go(lineUnder(s, text.trim(), ledger, section, Date.now(), crypto.randomUUID(), read.asIs))
              say(`Added to ${where}`)
              setText('')
              read.clear()
            }
            if (e.key === 'Escape') { e.stopPropagation(); done() }
          }} />
      </span>
      <PartChips line={read} />
      {came ? (
        <p className="field-help" role="status">
          Added {came.count} tasks from the list you pasted.{' '}
          <button type="button" className="btn ghost small" onClick={() => { go([...takenBack({ actions: came.many }, s), ...came.one] as Action[]); setCame(null) }}>One task with a checklist instead</button>
        </p>
      ) : <p className="field-help">{text.trim() ? `Enter adds it to ${where}.` : 'Enter adds a line, Esc is the end of it. A day, ~30 for minutes and p1 are read as in Capture.'}</p>}
    </li>
  )
}
