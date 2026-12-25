import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion, type HTMLMotionProps, type Variants } from 'motion/react'
import { rowIn, soft, spring } from './motion'
import { MagnifyingGlass, SquaresFour, Rows, ArrowCounterClockwise, ArrowDown, ArrowLeft, ArrowUp, Broom, CalendarBlank, CaretRight, Check, PencilSimple, Play, Plus, Trash } from '@phosphor-icons/react'
import {
  choreNamed, choresOf, choreTitle, dayStats, deriveCode, parseEstimate, entryTomatoes, LEDGER_CAP, LEDGER_THEMES, onDeskId, openFlow, span, startOfDay, tomatoLabel,
  type Entry, type Ledger, type LedgerTheme,
} from '@core/index'
import { Glyph, GLYPH_NAMES, glyphKey, localGlyph } from '../../renderer/src/lib/glyphs'
import { distinctTheme, THEME_COLORS } from '../../renderer/src/lib/themes'
import { Pixel } from '../../renderer/src/lib/Pixel'
import { OPEN, PAGES } from '../../renderer/src/deck/shelfLayout'
import { act, actAll, current, useMayorly, useNow } from '../store'
import { filedText, movedBack } from '../../shared/chores'
import { dismissToast, showToast } from '../toast'
import { captured, tap } from '../feel'
import { leftScreen } from '../juice'
import { Chores } from './Chores'
import { CouchArt, LedgerDot, Sheet, Toggle, Tomato, TrayArt, useArm, useOpen } from './parts'
import { agoLabel, recentlyAdded } from '../recent'
import { dayTimeLabel } from '../calendar'
import { isEnter } from '../../shared/ime'

// The shelf: what was added lately and where each thing went, every ledger with what is open in
// it and today's time, the tray of unfiled entries, and inside a ledger its entries in the flow's
// order. A tap on an entry offers what can be done with it; adding is the line at the top.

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

type Open = { kind: 'ledger'; id: string | null } | null
let lastOpen: Open = null

/** Where a row in Recently added takes you: the couch, or the calendar at an event's day. */
export type ShowPlace = (where: 'calendar' | 'couch', at?: number) => void

export function Ledgers({ home = 0, onSearch, onShow }: { home?: number; onSearch?: (ledgerId?: string | null) => void; onShow?: ShowPlace }) {
  const s = useMayorly()
  const now = useNow(30_000)
  // The open ledger is remembered while the app runs, so leaving the tab and coming back keeps it;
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
  const [open, setOpenState] = useState<Open>(() => lastOpen)
  const setOpen = (o: Open) => { lastOpen = o; setOpenState(o) }
  const firstHome = useRef(home)
  useEffect(() => { if (home !== firstHome.current) setOpen(null) }, [home]) // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, edit, closeForm] = useOpen<Ledger | 'new'>()
  const [menu, openMenu, closeMenu] = useOpen<Entry>()
  const flow = openFlow(s)
  const today = dayStats(s, startOfDay(now), now)
  const todayOf = (id: string | null) => today.byLedger.find((b) => b.ledgerId === id)?.focusMs ?? 0

  const openLedger = open?.id ? s.ledgers.find((l) => l.id === open.id) ?? null : null
  if (open?.id && !openLedger) {
    setOpen(null)
    return null
  }
  const icons = s.settings.ledgerView === 'icons'
  const form = <AnimatePresence>{editing && <LedgerForm key={`ledger-form-${editing.n}`} ledger={editing.it === 'new' ? null : editing.it} onClose={closeForm} />}</AnimatePresence>
  const tray = flow.filter((e) => e.ledgerId === null)
  // A ledger opens like an iOS push: it slides in over the shelf, which slips back and dims under
  // it, and Back plays it in reverse. Both pages are drawn for the whole move, so no frame is empty.
  const dir = open ? 1 : -1
  return (
    <div className="push">
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        {open ? (
          <motion.div key={`ledger-${open.id ?? 'tray'}`} className="push-page" style={{ zIndex: 2 }} custom={dir} variants={PUSH} initial="enter" animate="center" exit="leave">
            <LedgerView ledger={openLedger} back={() => setOpen(null)} edit={() => openLedger && edit(openLedger)} onSearch={onSearch} />
            {form}
          </motion.div>
        ) : (
    <motion.div key="shelf" className="push-page" style={{ zIndex: 0 }} custom={dir} variants={PUSH} initial="enter" animate="center" exit="leave">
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
        {side === 'ledgers' && onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task and start it" onClick={() => onSearch()} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
        {side === 'ledgers' && <motion.button type="button" className="btn icon-btn" aria-label="New ledger" onClick={() => edit('new')} disabled={s.ledgers.length >= LEDGER_CAP} whileTap={{ scale: 0.9 }}><Plus size={18} /></motion.button>}
      </header>
      <motion.div key={side} id="shelf-side" role="tabpanel" aria-labelledby={`shelf-${side}`} initial={{ opacity: 0.2, x: side === 'chores' ? 28 : -28 }} animate={{ opacity: 1, x: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
      {side === 'chores' ? <Chores /> : <>
      <RecentlyAdded now={now} onEntry={openMenu} onShow={onShow} />
      {icons ? (
        <LedgerIcons ledgers={s.ledgers} count={(id) => flow.filter((e) => e.ledgerId === id).length} today={todayOf} tray={tray.length} open={(id) => setOpen({ kind: 'ledger', id })} />
      ) : (
        <div className="list" style={{ marginTop: 8 }}>
          {s.ledgers.map((l) => {
            const n = flow.filter((e) => e.ledgerId === l.id).length
            const t = todayOf(l.id)
            return (
              <button type="button" key={l.id} className="row" onClick={() => setOpen({ kind: 'ledger', id: l.id })}>
                <span className="glyph"><Glyph name={l.glyph} size={20} /></span>
                <span className="row-main">
                  <span className="row-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><LedgerDot ledger={l} />{l.name}</span>
                  <span className="row-sub">{l.code}, {n} open{t >= 60_000 ? `, ${span(t)} today` : ''}{l.pays === false ? ', pays no coins' : ''}</span>
                </span>
                <CaretRight size={16} className="row-end" />
              </button>
            )
          })}
          {tray.length > 0 && (
            <button type="button" className="row" onClick={() => setOpen({ kind: 'ledger', id: null })}>
              <span className="glyph"><TrayArt size={20} /></span>
              <span className="row-main"><span className="row-title">Tray</span><span className="row-sub">{tray.length} not filed yet</span></span>
              <CaretRight size={16} className="row-end" />
            </button>
          )}
        </div>
      )}
      {s.ledgers.length === 0 && <p className="empty">No ledgers yet. A ledger is a part of your life that work is filed into: Legal, Dance, Career.</p>}
      </>}
      </motion.div>
      {form}
      <AnimatePresence>{menu && <EntryMenu key={`entry-menu-${menu.n}`} entry={menu.it} onClose={closeMenu} />}</AnimatePresence>
    </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/**
 * What was added in the last week, newest first, and where each thing is now: a line the clerk
 * sorted out of the tray shows its ledger as soon as it moves, an appointment its time on the
 * calendar. An open entry opens its menu (to move it), a couch item the couch, an event its day.
 */
function RecentlyAdded({ now, onEntry, onShow }: { now: number; onEntry: (e: Entry) => void; onShow?: ShowPlace }) {
  const s = useMayorly()
  const items = recentlyAdded(s, now)
  if (items.length === 0) return null
  const tz = s.settings.calendar.tz
  return (
    <section className="recent">
      <h2 className="section-title">Recently added</h2>
      <div className="list">
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((r, i) => {
            let icon: ReactNode
            let sub: string
            let go: (() => void) | null = null
            if (r.kind === 'entry') {
              const l = s.ledgers.find((x) => x.id === r.ledgerId)
              const entry = s.entries.find((x) => x.id === r.id)
              icon = l ? <span className="glyph-dot" style={{ color: 'var(--muted)' }}><Glyph name={l.glyph} size={18} /><LedgerDot ledger={l} /></span> : <TrayArt size={18} />
              sub = r.done ? `${l?.name ?? 'Tray'}, cleared` : l ? `${l.name}${r.guess ? ', the clerk\'s best guess' : ''}` : 'Tray, not filed yet'
              if (entry && !r.done) go = () => { tap(); onEntry(entry) }
            } else if (r.kind === 'chore') {
              icon = <Broom size={18} />
              sub = r.often ? `Chores, ${r.often}` : 'Chores'
              go = () => showShelfSide('chores')
            } else if (r.kind === 'couch') {
              icon = <CouchArt size={18} />
              sub = 'Couch'
              if (onShow) go = () => onShow('couch')
            } else {
              const start = r.start
              icon = <CalendarBlank size={18} />
              sub = `Calendar, ${dayTimeLabel(start, tz)}`
              if (onShow) go = () => onShow('calendar', start)
            }
            const body = (
              <>
                <span className="glyph">{icon}</span>
                <span className="row-main">
                  <span className="row-title">{r.title}</span>
                  {/* An event says when it is; the rest say when they came in. */}
                  <span className="row-sub">{r.kind === 'event' ? sub : `${sub}, ${agoLabel(r.at, now)}`}</span>
                </span>
                {go && <CaretRight size={16} className="row-end" />}
              </>
            )
            // Keyed by where it is, so a line the clerk moves out of the tray arrives in its new place.
            const key = `${r.kind}:${r.id}:${r.kind === 'entry' ? r.ledgerId ?? 'tray' : ''}`
            return go
              ? <motion.button type="button" key={key} className="row" onClick={go} {...rowIn(i)}>{body}</motion.button>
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
  useEffect(() => {
    const fit = () => setK(bookScale(window.innerWidth))
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  const book = { width: OPEN.w * k, height: OPEN.h * k }
  const page = ([x, y, w, h]: (typeof PAGES)[number]) => ({ left: x * k, top: y * k, width: w * k, height: h * k })
  const arrive = (i: number) => ({ initial: { opacity: 0.3, y: 10 }, animate: { opacity: 1, y: 0, transition: { ...soft, delay: Math.min(i, 9) * 0.03 } } })
  return (
    <div className="ledger-icons">
      {ledgers.map((l, i) => {
        const n = count(l.id)
        const t = today(l.id)
        const time = t >= 60_000 ? `${span(t)} today` : ''
        return (
          <motion.button type="button" key={l.id} className={`ledger-icon ${k > 2 ? 'big' : ''}`} style={{ '--ledger': THEME_COLORS[l.theme ?? 'amber'] } as CSSProperties} aria-label={`${l.name}, ${n} open${time ? `, ${time}` : ''}`} onClick={() => open(l.id)} {...arrive(i)}>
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
            <span className="ledger-icon-name">{l.name}</span>
            <span className="ledger-icon-sub">{time || 'No time today'}</span>
          </motion.button>
        )
      })}
      {tray > 0 && (
        <motion.button type="button" className="ledger-icon" aria-label={`Tray, ${tray} not filed yet`} onClick={() => open(null)} {...arrive(ledgers.length)}>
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

function LedgerView({ ledger, back, edit, onSearch }: { ledger: Ledger | null; back: () => void; edit: () => void; onSearch?: (ledgerId?: string | null) => void }) {
  const s = useMayorly()
  const now = useNow(10_000)
  const [title, setTitle] = useState('')
  const [menu, openMenu, closeMenu] = useOpen<Entry>()
  const id = ledger?.id ?? null
  const entries = openFlow(s).filter((e) => e.ledgerId === id)
  const day = startOfDay(now)
  const cleared = s.entries.filter((e) => e.ledgerId === id && e.doneAt !== null && e.doneAt >= day).sort((a, b) => b.doneAt! - a.doneAt!)
  const add = () => {
    if (!title.trim()) return
    // "~40m" at the end is the estimate, as in Capture.
    const { rest, minutes } = parseEstimate(title)
    act({ type: 'entry/add', title: rest.replace(/\s+/g, ' ').trim() || title, ledgerId: id, estimateMin: minutes })
    captured()
    setTitle('')
  }
  return (
    <>
      <header className="top">
        <button type="button" className="btn" onClick={back} style={{ paddingLeft: 12 }}><ArrowLeft size={18} />Ledgers</button>
        <span className="spacer" />
        {onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task and start it" onClick={() => onSearch(ledger?.id ?? null)} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
        {ledger && <button type="button" className="btn" onClick={edit}><PencilSimple size={16} />Edit</button>}
      </header>
      <h1 className="title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {ledger ? <><LedgerDot ledger={ledger} />{ledger.name}</> : 'Tray'}
      </h1>
      {ledger?.criterion && <p className="help" style={{ marginTop: -8, marginBottom: 12 }}>{ledger.criterion}</p>}
      <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => isEnter(e) && add()} placeholder={ledger ? `Add to ${ledger.name}; ~30m sets an estimate` : 'Add to the tray; ~30m sets an estimate'} aria-label="New entry" enterKeyHint="done" />
      <div className="list" style={{ marginTop: 10 }}>
        <AnimatePresence initial={false} mode="popLayout">
          {entries.map((e, i) => {
            const crop = entryTomatoes(s, e.id, now)
            return (
              <motion.button type="button" key={e.id} className="row" onClick={() => openMenu(e)} {...rowIn(i)}>
                <span className="row-main">
                  <span className="row-title">{e.title}</span>
                  {e.estimateMin ? <span className="row-sub">{e.estimateMin} min</span> : null}
                </span>
                {crop >= 0.1 && <span className="row-end num row-crop"><Tomato /><b>{tomatoLabel(crop)}</b></span>}
              </motion.button>
            )
          })}
        </AnimatePresence>
        {entries.length === 0 && <p className="empty">Nothing open here.</p>}
      </div>
      {cleared.length > 0 && (
        <>
          <h2 className="section-title">Cleared today</h2>
          <div className="list">
            {cleared.map((e) => (
              <div key={e.id} className="row">
                <span className="row-main"><span className="row-title" style={{ color: 'var(--muted)' }}>{e.title}</span></span>
                <button type="button" className="btn" style={{ height: 36 }} onClick={() => { tap(); dismissToast(); act({ type: 'entry/reopen', id: e.id }) }}><ArrowCounterClockwise size={16} />Reopen</button>
              </div>
            ))}
          </div>
        </>
      )}
      <AnimatePresence>{menu && <EntryMenu key={`entry-menu-${menu.n}`} entry={menu.it} onClose={closeMenu} />}</AnimatePresence>
    </>
  )
}

/** What the ledger list calls the chores. */
const CHORES = '@chores'
/** A task that is a chore: onto the chore list, which rests ask from. */
function toChores(entry: Entry) {
  const was = current()
  act({ type: 'entry/toChore', id: entry.id })
  const c = choresOf(current()).find((x) => !choresOf(was).some((y) => y.id === x.id))
  if (!c) return
  const back = movedBack(was, current())
  showToast(`${c.title} ${filedText(c)}.`, { name: c.title, undo: () => actAll(back), still: () => choresOf(current()).some((x) => x.id === c.id) })
}

function EntryMenu({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const s = useMayorly()
  const [title, setTitle] = useState(entry.title)
  const [estimate, setEstimate] = useState(entry.estimateMin ? String(entry.estimateMin) : '')
  const [confirm, yes] = useArm()
  const live = s.entries.find((e) => e.id === entry.id)
  const goneNow = !live || live.doneAt !== null
  // Once the entry is cleared or deleted the sheet keeps what it showed while it slides away.
  // What it says about the desk is read once, as it opens: a Start now from here must not turn into
  // On the desk now as the sheet leaves.
  const kept = useRef({ flow: openFlow(s), onDesk: onDeskId(s) === entry.id && s.desk.status !== 'idle' })
  if (!goneNow) kept.current = { ...kept.current, flow: openFlow(s) }
  const flow = kept.current.flow
  const index = flow.findIndex((e) => e.id === entry.id)
  const done = (a: () => void) => () => {
    a()
    onClose()
  }
  const saveText = () => {
    const patch: { title?: string; estimateMin?: number | null } = {}
    if (title.trim() && title.trim() !== entry.title) patch.title = title.trim()
    const est = estimate.trim() ? Math.round(Number(estimate)) : null
    if (est !== entry.estimateMin && (est === null || (Number.isFinite(est) && est > 0))) patch.estimateMin = est
    if (Object.keys(patch).length) act({ type: 'entry/update', id: entry.id, patch })
  }
  // Once cleared or deleted the sheet keeps drawing what it had while it slides away.
  const gone = goneNow
  const onDesk = kept.current.onDesk
  const crop = entryTomatoes(s, entry.id, Date.now())
  return (
    <Sheet title="Entry" short onClose={() => { saveText(); onClose() }}>
      <label className="label" htmlFor="et">Title</label>
      <textarea id="et" className="field entry-title" rows={2} value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveText} />
      <label className="label" htmlFor="ee">Estimate, minutes</label>
      <input id="ee" className="field num" inputMode="numeric" value={estimate} onChange={(e) => setEstimate(e.target.value.replace(/[^0-9]/g, ''))} onBlur={saveText} placeholder="None" />
      <label className="label" htmlFor="el">Ledger</label>
      <select id="el" className="field" value={entry.ledgerId ?? ''} onChange={(e) => { if (e.target.value === CHORES) toChores(entry); else act({ type: 'entry/update', id: entry.id, patch: { ledgerId: e.target.value || null } }); onClose() }}>
        <option value="">Tray</option>
        {s.ledgers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        {/* Its time on the desk belongs to a task, and no two chores have one name. */}
        {!onDesk && !s.segments.some((x) => x.entryId === entry.id) && !choreNamed(choresOf(s), choreTitle(entry.title)) && <option value={CHORES}>Chores</option>}
      </select>
      <div className="menu" style={{ marginTop: 16 }}>
        {onDesk ? <button type="button" disabled><Play size={20} />On the desk now</button> : <button type="button" disabled={gone} onClick={done(() => { saveText(); act({ type: 'desk/select', entryId: entry.id, ledgerId: entry.ledgerId }) })}><Play size={20} />Start now</button>}
        <button type="button" onClick={done(() => { const place = openFlow(s).findIndex((x) => x.id === entry.id); act({ type: 'entry/complete', id: entry.id }); showToast(`Cleared ${entry.title}`, () => { act({ type: 'entry/reopen', id: entry.id }); act({ type: 'entry/move', id: entry.id, toIndex: place }) }) })}><Check size={20} />Clear</button>
        {index > 0 && <button type="button" onClick={() => act({ type: 'entry/move', id: entry.id, toIndex: index - 1 })}><ArrowUp size={20} />Earlier in the flow</button>}
        {index >= 0 && index < flow.length - 1 && <button type="button" onClick={() => act({ type: 'entry/move', id: entry.id, toIndex: index + 1 })}><ArrowDown size={20} />Later in the flow</button>}
        <button type="button" className="danger" data-armed={confirm || undefined} onClick={() => { if (yes()) done(() => { const place = openFlow(s).findIndex((x) => x.id === entry.id); act({ type: 'entry/delete', id: entry.id }); showToast(`Deleted ${entry.title}`, () => { act({ type: 'entry/restore', id: entry.id }); act({ type: 'entry/move', id: entry.id, toIndex: place }) }) })() }}>
          <Trash size={20} />{confirm ? (crop >= 0.1 ? 'Delete: its tomatoes go too' : 'Tap again to delete') : 'Delete'}
        </button>
      </div>
    </Sheet>
  )
}

function LedgerForm({ ledger, onClose }: { ledger: Ledger | null; onClose: () => void }) {
  const s = useMayorly()
  const others = s.ledgers.filter((l) => l.id !== ledger?.id)
  const [name, setName] = useState(ledger?.name ?? '')
  const [code, setCode] = useState(ledger?.code ?? '')
  const [criterion, setCriterion] = useState(ledger?.criterion ?? '')
  const [theme, setTheme] = useState<LedgerTheme>(ledger?.theme ?? distinctTheme([...others.map((l) => l.theme), 'amber']))
  // A new ledger's icon follows its name until one is chosen.
  const [chosen, setGlyph] = useState<string | null>(glyphKey(ledger?.glyph) ?? null)
  const [pays, setPays] = useState(ledger?.pays !== false)
  const [confirm, yes] = useArm()
  const worn = others.map((l) => glyphKey(l.glyph)).filter((g): g is string => !!g)
  const glyph = chosen ?? (name.trim() ? localGlyph(name, criterion, worn) : null) ?? 'book-open'
  const taken = others.some((l) => l.code === code.toUpperCase())
  const changed = !ledger
    ? !!name.trim()
    : name !== ledger.name || (code && code !== ledger.code) || criterion !== ledger.criterion || theme !== (ledger.theme ?? 'amber') || glyph !== (glyphKey(ledger.glyph) ?? 'book-open') || pays !== (ledger.pays !== false)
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
    if (ledger) act({ type: 'ledger/update', id: ledger.id, patch: { name, code: code || ledger.code, criterion, glyph, pays, theme } })
    else act({ type: 'ledger/create', name, code: code || undefined, criterion, glyph, pays, theme })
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
      <input id="ln" className="field" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="Reading" />
      <label className="label" htmlFor="lc">Code</label>
      <input id="lc" className="field" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))} placeholder={codeHint} autoCapitalize="characters" />
      {taken && <p className="error">{code} is already on the shelf.</p>}
      <label className="label" htmlFor="lk">Criterion</label>
      <textarea id="lk" className="field" value={criterion} onChange={(e) => setCriterion(e.target.value)} placeholder="What belongs in this ledger, in one sentence." />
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
      {ledger && (
        <div className="menu" style={{ marginTop: 16 }}>
          <button type="button" className="danger" data-armed={confirm || undefined} onClick={() => { if (yes()) { act({ type: 'ledger/delete', id: ledger.id }); onClose() } }}>
            <Trash size={20} />{confirm ? 'Delete: its entries go to the tray' : 'Delete ledger'}
          </button>
        </div>
      )}
    </Sheet>
  )
}
