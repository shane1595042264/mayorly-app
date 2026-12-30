import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { AnimatePresence, motion, type HTMLMotionProps, type Variants } from 'motion/react'
import { rowIn, soft, spring } from './motion'
import { MagnifyingGlass, SquaresFour, Rows, ArrowCounterClockwise, ArrowLeft, CaretRight, ChartBar, ClockCounterClockwise, ListNumbers, PencilSimple, Plus, Trash, UsersThree, X } from '@phosphor-icons/react'
import {
  bySection, dayStats, deriveCode, droppedOn, LEDGER_CAP, LEDGER_THEMES, openFlow, sectionsOf, span, todayFrom,
  type Entry, type Ledger, type LedgerTheme, type Section,
} from '@core/index'
import { Glyph, GLYPH_NAMES, glyphKey, localGlyph } from '../../renderer/src/lib/glyphs'
import { useLineRead } from '../../renderer/src/lib/lineRead'
import { PartChips } from '../../renderer/src/lib/PartChips'
import { distinctTheme, THEME_COLORS } from '../../renderer/src/lib/themes'
import { Pixel } from '../../renderer/src/lib/Pixel'
import { OPEN, PAGES } from '../../renderer/src/deck/shelfLayout'
import { fillAdded } from '../ai'
import { act, actAll, current, useMayorly, useNow } from '../store'
import { dismissToast } from '../toast'
import { openTask, reopenTask } from '../taskacts'
import { flowSaid, placeAt } from '../flowlist'
import { landOn } from '../focus'
import { justVisited, pageKey, setPage, usePage, type Page } from '../pages'
import { lineInto, offerOf, oneLine } from '../pastelist'
import { hoursTyped } from '../record'
import { useMarks } from '../marks'
import { captured, tap } from '../feel'
import { leftScreen } from '../juice'
import { foldSection, headOf, restsUnder, rowsOf, useFolded } from '../sections'
import { Aim, AimField } from './Aim'
import { Chores } from './Chores'
import { Flow } from './Flow'
import { HoldList } from './HoldList'
import { MarkRow, SelectButton } from './MarkBar'
import { Past } from './Past'
import { PastedList } from './Pasted'
import { Record } from './Record'
import { LedgerDot, reduced, Sheet, Toggle, TrayArt, useArm, useOpen } from './parts'
import { faceOf } from './Recent'
import { NewSection, SectionHead, SectionSheet } from './Sections'
import { ByGuest, canShare, SharedMark, ShareSheet } from './ShareLedger'
import { RowCrop, TaskRow } from './Task'
import { agoLabel, recentlyAdded } from '../recent'
import { isEnter } from '../../shared/ime'
import { EXAMPLES } from '../../shared/words'
import { titleShown } from '../../shared/links'

// The shelf: the whole flow, what was added lately and where each thing went, every ledger with what is
// open in it and today's time, the tray of unfiled entries, what is over and the record; and inside a ledger
// its entries in the flow's order. A tap on an entry opens its sheet (Task.tsx), its circle clears it and a swipe does what is
// done most; adding is the line at the top.

/** The tab's two sides, as the couch and the market are: what there is to work on, and the chores. */
type Side = 'ledgers' | 'chores'
const SIDES: { id: Side; label: string }[] = [{ id: 'ledgers', label: 'Ledgers' }, { id: 'chores', label: 'Chores' }]
/** The side you were on, remembered while the app runs. */
let side: Side = typeof location !== 'undefined' && new URLSearchParams(location.search).get('tab') === 'chores' ? 'chores' : 'ledgers'
const sideSubs = new Set<() => void>()
/** Turns the tab to one side: Settings sends you to the chores. */
export function showShelfSide(to: Side) {
  side = to
  sideSubs.forEach((f) => f())
}
const useSide = () => useSyncExternalStore((f) => (sideSubs.add(f), () => void sideSubs.delete(f)), () => side)

/** Where a row in Recently added takes you: the calendar at an event's day. */
export type ShowPlace = (where: 'calendar' | 'couch', at?: number) => void

export function Ledgers({ home = 0, onSearch, onShow }: { home?: number; onSearch?: (ledgerId?: string | null) => void; onShow?: ShowPlace }) {
  const s = useMayorly()
  const now = useNow(30_000)
  // The open page is remembered while the app runs (pages.ts), so leaving the tab and coming back keeps it;
  // tapping the Ledgers tab while on it goes back to the shelf.
  const side = useSide()
  const page = useRef<HTMLElement>(null)
  const turn = (to: Side) => {
    if (to === side) return
    // A toast is about the side it was said on, and so is what a tap there threw.
    dismissToast()
    leftScreen()
    page.current?.closest('.screen')?.scrollTo({ top: 0 })
    showShelfSide(to)
  }
  const open = usePage()
  const setOpen = (to: Page | null) => setPage(to)
  const firstHome = useRef(home)
  const key = pageKey(open)
  // One scroller holds the shelf and whatever is open over it: a page opens at its top, and the shelf comes back where
  // it was left. The page on its way out stays where it was looked at while it slides away.
  const wrap = useRef<HTMLDivElement>(null)
  const was = useRef(key)
  const left = useRef(0)
  useEffect(() => { if (home !== firstHome.current) { left.current = 0; setOpen(null) } }, [home]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const from = was.current
    was.current = key
    const screen = wrap.current?.closest('.screen')
    if (from === key || !screen) return
    const y = screen.scrollTop
    if (from === 'shelf') left.current = y
    const to = key === 'shelf' ? left.current : 0
    const leaving = wrap.current!.querySelector<HTMLElement>(`[data-page="${from}"]`)
    if (leaving) leaving.style.translate = `0 ${to - y}px`
    screen.scrollTop = to
    const here = wrap.current!.querySelector<HTMLElement>(`[data-page="${key}"]`)
    landOn(here?.querySelector<HTMLElement>(key === 'shelf' ? `[data-opens="${from}"]` : 'h1') ?? here?.querySelector('h1, [role=tab]'))
  }, [key])
  useEffect(() => { if (justVisited() && open) landOn(wrap.current?.querySelector('h1')) }, [open])
  const [editing, edit, closeForm] = useOpen<Ledger | 'new'>()
  const [sharing, share, closeShare] = useOpen<Ledger>()
  const flow = openFlow(s)
  const today = dayStats(s, todayFrom(s, now), now)
  const todayOf = (id: string | null) => today.byLedger.find((b) => b.ledgerId === id)?.focusMs ?? 0

  const openId = open?.kind === 'ledger' ? open.id : null
  const openLedger = openId ? s.ledgers.find((l) => l.id === openId) ?? null : null
  if (openId && !openLedger) {
    setOpen(null)
    return null
  }
  const icons = s.settings.ledgerView === 'icons'
  const form = (
    <>
      <AnimatePresence>{editing && <LedgerForm key={`ledger-form-${editing.n}`} ledger={editing.it === 'new' ? null : editing.it} onClose={closeForm} share={share} />}</AnimatePresence>
      <AnimatePresence>{sharing && <ShareSheet key={`share-${sharing.n}`} ledger={s.ledgers.find((l) => l.id === sharing.it.id) ?? sharing.it} onClose={closeShare} />}</AnimatePresence>
    </>
  )
  const tray = flow.filter((e) => e.ledgerId === null)
  // A ledger opens like an iOS push: it slides in over the shelf, which slips back and dims under
  // it, and Back plays it in reverse. Both pages are drawn for the whole move, so no frame is empty.
  const dir = open ? 1 : -1
  return (
    <div ref={wrap} className="push" data-current={key}>
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        {open ? (
          <motion.div key={key} data-page={key} className="push-page" style={{ zIndex: 2 }} custom={dir} variants={PUSH} initial="enter" animate="center" exit="leave">
            {open.kind === 'ledger' && <LedgerView ledger={openLedger} back={() => setOpen(null)} edit={() => openLedger && edit(openLedger)} share={() => openLedger && share(openLedger)} onSearch={onSearch} />}
            {open.kind === 'flow' && <Flow side={open.side} turn={(side) => setOpen({ kind: 'flow', side })} back={() => setOpen(null)} onSearch={onSearch && (() => onSearch())} />}
            {open.kind === 'past' && <Past side={open.side} words={open.words} look={(to) => setOpen({ kind: 'past', ...to })} back={() => setOpen(null)} />}
            {open.kind === 'record' && <Record back={() => setOpen(null)} openPast={() => { tap(); setOpen({ kind: 'past', side: 'cleared', words: '' }) }} />}
            {form}
          </motion.div>
        ) : (
    <motion.div key="shelf" data-page="shelf" className="push-page" style={{ zIndex: 0 }} custom={dir} variants={PUSH} initial="enter" animate="center" exit="leave">
      <header ref={page} className="top">
        <div className="pivot" role="tablist" aria-label="Ledgers and chores">
          {SIDES.map((x) => (
            <button key={x.id} type="button" role="tab" id={`shelf-${x.id}`} aria-selected={side === x.id} aria-controls="shelf-side" onClick={() => turn(x.id)}>
              {x.label}
              {side === x.id && <motion.i layoutId="shelf-bar" className="pivot-bar" transition={spring} />}
            </button>
          ))}
        </div>
        {side === 'ledgers' && s.ledgers.length > 0 && (
          <motion.button type="button" className="btn icon-btn" aria-label={icons ? 'Show as a list' : 'Show as big icons'} onClick={() => act({ type: 'settings/update', patch: { ledgerView: icons ? 'list' : 'icons' } })} whileTap={{ scale: 0.9 }}>
            {icons ? <Rows size={18} /> : <SquaresFour size={18} />}
          </motion.button>
        )}
        {side === 'ledgers' && onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task" onClick={() => onSearch()} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
        {side === 'ledgers' && <motion.button type="button" className="btn icon-btn" aria-label="New ledger" onClick={() => edit('new')} disabled={s.ledgers.length >= LEDGER_CAP} whileTap={{ scale: 0.9 }}><Plus size={18} /></motion.button>}
      </header>
      <motion.div key={side} id="shelf-side" role="tabpanel" aria-labelledby={`shelf-${side}`} initial={{ opacity: 0.2, x: side === 'chores' ? 28 : -28 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
      {side === 'chores' ? <Chores /> : <>
      {flow.length > 0 && (
        <div className="list shelf-flow">
          <button type="button" className="row" data-opens="flow" onClick={() => { tap(); setOpen({ kind: 'flow', side: 'all' }) }}>
            <span className="glyph"><ListNumbers size={20} /></span>
            <span className="row-main"><span className="row-title">Flow</span><span className="row-sub wrap">{flowSaid(s, now)}</span></span>
            <CaretRight size={16} className="row-end" />
          </button>
        </div>
      )}
      <RecentlyAdded now={now} onShow={onShow} />
      {icons ? (
        <LedgerIcons ledgers={s.ledgers} count={(id) => flow.filter((e) => e.ledgerId === id).length} today={todayOf} tray={tray.length} open={(id) => setOpen({ kind: 'ledger', id })} />
      ) : (
        <div className="list" style={{ marginTop: 8 }}>
          {s.ledgers.map((l) => {
            const n = flow.filter((e) => e.ledgerId === l.id).length
            const t = todayOf(l.id)
            return (
              <button type="button" key={l.id} className="row" data-opens={`ledger-${l.id}`} onClick={() => setOpen({ kind: 'ledger', id: l.id })}>
                <span className="glyph"><Glyph name={l.glyph} size={20} /></span>
                <span className="row-main">
                  <span className="row-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><LedgerDot ledger={l} />{l.name}<SharedMark ledgerId={l.id} /></span>
                  <span className="row-sub">{l.code}, {n} open{t >= 60_000 ? `, ${span(t)} today` : ''}{l.pays === false ? ', pays no coins' : ''}</span>
                </span>
                <CaretRight size={16} className="row-end" />
              </button>
            )
          })}
          {tray.length > 0 && (
            <button type="button" className="row" data-opens="ledger-tray" onClick={() => setOpen({ kind: 'ledger', id: null })}>
              <span className="glyph"><TrayArt size={20} /></span>
              <span className="row-main"><span className="row-title">Tray</span><span className="row-sub">{tray.length} not filed yet</span></span>
              <CaretRight size={16} className="row-end" />
            </button>
          )}
        </div>
      )}
      {s.ledgers.length === 0 && <p className="empty">No ledgers yet. A ledger is a part of your life that work is filed into: Home, Study, Work.</p>}
      <div className="list shelf-past">
        <button type="button" className="row" data-opens="past" onClick={() => { tap(); setOpen({ kind: 'past', side: 'cleared', words: '' }) }}>
          <span className="glyph"><ClockCounterClockwise size={20} /></span>
          <span className="row-main"><span className="row-title">History</span><span className="row-sub wrap">What you cleared, and the trash</span></span>
          <CaretRight size={16} className="row-end" />
        </button>
        <button type="button" className="row" data-opens="record" onClick={() => { tap(); setOpen({ kind: 'record' }) }}>
          <span className="glyph"><ChartBar size={20} /></span>
          <span className="row-main"><span className="row-title">Record</span><span className="row-sub wrap">Today, this week, this month</span></span>
          <CaretRight size={16} className="row-end" />
        </button>
      </div>
      </>}
      </motion.div>
      {form}
    </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * What was added in the last week, newest first, and where each thing is now: a line the clerk
 * sorted out of the tray shows its ledger as soon as it moves, an appointment its time on the
 * calendar. An open entry and a couch item open their sheet (Task.tsx), an event its day.
 */
function RecentlyAdded({ now, onShow }: { now: number; onShow?: ShowPlace }) {
  const s = useMayorly()
  const items = recentlyAdded(s, now)
  if (items.length === 0) return null
  return (
    <section className="recent">
      <h2 className="section-title">Recently added</h2>
      <div className="list">
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((r, i) => {
            const { icon, flag, sub, go } = faceOf(s, r, { chores: () => showShelfSide('chores'), event: onShow && ((start) => onShow('calendar', start)) })
            const body = (
              <>
                <span className="glyph">{icon}</span>
                <span className="row-main">
                  <span className="row-title">{titleShown(r.title)}</span>
                  {/* An event says when it is; the rest say when they came in. */}
                  <span className="row-sub">{flag}{r.kind === 'event' ? sub : `${sub}, ${agoLabel(r.at, now)}`}</span>
                </span>
                {go && <CaretRight size={16} className="row-end" />}
              </>
            )
            // Keyed by where it is, so a line the clerk moves out of the tray arrives in its new place.
            const key = `${r.kind}:${r.id}:${r.kind === 'entry' ? r.ledgerId ?? 'tray' : ''}`
            return go
              ? <motion.button type="button" key={key} className="row" data-task={((r.kind === 'entry' && !r.done) || r.kind === 'couch') ? r.id : undefined} onClick={go} {...rowIn(i)}>{body}</motion.button>
              : <motion.div key={key} className="row" {...(rowIn(i) as HTMLMotionProps<'div'>)} whileTap={undefined}>{body}</motion.div>
          })}
        </AnimatePresence>
      </div>
      <h2 className="section-title">Ledgers</h2>
    </section>
  )
}

/** Screen pixels per art pixel for a book: the largest whole scale two of them fit side by side at. */
const bookScale = (width: number) => Math.min(4, Math.max(1, Math.floor((width - 2 * GUTTER - ICON_GAP) / 2 / OPEN.w)))
// The grid reaches 6 px into the page's own gutter (.ledger-icons), so 3x fits a 430 px phone too.
const GUTTER = 14
const ICON_GAP = 12

/**
 * The ledgers as big icons, two to a row: each is the founder's open ledger (prop4x3.ledger.open, a
 * plain book until it is drawn), its glyph and code on the left page and what is open in it on the
 * right. The tray is his mail tray, standing on the same line as the books.
 */
function LedgerIcons({ ledgers, count, today, tray, open }: { ledgers: Ledger[]; count: (id: string) => number; today: (id: string) => number; tray: number; open: (id: string | null) => void }) {
  const [k, setK] = useState(() => bookScale(window.innerWidth))
  // By the page it is on, which is not as wide as the screen where two show or the clock stands at a side.
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const page = grid.current?.closest('.screen')
    if (!page) return
    const fit = () => setK(bookScale(page.clientWidth))
    fit()
    const seen = new ResizeObserver(fit)
    seen.observe(page)
    return () => seen.disconnect()
  }, [])
  const book = { width: OPEN.w * k, height: OPEN.h * k }
  const page = ([x, y, w, h]: (typeof PAGES)[number]) => ({ left: x * k, top: y * k, width: w * k, height: h * k })
  const arrive = (i: number) => ({ initial: { opacity: 0.3, y: 10 }, animate: { opacity: 1, y: 0, transition: { ...soft, delay: Math.min(i, 9) * 0.03 } } })
  return (
    <div className="ledger-icons" ref={grid}>
      {ledgers.map((l, i) => {
        const n = count(l.id)
        const t = today(l.id)
        const time = t >= 60_000 ? `${span(t)} today` : ''
        return (
          <motion.button type="button" key={l.id} data-opens={`ledger-${l.id}`} className={`ledger-icon ${k > 2 ? 'big' : ''}`} style={{ '--ledger': THEME_COLORS[l.theme ?? 'amber'] } as CSSProperties} aria-label={`${l.name}, ${n} open${time ? `, ${time}` : ''}`} onClick={() => open(l.id)} {...arrive(i)}>
            <span className="book" style={book}>
              <Pixel id="prop4x3.ledger.open" scale={k} fallback={<span className="book-plain"><i /><i /></span>} />
              <span className="book-page" style={page(PAGES[0])}>
                <Glyph name={l.glyph} size={k > 2 ? 40 : 28} />
                <b className="book-code">{l.code}</b>
              </span>
              <span className="book-page" style={page(PAGES[1])}>
                <b className="book-n">{n}</b>
                <span className="book-unit">open</span>
              </span>
            </span>
            <span className="ledger-icon-name">{l.name} <SharedMark ledgerId={l.id} size={13} /></span>
            <span className="ledger-icon-sub">{time || 'No time today'}</span>
          </motion.button>
        )
      })}
      {tray > 0 && (
        <motion.button type="button" data-opens="ledger-tray" className="ledger-icon" aria-label={`Tray, ${tray} not filed yet`} onClick={() => open(null)} {...arrive(ledgers.length)}>
          <span className="book" style={book}><TrayArt size={16 * 2 * k} /></span>
          <span className="ledger-icon-name">Tray</span>
          <span className="ledger-icon-sub">{tray} not filed yet</span>
        </motion.button>
      )}
    </div>
  )
}

const pushSpring = { type: 'spring', stiffness: 420, damping: 42 } as const
const PUSH: Variants = {
  // The ledger page is always above the shelf (a static z-index on each), whichever way it moves.
  enter: (d: number) => (d > 0 ? { x: '100%', opacity: 1 } : { x: '-28%', opacity: 0.4 }),
  center: { x: 0, opacity: 1, transition: pushSpring },
  leave: (d: number) => (d > 0 ? { x: '-28%', opacity: 0, transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] } } : { x: '100%', opacity: 1, transition: pushSpring }),
}

/** In a ledger's own box no word of the line says which one it goes in. */
const NO_LEDGERS: Ledger[] = []

function LedgerView({ ledger, back, edit, share, onSearch }: { ledger: Ledger | null; back: () => void; edit: () => void; share: () => void; onSearch?: (ledgerId?: string | null) => void }) {
  const s = useMayorly()
  const now = useNow(10_000)
  const marks = useMarks()
  const [title, setTitle] = useState('')
  const id = ledger?.id ?? null
  const entries = openFlow(s).filter((e) => e.ledgerId === id)
  // The page as rows: the tasks, and among them the headings of a ledger that has sections. What is folded away is no row.
  const sections = sectionsOf(s, id)
  const folded = useFolded()
  const groups = bySection(s, id, entries)
  const rows = rowsOf(groups, folded)
  const [more, showMore, closeMore] = useOpen<string>()
  // The section the box adds to, from "Add a task here" until its chip is pressed or the box is left empty.
  const [into, setInto] = useState<string | null>(null)
  const under = sections.find((x) => x.id === into) ?? null
  const box = useRef<HTMLInputElement>(null)
  const addTo = (x: Section) => {
    tap()
    // The page can be reached again, and the cursor is in the box, while this is still the tap: iOS brings the keyboard for no other focus.
    flushSync(() => { closeMore(); setInto(x.id) })
    foldSection(x.id, false)
    box.current?.focus({ preventScroll: true })
    box.current?.closest('.screen')?.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' })
  }
  const day = todayFrom(s, now)
  const cleared = s.entries.filter((e) => e.ledgerId === id && e.doneAt !== null && e.doneAt >= day).sort((a, b) => b.doneAt! - a.doneAt!)
  // Its day, how long and how often are read as in Capture, and stand under the box the same way.
  const read = useLineRead({ ...s, ledgers: NO_LEDGERS }, title, `ledger-${id ?? 'tray'}`)
  // A list pasted here, where there is room for one line: what to make of it is asked under the box.
  const [list, setList] = useState<string | null>(null)
  const offers = (text: string) => offerOf(s, text, Date.now(), () => crypto.randomUUID(), { into: id, under: under?.id, typed: title })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const offer = useMemo(() => (list === null ? null : offers(list)), [list, title, under, s.entries, s.leisure, s.chores, s.ledgers])
  const add = (line = title.trim(), asIs = read.asIs) => {
    if (!line) return
    const had = current()
    act(lineInto(s, line, id, asIs, under?.id))
    fillAdded(had)
    captured()
    setTitle('')
    read.clear()
  }
  const byId = new Map(entries.map((e) => [e.id, e]))
  const heading = (x: string) => {
    const g = headOf(x) === null ? undefined : groups.find((g) => g.section?.id === headOf(x))
    if (!g) return null
    const head = <SectionHead key={x} section={g.section!} count={g.tasks.length} folded={folded.has(g.section!.id)} onMore={marks ? undefined : () => showMore(g.section!.id)} />
    return marks ? <div key={x} className="hold-row is-fixed">{head}</div> : head
  }
  const ends = (e: Entry) => <><ByGuest e={e} /><RowCrop e={e} now={now} /></>
  const task = (x: string, i: number, still: boolean) => {
    const e = byId.get(x)!
    return <TaskRow e={e} i={i} now={now} still={still} onTap={() => { tap(); openTask(e.id, { said: ledger ? `in ${ledger.name}` : 'in the tray', holds: (o) => o.ledgerId === id, ledgerId: id }) }}>{ends(e)}</TaskRow>
  }
  const marked = (x: string) => {
    const e = byId.get(x)!
    const row = <MarkRow key={x} e={e} on={marks!.has(x)} now={now}>{ends(e)}</MarkRow>
    return sections.length ? <div key={x} className="hold-row">{row}</div> : row
  }
  // Put down among the rows of its page: with sections, the heading over it says which it is in now.
  const carried = (moved: string, over: string, now: string[]) => {
    if (sections.length) return actAll(droppedOn(current(), [moved], { ledgerId: id, ...restsUnder(now, moved, folded) }))
    const toIndex = placeAt(current(), over)
    if (toIndex !== null) act({ type: 'entry/move', id: moved, toIndex })
  }
  return (
    <>
      <header className="top">
        <button type="button" className="btn" onClick={back} style={{ paddingLeft: 12 }}><ArrowLeft size={18} />Ledgers</button>
        <span className="spacer" />
        {onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task" onClick={() => onSearch(ledger?.id ?? null)} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
        {ledger && canShare && <motion.button type="button" className="btn icon-btn" aria-label={`Share ${ledger.name}`} aria-haspopup="dialog" onClick={() => { tap(); share() }} whileTap={{ scale: 0.9 }}><UsersThree size={18} /></motion.button>}
        {ledger && <button type="button" className="btn" onClick={edit}><PencilSimple size={16} />Edit</button>}
      </header>
      <div className="title-row">
        <h1 className="title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {ledger ? <><LedgerDot ledger={ledger} />{ledger.name}<SharedMark ledgerId={ledger.id} size={20} /></> : 'Tray'}
        </h1>
        <SelectButton ids={rows.filter((x) => headOf(x) === null)} />
      </div>
      {ledger?.criterion && <p className="help" style={{ marginTop: -8, marginBottom: 12 }}>{ledger.criterion}</p>}
      {ledger && <Aim s={s} ledger={ledger} now={now} />}
      <input
        ref={box} className="field" value={title} onBlur={() => { if (!title.trim() && !offer) setInto(null) }} onChange={(e) => { read.changed(e.target.value, e.target.selectionStart ?? e.target.value.length); setTitle(e.target.value) }}
        onKeyDown={(e) => { if (!e.nativeEvent.isComposing && !read.key(e) && isEnter(e)) add() }}
        onPaste={(e) => { const words = e.clipboardData.getData('text'); if (offers(words)) { e.preventDefault(); setList(words) } }}
        placeholder={ledger ? `Add to ${under?.name ?? ledger.name}; ~30m sets an estimate` : 'Add to the tray; ~30m sets an estimate'} aria-label={under ? `New entry in ${under.name}` : 'New entry'} enterKeyHint="done"
      />
      {under && (
        <div className="cal-chips">
          <button type="button" className="cal-chip pick" aria-pressed onMouseDown={(e) => e.preventDefault()} onClick={() => { tap(); setInto(null) }} aria-label={`Under ${under.name}. Add to ${ledger!.name} alone`}><span>{under.name}</span><X size={13} weight="bold" /></button>
        </div>
      )}
      {!offer && <PartChips line={read} size={16} onPress={tap} />}
      <AnimatePresence initial={false}>
        {offer && <PastedList key="pasted" offer={offer} asItIs={() => add(oneLine(`${title} ${list}`), [])} onDone={() => { setList(null); setTitle(''); read.clear() }} onCancel={() => setList(null)} />}
      </AnimatePresence>
      <div className="ledger-open">
        {marks
          ? <div className={`list ${sections.length ? 'hold-list is-parted' : ''}`}>{rows.map((x) => heading(x) ?? marked(x))}</div>
          : <HoldList ids={rows} fixed={(x) => headOf(x) !== null} className={sections.length ? 'is-parted' : ''} onMove={carried} row={(x, i, still) => heading(x) ?? task(x, i, still)} />}
        {rows.length === 0 && <p className="empty">Nothing open here.</p>}
      </div>
      {ledger && !marks && <NewSection ledger={ledger} />}
      {cleared.length > 0 && (
        <>
          <h2 className="section-title">Cleared today</h2>
          <div className="list">
            {cleared.map((e) => (
              <div key={e.id} className="row">
                <button type="button" className="row-main chore-open" onClick={() => { tap(); openTask(e.id) }}><span className="row-title" style={{ color: 'var(--muted)' }}>{e.title}</span></button>
                <button type="button" className="btn" aria-label={`Reopen ${e.title}`} style={{ height: 36 }} onClick={() => reopenTask(e.id)}><ArrowCounterClockwise size={16} />Reopen</button>
              </div>
            ))}
          </div>
        </>
      )}
      <AnimatePresence>{more && ledger && <SectionSheet key={`section-${more.n}`} ledger={ledger} id={more.it} onAdd={addTo} onClose={closeMore} />}</AnimatePresence>
    </>
  )
}

function LedgerForm({ ledger, onClose, share }: { ledger: Ledger | null; onClose: () => void; share: (ledger: Ledger) => void }) {
  const s = useMayorly()
  const others = s.ledgers.filter((l) => l.id !== ledger?.id)
  const [name, setName] = useState(ledger?.name ?? '')
  const [code, setCode] = useState(ledger?.code ?? '')
  const [criterion, setCriterion] = useState(ledger?.criterion ?? '')
  const [theme, setTheme] = useState<LedgerTheme>(ledger?.theme ?? distinctTheme([...others.map((l) => l.theme), 'amber']))
  // A new ledger's icon follows its name until one is chosen.
  const [chosen, setGlyph] = useState<string | null>(glyphKey(ledger?.glyph) ?? null)
  const [pays, setPays] = useState(ledger?.pays !== false)
  const [hours, setHours] = useState(ledger?.aimMin ? String(+(ledger.aimMin / 60).toFixed(2)) : '')
  const aimMin = hoursTyped(hours)
  const [confirm, yes] = useArm()
  const worn = others.map((l) => glyphKey(l.glyph)).filter((g): g is string => !!g)
  const glyph = chosen ?? (name.trim() ? localGlyph(name, criterion, worn) : null) ?? 'book-open'
  const taken = others.some((l) => l.code === code.toUpperCase())
  const changed = !ledger
    ? !!name.trim()
    : name !== ledger.name || (code && code !== ledger.code) || criterion !== ledger.criterion || theme !== (ledger.theme ?? 'amber') || glyph !== (glyphKey(ledger.glyph) ?? 'book-open') || pays !== (ledger.pays !== false) || (aimMin !== undefined && aimMin !== (ledger.aimMin ?? null))
  // Done, a swipe down or a tap outside keeps what was typed, as Save does, when it can be kept.
  const close = () => (changed && name.trim() && !taken ? save() : onClose())
  // The suggested code is worked out while typing and kept still once saved, as the sheet leaves.
  const saved = useRef(false)
  const hint = useRef('Two to four letters')
  if (!saved.current) hint.current = name.trim() ? deriveCode(name, others.map((l) => l.code)) : 'Two to four letters'
  const codeHint = hint.current
  const save = () => {
    if (!name.trim() || taken) return
    saved.current = true
    captured()
    if (ledger) act({ type: 'ledger/update', id: ledger.id, patch: { name, code: code || ledger.code, criterion, glyph, pays, theme, ...(aimMin === undefined ? {} : { aimMin }) } })
    else {
      const id = crypto.randomUUID()
      actAll([{ type: 'ledger/create', id, name, code: code || undefined, criterion, glyph, pays, theme }, ...(aimMin ? [{ type: 'ledger/update' as const, id, patch: { aimMin } }] : [])])
    }
    onClose()
  }
  const auto = () => {
    const g = localGlyph(name, criterion, worn)
    if (g) setGlyph(g)
    setTheme(distinctTheme([...others.map((l) => l.theme), 'amber']))
  }
  return (
    <Sheet title={ledger ? 'Edit ledger' : 'New ledger'} onClose={close}>
      <label className="label" htmlFor="ln">Name</label>
      <input id="ln" data-field="title" className="field" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Reading" />
      <label className="label" htmlFor="lc">Code</label>
      <input id="lc" className="field" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))} placeholder={codeHint} autoCapitalize="characters" />
      {taken && <p className="error">{code} is already on the shelf.</p>}
      <label className="label" htmlFor="lk">What belongs in it</label>
      <textarea id="lk" data-field="note" className="field" value={criterion} onChange={(e) => setCriterion(e.target.value)} placeholder={EXAMPLES.belongs} />
      <span className="label">Colour</span>
      <div className="swatches" role="radiogroup" aria-label="Colour">
        {LEDGER_THEMES.map((t) => (
          <button type="button" key={t} role="radio" aria-checked={t === theme} aria-label={t} className={`swatch ${others.some((l) => (l.theme ?? 'amber') === t) && t !== theme ? 'taken' : ''}`} style={{ background: THEME_COLORS[t] }} onClick={() => setTheme(t)} />
        ))}
      </div>
      <span className="label" style={{ display: 'flex', alignItems: 'center' }}>
        <span style={{ flex: 1 }}>Icon</span>
        <button type="button" className="btn" style={{ height: 32 }} onClick={auto} disabled={!name.trim()}>Auto</button>
      </span>
      <div className="glyphs" role="radiogroup" aria-label="Icon">
        {GLYPH_NAMES.map((g) => (
          <button type="button" key={g} role="radio" aria-checked={g === glyph} aria-label={g} style={{ opacity: worn.includes(g) && g !== glyph ? 0.4 : 1 }} onClick={() => setGlyph(g)}>
            <Glyph name={g} size={20} />
          </button>
        ))}
      </div>
      <div className="list" style={{ marginTop: 16 }}>
        <div className="row">
          <span className="row-main"><span className="row-title">Pays coins</span><span className="row-sub">Off for work you are paid for in money</span></span>
          <Toggle on={pays} onChange={setPays} label="Pays coins" />
        </div>
      </div>
      <AimField value={hours} onChange={setHours} />
      {ledger && (
        <div className="menu" style={{ marginTop: 16 }}>
          {/* What was typed here is kept first, as on any way out of the form. */}
          {canShare && <button type="button" onClick={() => { tap(); close(); share(ledger) }}><UsersThree size={20} />Share this ledger</button>}
          <button type="button" className="danger" data-armed={confirm || undefined} onClick={() => { if (yes()) { act({ type: 'ledger/delete', id: ledger.id }); onClose() } }}>
            <Trash size={20} />{confirm ? 'Delete: its entries go to the tray' : 'Delete ledger'}
          </button>
        </div>
      )}
    </Sheet>
  )
}
