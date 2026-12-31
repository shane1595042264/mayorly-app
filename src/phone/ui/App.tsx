import { App as CapApp } from '@capacitor/app'
import { android } from '../android'
import { backTo } from '../back'
import { marking, stopMarks } from '../marks'
import { anySheet } from '../sheets'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useFeedback } from '../feedback'
import { Feedback } from './Feedback'
import { AnimatePresence, motion } from 'motion/react'
import { onFeel, tap } from '../feel'
import { leftScreen } from '../juice'
import { CalendarBlank, Couch as CouchIcon, Plus, SquaresFour, Timer as TimerIcon, type Icon } from '@phosphor-icons/react'
import { onShown } from '../links'
import { useSpread } from '../spread'
import { onVisit, pageBack, setPage, visitPage } from '../pages'
import { DayHost } from './DayRun'
import { onOpened } from '../shared'
import { onShowCalendar, openTask } from '../taskacts'
import { taskById } from '../tasks'
import { web } from '../platform'
import { onWebKey, type WebKey } from '../webkeys'
import { Calendar, showDayOf } from './Calendar'
import { Capture } from './Capture'
import { Couch, showCouchSide } from './Couch'
import { Ledgers, showShelfSide } from './Ledgers'
import { Picker, type PickerScope } from './Picker'
import { ac } from '../../renderer/src/lib/sfx'
import { Settings } from './Settings'
import { Sheet, useOpen } from './parts'
import { TaskHost } from './Task'
import { Timer } from './Timer'
import { Ais } from './Ais'
import { EyeCover } from '../../renderer/src/hud/EyeCover'
import { skipEyes, useEyes } from '../eyes'
import { closeNews, useNews } from '../news'
import { WhatsNew } from './WhatsNew'
import { WelcomeHost } from './Welcome'
import { SaveNote } from './SaveNote'
import { Unsaved } from './Unsaved'
import { MarkBar } from './MarkBar'
import { dismissToast, dropHeldToast, fitName, linesOf, showToast, stillUndoable, useToast, type Toast } from '../toast'
import { blockView, clock } from '@core/index'
import { act, current, useMayorly, useNow } from '../store'
import { art, type ArtId } from '../../renderer/src/lib/art'
import { Pixel } from '../../renderer/src/lib/Pixel'
import { Wobble } from '../../renderer/src/hud/Wobble'

// Four places, the desk first, and the inbox in the middle of them: one tap from anywhere to type
// or say a task. The picker, the capture and Settings (the gear on the Desk) are sheets over
// whichever place is open. The bar keeps five spaces so the inbox stays in its middle: the calendar
// came in beside it and the couch moved to the end, where Settings was (MAYOR-59).

const Keys = web ? lazy(() => import('./Keys')) : null

type Tab = 'desk' | 'ledgers' | 'calendar' | 'couch'
const TABS = [
  { id: 'desk', label: 'Desk', icon: TimerIcon },
  { id: 'ledgers', label: 'Ledgers', icon: SquaresFour },
  { id: 'calendar', label: 'Calendar', icon: CalendarBlank },
  { id: 'couch', label: 'Couch', icon: CouchIcon },
] as const
const isTab = (t: string | null): t is Tab => TABS.some((x) => x.id === t)

/** Each place's drawing in the bar, by the founder; the calendar has none yet, and one not drawn yet is Phosphor's. */
function tabArt(id: Tab, on: boolean): ArtId | null {
  if (id === 'desk') return 'icon.tomato'
  // The ledger book lies open while you are in it.
  if (id === 'ledgers') return on && art('icon.ledger.open') ? 'icon.ledger.open' : 'icon.ledger.closed'
  if (id === 'couch') return 'icon.couch'
  return null
}

/**
 * The bar's drawings at 2x: 32 px, near the 24 px line icons' weight, since a 16 px drawing reads
 * small on a phone. Each sits in the line icons' 24 px slot and spills 4 px above it (into the tab's
 * padding) and below it (into the gap over the label, whose letters start lower), so the labels stay
 * level and the bar keeps its height.
 */
const TAB_ART_SCALE = 2

function TabIcon({ id, on, Line }: { id: Tab; on: boolean; Line: Icon }) {
  const line = <Line size={24} weight={on ? 'fill' : 'regular'} aria-hidden />
  const drawn = tabArt(id, on)
  if (!drawn || !art(drawn)) return line
  const spill = (24 - 16 * TAB_ART_SCALE) / 2
  return <span className="tab-art"><Pixel id={drawn} scale={TAB_ART_SCALE} style={{ margin: spill }} /></span>
}

export function App({ restored = null }: { restored?: { at: number; gone: boolean } | null }) {
  const toast = useToast()
  const [copy, setCopy] = useState(restored)
  // ?tab= opens a place; ?tab=settings, from before Settings was a sheet, opens the desk with it up.
  const [tab, setTab] = useState<Tab>(() => {
    const t = new URLSearchParams(location.search).get('tab')
    // The market is the couch's other side (Couch.tsx reads the same word), and the chores are the ledgers' (Ledgers.tsx).
    return isTab(t) ? t : t === 'market' ? 'couch' : t === 'chores' ? 'ledgers' : 'desk'
  })
  // With two pages the desk has the left one, and the place that turns on the right one is the last that was no desk.
  const spread = useSpread()
  const lastPlace = useRef<Tab>('ledgers')
  if (tab !== 'desk') lastPlace.current = tab
  const place = spread ? lastPlace.current : tab
  const deskShown = useRef(true)
  deskShown.current = spread || tab === 'desk'
  const [settingsOpen, setSettingsOpen] = useState(() => new URLSearchParams(location.search).get('tab') === 'settings')
  const closeSettings = useCallback(() => setSettingsOpen(false), [])
  const [picking, setPicking] = useState(() => new URLSearchParams(location.search).has('pick'))
  // Each opening is a new picker, so a quick reopen never brings back the last search.
  const [opens, setOpens] = useState(0)
  const kbProxy = useRef<HTMLInputElement>(null)
  const [scope, setScope] = useState<PickerScope | undefined>(undefined)
  const openPicker = (where?: PickerScope) => {
    tap()
    // The first sound of a session builds the audio context; do it now, inside this tap, so the
    // first pick does not stall while it is made.
    ac()
    setScope(where)
    kbProxy.current?.focus({ preventScroll: true })
    setOpens((n) => n + 1)
    setPicking(true)
  }
  const closePicker = useCallback(() => setPicking(false), [])
  const [capturing, openCapture, closeCapture] = useOpen<true>(new URLSearchParams(location.search).has('capture') ? true : null)
  const [ais, openAis, closeAis] = useOpen<true>(new URLSearchParams(location.search).get('tab') === 'ai' ? true : null)
  const feedback = useFeedback()
  const eyes = useEyes()
  const news = useNews()
  // Starting anything, from any sheet or tab, brings the timer to the front: you see it running.
  useEffect(() => onFeel((f) => {
    if (f !== 'start') return
    // A toast waiting under a sheet was about the screen being left; it does not come back over the Desk.
    dropHeldToast()
    setPicking(false)
    closeCapture()
    // Siri starts one with Settings up.
    closeSettings()
    setTab('desk')
  }), [closeSettings])
  // Which way a tab change slides: toward the tab's place in the bar.
  const [dir, setDir] = useState(1)
  const order = TABS.map((t) => t.id as Tab)
  // Tapping the tab you are on takes that place back to its top: the shelf from inside a ledger.
  const [home, setHome] = useState(0)
  const go = (t: Tab) => {
    if (t === place) {
      tap()
      setHome((n) => n + 1)
      document.querySelector('.stage:not(.stage-desk) > .screen')?.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    tap()
    setDir(order.indexOf(t) > order.indexOf(place) ? 1 : -1)
    // A toast is about the place it was said in: it does not follow you over another one's list.
    dismissToast()
    setTab(t)
  }
  // A browser's keyboard (webkeys.ts), at whatever the screen is now.
  const [keys, showKeys, closeKeys] = useOpen<true>()
  const keyed = useRef<(k: WebKey) => void>(() => {})
  keyed.current = (k) => {
    if (k === 'new') { tap(); openCapture(true) }
    else if (k === 'find') openPicker()
    else if (k === 'settings') setSettingsOpen(true)
    else if (k === 'keys') showKeys(true)
    else if (k !== 'go') { if (k !== tab) go(k) }
    else if (current().desk.status === 'idle') openPicker()
    else act({ type: current().desk.status === 'running' ? 'desk/pause' : 'desk/resume' })
  }
  // From the moment there is something to see: an ordinary effect runs a little after that, and a key in between was lost.
  useLayoutEffect(() => onWebKey((k) => keyed.current(k)), [])
  useEffect(() => onShowCalendar((t) => { showDayOf(t, current().settings.calendar.tz); setSettingsOpen(false); setTab('calendar') }), [])
  // A widget was tapped (shared.ts).
  useEffect(() => onOpened((o) => {
    closePicker()
    setSettingsOpen(false)
    if (o.to === 'capture') return openCapture(true)
    closeCapture()
    setTab('desk')
    if (o.to === 'task' && taskById(current(), o.id)) openTask(o.id)
  }), [])
  // A link from another app, or in a task's notes (links.ts).
  useEffect(() => onShown((to) => {
    closePicker()
    if (to === 'capture') return openCapture(true)
    if (to === 'ai') return openAis(true)
    setSettingsOpen(to === 'settings')
    if (to === 'settings') return
    if (typeof to === 'object') return visitPage({ kind: 'ledger', id: to.ledger })
    if (to === 'chores' || to === 'ledgers') showShelfSide(to)
    else if (to === 'market' || to === 'couch') showCouchSide(to)
    setTab(to === 'chores' ? 'ledgers' : to === 'market' ? 'couch' : to)
  }), [])
  useEffect(() => onFeel((f) => {
    if (f === 'start') setDir(-1)
  }), [])
  // A page of the Ledgers tab asked for from another place: the flow from the Desk, what was cleared from the search.
  useEffect(() => onVisit((to) => {
    setPage(to)
    showShelfSide('ledgers')
    setPicking(false)
    if (tabRef.current === 'ledgers') return
    setDir(1)
    dismissToast()
    setTab('ledgers')
  }), [])
  // What a tap threw on the screen being left goes with it, and so does the run of taps.
  useEffect(() => leftScreen(), [place])
  // A block that turns over while another place is open is said in a toast, not only heard.
  const tabRef = useRef(tab)
  tabRef.current = tab
  useEffect(() => {
    if (!android) return
    const listener = CapApp.addListener('backButton', () => {
      const where = backTo(anySheet(), marking(), tabRef.current)
      if (where === 'sheet') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
      else if (where === 'selection') stopMarks()
      else if (where === 'leave') void CapApp.minimizeApp()
      else if (where !== 'page' || !pageBack()) {
        setDir(-1)
        setTab('desk')
      }
    })
    return () => { void listener.then((h) => h.remove()) }
  }, [])
  useEffect(() => onFeel((f) => {
    if (f !== 'block' || deskShown.current) return
    setTimeout(() => {
      const s = current()
      const b = s.desk.block
      if (!b || s.desk.status === 'idle') return
      const title = s.entries.find((e) => e.id === b.entryId)?.title ?? s.leisure.find((x) => x.id === b.leisureId)?.title
      const mins = b.durationMs ? `, ${Math.round(b.durationMs / 60_000)} min` : ''
      // Said once the sheet that is up has gone, and only while it is still so.
      const still = () => { const is = current().desk; return is.status !== 'idle' && is.block?.kind === b.kind && is.block.entryId === b.entryId && is.block.leisureId === b.leisureId }
      showToast(b.kind === 'rest' ? `${b.label || 'Rest'}${mins}` : `${b.kind === 'leisure' ? 'Couch' : 'Focus'}${title ? `: ${title}` : mins}`, { still })
    }, 0)
  }), [])
  const desk = <Timer openPicker={() => openPicker()} openSettings={() => setSettingsOpen(true)} openAis={() => { tap(); openAis(true) }} />
  return (
    <div className="app">
      {spread && <section className="stage stage-desk" aria-label="Desk"><div className="screen">{desk}</div></section>}
      <div className="stage" data-place={place}>
      <AnimatePresence key={spread ? 'two' : 'one'} initial={false} custom={dir}>
        <motion.main
          className={`screen ${place === 'calendar' ? 'screen-cal' : ''}`}
          key={place} data-place={place}
          custom={dir}
          variants={{
            // The new screen slides across on its own ground, over the old one, which slips back
            // and dims: an iOS push, so the two never mix into one picture.
            enter: (d: number) => ({ x: `${d * 100}%`, zIndex: 2 }),
            center: { x: '0%', zIndex: 2, transition: { type: 'spring', stiffness: 360, damping: 38 } },
            leave: (d: number) => ({ x: `${d * -28}%`, opacity: 0.4, zIndex: 1, transition: { type: 'spring', stiffness: 360, damping: 38 } }),
          }}
          initial="enter"
          animate="center"
          exit="leave"
        >
          {place === 'desk' && desk}
          {place === 'ledgers' && <Ledgers home={home} onSearch={(ledgerId) => openPicker(ledgerId === undefined ? undefined : { ledgerId })} onShow={(where, at) => { if (at !== undefined) showDayOf(at, current().settings.calendar.tz); if (where === 'couch') showCouchSide('couch'); go(where) }} />}
          {place === 'calendar' && <Calendar home={home} />}
          {place === 'couch' && <Couch onSearch={() => openPicker({ couch: true })} />}
        </motion.main>
      </AnimatePresence>
      </div>
      <Unsaved />
      <MarkBar />
      <nav className="tabbar" aria-label="Places">
        {TABS.filter((t) => !spread || t.id !== 'desk').map((t, i) => (
          <span key={t.id} style={{ display: 'contents' }}>
            {i === (spread ? 0 : 2) && (
              <button type="button" className="tab capture-tab" onClick={() => { tap(); kbProxy.current?.focus({ preventScroll: true }); openCapture(true) }} aria-label="Capture a task">
                <motion.span className="capture-dot" tabIndex={-1} whileTap={{ scale: 0.86, rotate: 90 }} transition={{ type: 'spring', stiffness: 520, damping: 26 }}><Plus size={24} weight="bold" aria-hidden /></motion.span>
              </button>
            )}
            <motion.button type="button" className="tab" aria-current={place === t.id ? 'page' : undefined} onClick={() => go(t.id)} whileTap={{ scale: 0.9 }}>
              <TabIcon id={t.id} on={place === t.id} Line={t.icon} />
              {t.id === 'desk' && tab !== 'desk' ? <DeskLabel /> : t.label}
              {place === t.id && <motion.i layoutId="tab-dot" className="tab-dot" transition={{ type: 'spring', stiffness: 500, damping: 34 }} />}
            </motion.button>
          </span>
        ))}
      </nav>
      {/* One toast at a time: the last leaves before the next comes, never text over text. */}
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div key={toast.id} className="toast" role="status" initial={{ clipPath: 'inset(50% 50% 50% 50% round 14px)', y: 10 }} animate={{ clipPath: 'inset(0% 0% 0% 0% round 14px)', y: 0, transition: { type: 'spring', stiffness: 520, damping: 34, delay: 0.22 } }} exit={{ clipPath: 'inset(50% 0% 50% 0% round 14px)', transition: { duration: 0.16 } }} transition={{ type: 'spring', stiffness: 520, damping: 34 }}>
            <ToastText toast={toast} />
            {toast.undo && <motion.button type="button" whileTap={{ scale: 0.92 }} onClick={() => { tap(); if (stillUndoable(toast)) toast.undo?.(); dismissToast() }}>{toast.action ?? 'Undo'}</motion.button>}
          </motion.div>
        )}
      </AnimatePresence>
      {/* A stand-in field focused inside the tap that opens the picker: iOS raises the keyboard only
          for a focus a touch made, and keeps it up as focus moves on to the picker's search. */}
      <input ref={kbProxy} className="kb-proxy" aria-hidden tabIndex={-1} />
      <AnimatePresence>{picking && <Picker key={`picker-${opens}`} scope={scope} onClose={closePicker} />}</AnimatePresence>
      <TaskHost />
      <DayHost />
      <AnimatePresence>{copy && <SaveNote key="copy" copy={copy} onClose={() => setCopy(null)} />}</AnimatePresence>
      <AnimatePresence>{capturing && <Capture key={`capture-${capturing.n}`} onClose={closeCapture} />}</AnimatePresence>
      <AnimatePresence>{ais && <Ais key={`ais-${ais.n}`} onClose={closeAis} />}</AnimatePresence>
      <AnimatePresence>{feedback && <Feedback key={`feedback-${feedback.n}`} shot={feedback.shot} />}</AnimatePresence>
      <AnimatePresence>
        {settingsOpen && (
          <Sheet key="settings" title="Settings" className="settings-sheet" onClose={closeSettings}>
            <Settings inSheet openChores={() => { closeSettings(); showShelfSide('chores'); setTab('ledgers') }} />
          </Sheet>
        )}
      </AnimatePresence>
      {/* The welcome of a first run, and Help, over the sheet they were asked for in. */}
      <WelcomeHost />
      {Keys && <Suspense fallback={null}><AnimatePresence>{keys && <Keys key={keys.n} onClose={closeKeys} />}</AnimatePresence></Suspense>}
      {/* Over any sheet, also the one it was asked for in. */}
      <AnimatePresence>{news && <WhatsNew key={`news-${news.n}`} card={news} close={closeNews} />}</AnimatePresence>
      {/* The eye break, over everything. */}
      {eyes && <EyeCover until={eyes.until} onSkip={current().settings.eyes.skipped === 'never' ? undefined : () => { tap(); skipEyes() }} />}
    </div>
  )
}

/** Off the desk, the Desk tab shows what is left of the block, so a running clock is always in sight. */
function DeskLabel() {
  const s = useMayorly()
  const now = useNow(1000)
  const v = blockView(s, now)
  if (!v || s.desk.status === 'idle') return <>Desk</>
  const left = v.block.durationMs === null ? null : Math.max(0, v.block.durationMs - v.elapsedMs)
  const paused = s.desk.status !== 'running'
  return <span className={`tab-live num ${paused ? 'paused' : ''} ${v.block.kind === 'rest' ? 'rest' : ''}`}><span className="sr-only">Desk, {paused ? 'on hold at' : v.block.kind === 'rest' ? 'rest' : ''} </span>{left === null ? clock(v.elapsedMs, false) : clock(left)}</span>
}

const measurer = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null

/**
 * A toast's words, its name cut short as little as it takes for the whole change to fit its two
 * lines: measured in its own font at its own width before it is painted, so a long name never
 * pushes out what happened ("due Tue, Dec 22" cut to "due Tue,").
 */
function ToastText({ toast }: { toast: Toast }) {
  const box = useRef<HTMLSpanElement>(null)
  const [text, setText] = useState(toast.text)
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !measurer || !toast.name) return setText(toast.text)
    const cs = getComputedStyle(el)
    measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const spacing = parseFloat(cs.letterSpacing) || 0
    const measure = (w: string) => measurer.measureText(w).width + spacing * w.length
    // A little short of the box: the dancing letters are set one by one and lose a hair of kerning.
    const width = el.clientWidth * 0.96
    setText(fitName(toast.text, toast.name, (t) => linesOf(t, measure, width) <= 2))
  }, [toast])
  return <span ref={box}><Wobble text={text} /></span>
}
