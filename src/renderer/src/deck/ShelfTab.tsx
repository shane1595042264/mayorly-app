import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Reorder } from 'motion/react'
import { ArrowLeft, Check, Copy, Couch, LockSimple, PencilSimple, Play, Plus, Printer } from '@phosphor-icons/react'
import {
  completionHistory, dayStats, entrySpentMs, entryTomatoes, LEDGER_CAP, LEDGER_THEMES, ledgerEntries, span, todayFrom, weekOf, type GlyphName, type Ledger, type LedgerTheme, type MayorlyState,
} from '@core/index'
import { Glyph, GLYPH_NAMES, glyphKey, localGlyph } from '../lib/glyphs'
import { ArtIcon } from '../lib/Pixel'
import { bridge } from '../bridge'
import { onDeckTab, requestShare, takeLedger } from '../lib/deckTab'
import { distinctTheme, ledgerVars, THEME_COLORS } from '../lib/themes'
import { actionFor, keymapOpen, recordUse } from '../lib/keymap'
import { current, dispatch, useNow } from '../store'
import { Tomatoes } from './Tomatoes'
import { EntryHistory } from './EntryHistory'
import { DragRow, MarkStrip, PlainRow, useTaskList } from './TaskList'
import { ShareButton, SharedMark } from './ShareLedger'
import { ShelfRoomArt, ShelfScene } from './ShelfScene'
import { OPEN, PAGES, roomLayout } from './shelfLayout'
import { art } from '../lib/art'
import { Pixel } from '../lib/Pixel'
import { keyLabel, keysFor } from '../lib/keymap'
import { hotkeyLabel } from '../lib/keys'
import { tip } from '../lib/tips'
import { EXAMPLES } from '../../../shared/words'
import { placeAmong } from '../../../shared/ordering'
import { Drops, useDrop } from '../lib/Drops'
import { pressesControl } from '../lib/listkeys'
import { NumberBox } from '../lib/NumberBox'
import { printTasks } from '../lib/print'
import { draftOf, keepDraft } from '../lib/useDraft'
import { useLeave } from '../lib/useLeave'

// The ledger shelf: nine bays. Every ledger here is hand-written by you, so the
// clerk may file into it but never rename, merge or remove it. With room for it, the
// tab is the founder's room (ShelfRoomArt): his bookshelf in the middle holds a spine
// for every ledger, and the one you point at or the keys are on comes off the shelf
// and lies open on the wall beside it (OpenLedger, his prop4x3.ledger.open once drawn),
// its name and numbers written on the pages. A narrow tab shows his scene small over
// a grid of cards instead.

/** What the lock on a ledger means. */
const YOURS = 'Yours: the clerk files into it, and never renames it or folds it into another'

/** `leisure`: the sofa's other side, the couch and the market (LeisureTab.tsx). */
export function ShelfTab({ s, leisure }: { s: MayorlyState; leisure: () => void }) {
  const now = useNow(10_000)
  const today = dayStats(s, todayFrom(s, now), now)
  const [editing, setEditing] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(() => takeLedger())
  // Asked for by its name from the box with everything in it.
  useEffect(() => onDeckTab(() => { const id = takeLedger(); if (id) setOpen(id) }), [])
  const slots = Array.from({ length: LEDGER_CAP }, (_, i) => s.ledgers[i] ?? null)
  const firstEmpty = slots.findIndex((l) => l === null)

  // The keyboard on the grid: h j k l between bays, Enter opens, r edits, n writes a new one.
  const [cell, setCell] = useState(0)
  // Right of the last bay stands the sofa, where the room shows.
  const [sofa, setSofa] = useState(false)
  const pick = (i: number) => {
    setSofa(false)
    setCell(i)
  }
  const slotKey = slots.map((l) => l?.id ?? '').join()
  useEffect(() => {
    if (open || editing) return
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select') || pressesControl(e)) return
      const st = current()
      const a = st ? actionFor(e, 'shelf', st.settings) : null
      if (!a) return
      const l = slots[cell]
      const reach = slots.map((x, i) => !!x || i === firstEmpty)
      // Step towards the target; when it is a void bay, the nearest meaningful one short of it, or stay.
      const step = (c: number, d: number) => {
        const t = c + d
        if (t < 0 || t >= slots.length) return c
        if (Math.abs(d) === 1 && Math.floor(t / 3) !== Math.floor(c / 3)) return c
        if (reach[t]) return t
        const between = d > 0 ? [...Array(t - c).keys()].map((k) => t - k) : [...Array(c - t).keys()].map((k) => t + k)
        return between.find((i) => i !== c && reach[i] && (d > 0 ? i > c : i < c)) ?? c
      }
      let handled = true
      if (a === 'shelf.couch' || (a === 'shelf.open' && sofa)) leisure()
      else if (a === 'shelf.left' && sofa) setSofa(false)
      else if (sofa && (a === 'shelf.right' || a === 'shelf.up' || a === 'shelf.down')) handled = true
      else if (sofa && a === 'shelf.edit') handled = false
      else if (a === 'shelf.left') setCell((c) => step(c, -1))
      else if (a === 'shelf.right') {
        if (hasSofa.current && step(cell, 1) === cell) setSofa(true)
        else setCell((c) => step(c, 1))
      }
      else if (a === 'shelf.up') setCell((c) => step(c, -3))
      else if (a === 'shelf.down') setCell((c) => step(c, 3))
      else if (a === 'shelf.open') {
        if (l) setOpen(l.id)
        else if (cell === firstEmpty) setEditing(`new-${cell}`)
        else handled = false
      } else if (a === 'shelf.edit') {
        if (l) setEditing(l.id)
        else handled = false
      } else if (a === 'shelf.share') {
        if (l && !sofa) {
          setOpen(l.id)
          requestShare(l.id)
        } else handled = false
      } else if (a === 'shelf.new') {
        if (firstEmpty >= 0) {
          setCell(firstEmpty)
          setEditing(`new-${firstEmpty}`)
        } else handled = false
      } else handled = false
      if (handled) {
        e.preventDefault()
        recordUse(a)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, cell, slotKey, firstEmpty, sofa, leisure])

  const hasSofa = useRef(false)

  // The room's size: the tab's width, and the height the deck shows without scrolling.
  const wrap = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const zoom = s.settings.text.deck || 1
  useLayoutEffect(() => {
    const el = wrap.current
    const body = el?.closest('.deck-body') as HTMLElement | null
    if (!el || !body) return
    const measure = () => {
      // Screen pixels: the body's padding and the note under the room are in the deck's zoom.
      const w = Math.floor(el.getBoundingClientRect().width)
      const h = Math.floor(body.getBoundingClientRect().height - (24 + 28 + 44) * zoom)
      setSize((o) => (o && o.w === w && o.h === h ? o : { w, h }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(body)
    ro.observe(el)
    return () => ro.disconnect()
  }, [zoom, !!open])
  // The slot the open ledger shows: the one picked, or the nearest that holds something.
  const shown = slots[cell] || cell === firstEmpty ? cell : Math.max(0, Math.min(cell, s.ledgers.length - 1))
  useEffect(() => {
    if (shown !== cell) setCell(shown)
  }, [shown, cell])

  const opened = open ? s.ledgers.find((l) => l.id === open) : null
  if (opened) {
    return <LedgerView s={s} ledger={opened} now={now} back={() => setOpen(null)} edit={() => { setOpen(null); setEditing(opened.id) }} />
  }

  const room = size && art('prop2x4.bookshelf') ? roomLayout(size.w, size.h, !!art('char.clerk.stand')) : null
  hasSofa.current = !!room
  const note = (
    <p className="shelf-note dim">
      {s.ledgers.length} of {LEDGER_CAP} bays. A ledger is a part of your life that tasks are filed under. Each says in one line what belongs in it, and what you write down is filed by that line, not by the name.
    </p>
  )

  /** Bay i as a card in the grid of a narrow tab: its ledger, the bay a new one would go in, or nothing. */
  const card = (i: number): ReactNode => {
    const l = slots[i]
    if (!l) {
      if (i !== firstEmpty) return <div key={`e${i}`} className="bay bay-void" aria-hidden />
      return (
        <button key={`e${i}`} className={`bay bay-empty bay-card ${cell === i ? 'is-selected' : ''}`} onClick={() => setEditing(`new-${i}`)}>
          <Plus size={18} />
          <span className="caps">Write a ledger</span>
        </button>
      )
    }
    const openCount = ledgerEntries(s, l.id).length
    const ms = today.byLedger.find((b) => b.ledgerId === l.id)?.focusMs ?? 0
    return (
      <div
        key={l.id}
        className={`bay bay-open bay-card ${cell === i ? 'is-selected' : ''}`}
        style={ledgerVars(l)}
        // All of the card opens it by hand; its name is the button for the keys and for whoever hears it, and its click comes here.
        onClick={() => setOpen(l.id)}
      >
        <span className="bay-n mono dim" aria-hidden>{i + 1}</span>
        <button
          type="button"
          className="icon-btn bay-edit"
          title={`Edit ${l.name}`}
          aria-label={`Edit ${l.name}`}
          onClick={(e) => { e.stopPropagation(); setEditing(l.id) }}
          {...tip('shelf.edit', `edit ${l.name}`)}
        >
          <PencilSimple size={14} />
        </button>
        <span className="bay-head">
          <span className="bay-glyph"><Glyph name={l.glyph} size={26} /></span>
          <span className="bay-code mono">{l.code}</span>
        </span>
        <button type="button" className="bay-name bay-opens" aria-label={`Open ${l.name}`} {...tip('shelf.open', `open ${l.name}`)}>{l.name}</button>
        <span className="bay-crit">{l.criterion || 'What belongs in it is not written yet.'}</span>
        <span className="bay-stats mono num">
          <span>{openCount} open</span>
          <span>{span(ms)} today</span>
          <SharedMark ledgerId={l.id} />
          {l.pays === false && <span className="bay-nopay" title="Paid work: its tomatoes count and earn no coins">no coins</span>}
          {l.handWritten && (
            <span className="bay-lock" role="img" aria-label={YOURS} title={YOURS}>
              <ArtIcon id="icon.ledger.locked" size={12} fallback={<LockSimple size={12} />} />
            </span>
          )}
        </span>
      </div>
    )
  }

  const editingSlot = editing ? slots.findIndex((l, i) => (l ? l.id === editing : editing === `new-${i}`)) : -1
  const form = editingSlot >= 0 ? <LedgerForm key={editing} s={s} ledger={slots[editingSlot]} done={() => setEditing(null)} /> : null

  if (room) {
    const { k, book } = room
    // The text layer keeps the deck's text size; the room under it is in screen pixels.
    const at = (x: number, y: number, w: number, h: number): CSSProperties => ({ left: x / zoom, top: y / zoom, width: w / zoom, height: h / zoom })
    const l = slots[shown]
    const write = () => firstEmpty >= 0 && setEditing(`new-${firstEmpty}`)
    return (
      <div className="shelf shelf-in-room" ref={wrap}>
        <div className="shelf-room" style={{ height: room.height, '--k': `${k}px` } as CSSProperties}>
          <ShelfRoomArt s={s} room={room} picked={shown} pick={pick} open={setOpen} write={write} sofa={sofa} sit={() => setSofa(true)} leisure={leisure} />
          <div className="shelf-room-cards">
            {form ? (
              // The form takes the wall left of the shelf, where the open ledger lies.
              <div className="shelf-room-form" style={at(room.side.left, 2 * k, room.side.width, room.height - 4 * k)}>{form}</div>
            ) : (
              (l || shown === firstEmpty) && (
                <OpenLedger
                  key={l?.id ?? 'new'}
                  s={s}
                  ledger={l}
                  slot={shown}
                  k={k}
                  zoom={zoom}
                  box={at(book.left, book.top, OPEN.w * k, OPEN.h * k)}
                  openCount={l ? ledgerEntries(s, l.id).length : 0}
                  ms={l ? (today.byLedger.find((b) => b.ledgerId === l.id)?.focusMs ?? 0) : 0}
                  open={() => l && setOpen(l.id)}
                  edit={() => l && setEditing(l.id)}
                  write={write}
                />
              )
            )}
          </div>
        </div>
        {note}
      </div>
    )
  }

  return (
    <div className="shelf" ref={wrap}>
      <div className="shelf-head">
        <ShelfScene s={s} open={setOpen} />
        {note}
        <button type="button" className="btn" onClick={leisure} {...tip('shelf.couch', 'open Leisure')}><ArtIcon id="icon.couch" size={15} fallback={<Couch size={15} />} /> Leisure</button>
      </div>
      <div className="shelf-grid">
        {slots.map((_, i) => (i === editingSlot ? form : card(i)))}
      </div>
    </div>
  )
}

/**
 * The ledger picked, off the shelf and lying open: the founder's prop4x3.ledger.open at the room's
 * scale (until it is drawn, a plain book in CSS of the same size), with its words on the two pages
 * (PAGES): on the left its glyph, code, name and criterion; on the right its numbers and what the
 * keys do. The empty bay's is a blank ledger, to write.
 */
function OpenLedger({ s, ledger, slot, k, zoom, box, openCount, ms, open, edit, write }: {
  s: MayorlyState
  ledger: Ledger | null
  slot: number
  k: number
  zoom: number
  box: CSSProperties
  openCount: number
  ms: number
  open: () => void
  edit: () => void
  write: () => void
}) {
  const page = (i: number): CSSProperties => {
    const [x, y, w, h] = PAGES[i]
    return { left: (x * k) / zoom, top: (y * k) / zoom, width: (w * k) / zoom, height: (h * k) / zoom }
  }
  const small = k <= 5
  // Lines of criterion the left page has room for under the name and the code.
  const critLines = Math.max(0, Math.floor(((PAGES[0][3] * k) / zoom - (small ? 62 : 78)) / (small ? 15 : 17)))
  const key = (id: string) => keysFor(id, s.settings).map(keyLabel)[0] ?? ''
  const plain = (
    <span className="ledger-open-plain" aria-hidden>
      <i />
      <i />
    </span>
  )
  return (
    <div
      className={`ledger-open ${small ? 'is-small' : ''}`}
      style={{ ...box, ...ledgerVars(ledger ?? undefined) }}
      role="group"
      aria-label={ledger ? `${ledger.code} ${ledger.name}, open` : 'A blank ledger'}
      onClick={ledger ? open : write}
    >
      <Pixel id="prop4x3.ledger.open" scale={k} className="ledger-open-px" fallback={plain} />
      {ledger ? (
        <>
          <div className="ledger-page" style={page(0)}>
            <span className="lp-top">
              <span className="lp-glyph"><Glyph name={ledger.glyph} size={small ? 18 : 22} /></span>
              <span className="lp-code mono">{ledger.code}</span>
              {ledger.handWritten && (
                <span className="lp-lock" role="img" aria-label={YOURS} title={YOURS}>
                  <ArtIcon id="icon.ledger.locked" size={12} fallback={<LockSimple size={12} />} />
                </span>
              )}
              <span className="lp-n mono">{slot + 1}</span>
            </span>
            <h3 className="lp-name" title={ledger.name}>{ledger.name}</h3>
            {critLines > 0 && (
              <p className="lp-crit" style={{ WebkitLineClamp: critLines } as CSSProperties}>{ledger.criterion || 'What belongs in it is not written yet.'}</p>
            )}
          </div>
          <div className="ledger-page lp-right" style={page(1)}>
            <span className="lp-stat"><b className="mono num">{openCount}</b> open</span>
            <span className="lp-stat"><b className="mono num">{span(ms)}</b> today</span>
            {!!ledger.aimMin && !small && <Aim ms={weekOf(s, ledger.id, Date.now())} aimMin={ledger.aimMin} />}
            <SharedMark ledgerId={ledger.id} size={small ? 14 : 16} words />
            {ledger.pays === false && <span className="lp-nopay" title="Paid work: its tomatoes count and earn no coins">No coins</span>}
            <span className="lp-actions">
              <button type="button" className="lp-btn" onClick={(e) => { e.stopPropagation(); open() }} {...tip('shelf.open', `open ${ledger.name}`)}>
                Open <kbd className="mono">{key('shelf.open')}</kbd>
              </button>
              <button type="button" className="lp-btn" onClick={(e) => { e.stopPropagation(); edit() }} {...tip('shelf.edit', `edit ${ledger.name}`)}>
                <PencilSimple size={12} /> Edit <kbd className="mono">{key('shelf.edit')}</kbd>
              </button>
            </span>
          </div>
        </>
      ) : (
        <>
          <div className="ledger-page" style={page(0)}>
            <span className="lp-top">
              <span className="lp-glyph"><Plus size={small ? 18 : 22} /></span>
              <span className="lp-n mono">{slot + 1}</span>
            </span>
            <h3 className="lp-name">A blank ledger</h3>
            {critLines > 0 && <p className="lp-crit" style={{ WebkitLineClamp: critLines } as CSSProperties}>A part of your life, such as {EXAMPLES.ledger}. Give it a name and a line that says what belongs in it.</p>}
          </div>
          <div className="ledger-page lp-right" style={page(1)}>
            <span className="lp-actions">
              <button type="button" className="lp-btn" onClick={(e) => { e.stopPropagation(); write() }} {...tip('shelf.new', 'write a ledger')}>
                <Plus size={12} /> Write it <kbd className="mono">{key('shelf.new')}</kbd>
              </button>
            </span>
          </div>
        </>
      )}
    </div>
  )
}

/** What a ledger has had this week beside what one would like it to have. It says how far, and never that it is too little. */
function Aim({ ms, aimMin }: { ms: number; aimMin: number }) {
  return (
    <span className="ledger-week" title="Focus this week, of the hours you would like it to have">
      <i aria-hidden><b style={{ width: `${Math.min(100, (ms / 60_000 / aimMin) * 100)}%` }} /></i>
      <span className="num">{span(ms)} of {span(aimMin * 60_000)} this week</span>
    </span>
  )
}

/** Inside one ledger: its open entries, and what was cleared today. */
function LedgerView({ s, ledger, now, back, edit }: { s: MayorlyState; ledger: Ledger; now: number; back: () => void; edit: () => void }) {
  const [history, setHistory] = useState<string | null>(null)
  const entries = ledgerEntries(s, ledger.id)
  const today = todayFrom(s, now)
  const cleared = s.entries.filter((e) => e.ledgerId === ledger.id && e.doneAt !== null && e.doneAt >= today).sort((a, b) => b.doneAt! - a.doneAt!)
  const ms = dayStats(s, today, now).byLedger.find((b) => b.ledgerId === ledger.id)?.focusMs ?? 0
  const live = s.desk.block?.entryId

  // Its own rows, in the order they are dragged into; what waits stands behind them and has no place in the flow.
  const mine = entries.filter((e) => !e.wait).map((e) => e.id)
  const waits = entries.filter((e) => e.wait)
  const [order, setOrder] = useState(mine)
  const mineKey = mine.join()
  useEffect(() => setOrder(mine), [mineKey])
  const rows = order.flatMap((id) => entries.find((e) => e.id === id && !e.wait) ?? [])
  // Past the next one of this ledger, wherever that is in the whole flow.
  const move = (id: string, to: number) => {
    const toIndex = placeAmong(s, mine, id, to)
    if (toIndex !== null) dispatch({ type: 'entry/move', id, toIndex })
  }

  // The keyboard: the list keys on the rows; Backspace back to the shelf, f focuses here.
  const list = useTaskList(s, [...rows, ...waits].map((e) => e.id), ({ action, id }) => {
    if (id && (action === 'list.moveDown' || action === 'list.moveUp')) {
      if (mine.includes(id)) move(id, mine.indexOf(id) + (action === 'list.moveDown' ? 1 : -1))
      return true
    }
    if (action !== 'list.history') return false
    setHistory('')
    return true
  }, history === null, undefined, (only) => printTasks(s, ledger.name, [{ title: null, tasks: [...rows, ...waits].filter((e) => !only || only.includes(e.id)) }]))
  const drop = useDrop(s, list.marks, list.ids, move, () => setOrder(mine))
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

  return (
    <div className="ledger-view">
      <div className="ledger-head">
        <button className="btn ghost" onClick={back}><ArrowLeft size={14} /> Shelf</button>
        <span className="bay-glyph"><Glyph name={ledger.glyph} size={22} /></span>
        <span className="bay-code mono">{ledger.code}</span>
        <h2 className="ledger-name">{ledger.name}</h2>
        <span className="ledger-stats mono num dim">{entries.length} open, {span(ms)} today</span>
        {!!ledger.aimMin && <Aim ms={weekOf(s, ledger.id, now)} aimMin={ledger.aimMin} />}
        <span className="ledger-actions">
          <button className="btn" onClick={() => dispatch({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: ledger.id })} title={`Runs the timer on ${ledger.name}, with no task`}>
            <Play size={14} /> Focus here
          </button>
          <ShareButton ledger={ledger} />
          <button className="btn ghost" onClick={edit}><PencilSimple size={14} /> Edit ledger</button>
          <button type="button" className="icon-btn flow-copy" disabled={!entries.length} onClick={list.copy} aria-label={list.marks.size ? 'Copy what is marked as text' : 'Copy the list as text'} title="Copy the list as text" {...tip('list.copy', 'copy the list as text')}>{list.copied ? <Check size={16} /> : <Copy size={16} />}</button>
          <button type="button" className="icon-btn flow-copy" disabled={!entries.length} onClick={list.print} aria-label={list.marks.size ? 'Print what is marked' : 'Print the list'} title="Print the list" {...tip('list.print', 'print the list')}><Printer size={16} /></button>
        </span>
      </div>
      <p className="shelf-note dim">{ledger.criterion || 'What belongs in it is not written yet.'}</p>

      {entries.length === 0 ? (
        <div className="empty">
          <p className="empty-title">Nothing open in {ledger.name}.</p>
          <p>{s.settings.hotkeys.capture ? `${hotkeyLabel(s.settings.hotkeys.capture)} writes something down from any app.` : 'Write something down.'} It comes here when it fits the line above, or when it begins with {ledger.code.toLowerCase()}:</p>
        </div>
      ) : (
        <Reorder.Group axis="y" values={order} onReorder={(to) => { if (!drop.over()) setOrder(to) }} className="flow-list" as="ol">
          {rows.map((e, i) => (
            <DragRow key={e.id} l={list} e={e} at={i} of={rows.length} live={live === e.id} now={now} look={list.look(e, live === e.id, now)} drop={drop} />
          ))}
          {waits.map((e, i) => (
            <PlainRow key={e.id} l={list} e={e} at={rows.length + i} live={live === e.id} now={now} look={list.look(e, live === e.id, now)} when="" />
          ))}
        </Reorder.Group>
      )}
      <MarkStrip l={list} />
      <Drops s={s} drop={drop} />

      {s.entries.some(e => e.ledgerId === ledger.id && completionHistory(s, e).some(h => h.kind === 'cleared')) && (
        <section className="flow-cleared">
          <div className="history-heading"><h3 className="side-title caps">Cleared today</h3><button type="button" className="btn ghost small" title="Everything cleared in this ledger, and its trash (H)" onClick={() => setHistory('')}>History</button></div>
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

/** What the form of a ledger holds; of one not made yet it is kept while the form is away. */
interface Written { name: string; code: string; criterion: string; glyph: GlyphName; pays: boolean; theme: LedgerTheme; aimMin: number | null }
const NEW_LEDGER = 'ledger:new'

function LedgerForm({ s, ledger, done }: { s: MayorlyState; ledger: Ledger | null; done: () => void }) {
  const [first] = useState<Written>(() => (!ledger && draftOf<Written>(NEW_LEDGER)) || {
    name: ledger?.name ?? '', code: ledger?.code ?? '', criterion: ledger?.criterion ?? '', glyph: glyphKey(ledger?.glyph) ?? 'book-open', pays: ledger?.pays !== false, theme: ledger?.theme ?? 'amber', aimMin: ledger?.aimMin ?? null,
  })
  const [name, setName] = useState(first.name)
  const [code, setCode] = useState(first.code)
  const [criterion, setCriterion] = useState(first.criterion)
  const [glyph, setGlyph] = useState<GlyphName>(first.glyph)
  const [glyphQuery, setGlyphQuery] = useState('')
  const [picking, setPicking] = useState(false)
  const worn = s.ledgers.filter((l) => l.id !== ledger?.id).map((l) => glyphKey(l.glyph)).filter((g): g is string => !!g)
  const shown = GLYPH_NAMES.filter((g) => !glyphQuery.trim() || g.includes(glyphQuery.trim().toLowerCase().replace(/\s+/g, '-')))
  const wornThemes = s.ledgers.filter((l) => l.id !== ledger?.id).map((l) => l.theme ?? 'amber')
  // Auto: the clerk picks a name from the catalogue; without a key, the words of the ledger do.
  // The colour is the one that stands apart from the other ledgers', chosen here, not by the clerk.
  const auto = async () => {
    setTheme(distinctTheme(wornThemes))
    setPicking(true)
    try {
      const byClerk = await bridge.ai.pickGlyph(name, criterion, GLYPH_NAMES, worn).catch(() => null)
      const pick = byClerk ?? localGlyph(name, criterion, worn)
      if (pick) setGlyph(pick)
    } finally {
      setPicking(false)
    }
  }
  const [pays, setPays] = useState(first.pays)
  const [aimMin, setAimMin] = useState(first.aimMin)
  const [theme, setTheme] = useState<LedgerTheme>(first.theme)
  const [confirm, setConfirm] = useState(false)
  const taken = s.ledgers.some((l) => l.id !== ledger?.id && l.code === code.toUpperCase())

  const save = () => {
    if (!name.trim()) return
    if (ledger) dispatch({ type: 'ledger/update', id: ledger.id, patch: { name, code, criterion, glyph, pays, theme, aimMin } })
    else {
      const id = crypto.randomUUID()
      dispatch({ type: 'ledger/create', id, name, code: code || undefined, criterion, glyph, pays, theme })
      if (aimMin) dispatch({ type: 'ledger/update', id, patch: { aimMin } })
      keepDraft(NEW_LEDGER, null)
    }
    leave()
  }

  // The deck closed by its key, another app looked at, or another ledger picked: what was changed of a ledger there is is
  // saved, as leaving a title box does, and one not made yet is here again as the form is opened. A button settles it.
  const settled = useRef(false)
  const leave = () => {
    settled.current = true
    done()
  }
  // The box of hours tells what was typed into it as it goes, which is a moment after this.
  const aim = useRef(aimMin)
  useLeave(() => queueMicrotask(() => {
    if (settled.current) return
    const is: Written = { name, code, criterion, glyph, pays, theme, aimMin: aim.current }
    if (!ledger) return keepDraft(NEW_LEDGER, name.trim() || criterion.trim() || code ? is : null)
    const patch = Object.fromEntries(Object.entries(is).filter(([k, v]) => v !== first[k as keyof Written] && !(k === 'code' && taken) && !(k === 'name' && !name.trim())))
    if (Object.keys(patch).length) dispatch({ type: 'ledger/update', id: ledger.id, patch })
  }))

  return (
    <form
      className="bay bay-form"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div className="form-row">
        <label className="field">
          <span className="field-label caps">Name</span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={EXAMPLES.ledger} maxLength={24} />
        </label>
        <label className="field field-code">
          <span className="field-label caps">Code</span>
          <input className="mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))} placeholder="auto" />
        </label>
      </div>
      {taken && <p className="field-error">{code.toUpperCase()} is already on the shelf.</p>}
      <label className="field">
        <span className="field-label caps">What belongs in it</span>
        <textarea rows={2} value={criterion} onChange={(e) => setCriterion(e.target.value)} placeholder={EXAMPLES.belongs} />
        <span className="field-help">One sentence. What you write down is filed here by it, not by the name.</span>
      </label>
      <div className="glyph-head">
        <span className="glyph-now"><Glyph name={glyph} size={18} /><span className="mono dim">{glyph}</span></span>
        <input className="glyph-search" value={glyphQuery} onChange={(e) => setGlyphQuery(e.target.value)} placeholder="Search icons" aria-label="Search icons" />
        <button type="button" className="btn ghost" onClick={() => void auto()} disabled={picking || !name.trim()} title="Picks an icon for this ledger and a colour no other ledger wears. An AI of yours chooses the icon; without one, the words above do">
          {picking ? 'Picking' : 'Auto'}
        </button>
      </div>
      <div className="glyph-pick" role="radiogroup" aria-label="Glyph">
        {shown.map((g) => (
          <button type="button" key={g} role="radio" aria-checked={g === glyph} className={`${g === glyph ? 'on' : ''} ${worn.includes(g) ? 'taken' : ''}`} onClick={() => setGlyph(g)} aria-label={g} title={worn.includes(g) ? `${g} (another ledger wears it)` : g}>
            <Glyph name={g} size={16} />
          </button>
        ))}
        {shown.length === 0 && <span className="dim">No icon by that name.</span>}
      </div>
      <div className="form-row ledger-extras">
        <div className="theme-pick" role="radiogroup" aria-label="Colour">
          {LEDGER_THEMES.map((t) => (
            <button type="button" key={t} role="radio" aria-checked={t === theme} className={`${t === theme ? 'on' : ''} ${wornThemes.includes(t) ? 'taken' : ''}`} style={{ background: THEME_COLORS[t] }} onClick={() => setTheme(t)} aria-label={t} title={wornThemes.includes(t) ? `${t} (another ledger wears it)` : t} />
          ))}
        </div>
        <label className="check" title="Off for work you are paid for in money: its tomatoes count and earn no coins.">
          <input type="checkbox" checked={pays} onChange={(e) => setPays(e.target.checked)} />
          <span className="check-box" aria-hidden />
          <span>Pays coins</span>
        </label>
        <label className="ledger-aim" title="Hours of focus a week you would like it to have. The Record and the ledger show how far it is, and nothing hangs on it.">
          <NumberBox value={aimMin && aimMin / 60} set={(h) => { aim.current = h ? Math.round(h * 60) : null; setAimMin(aim.current) }} max={100} step={0.5} whole={false} none="any" label="Hours a week you would like it to have" />
          <span>hours a week</span>
        </label>
      </div>
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={!name.trim() || taken}>Save</button>
        <button type="button" className="btn" onClick={() => { if (!ledger) keepDraft(NEW_LEDGER, null); leave() }}>Cancel</button>
        {ledger && <ShareButton ledger={ledger} />}
        {ledger && (
          <button
            type="button"
            className={`btn ghost ${confirm ? 'warn' : ''}`}
            onClick={() => {
              if (!confirm) return setConfirm(true)
              dispatch({ type: 'ledger/delete', id: ledger.id })
              leave()
            }}
          >
            {confirm ? 'Sure? Its tasks go to the tray' : 'Remove'}
          </button>
        )}
      </div>
    </form>
  )
}
