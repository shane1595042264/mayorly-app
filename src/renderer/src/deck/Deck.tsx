import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { ChatCircleText, Question, X } from '@phosphor-icons/react'
import { balance, type MayorlyState } from '@core/index'
import type { BuildNotes } from '../../../shared/bridge'
import { AGAIN, newsFor } from '../../../shared/notes'
import { BUILD } from '../../../shared/build'
import { bridge } from '../bridge'
import { useShownCoins } from '../lib/coinView'
import { hasCalendarAsk, onCalendarAsk } from '../lib/calendarAsk'
import { onDeckTab, takeDeckTab, takeNews } from '../lib/deckTab'
import { sfx } from '../lib/sound'
import { actionFor, keyLabel, keymapOpen, keysFor, recordUse } from '../lib/keymap'
import { current } from '../store'
import { AiTab } from './AiTab'
import { CalendarTab } from './CalendarTab'
import { ChoresTab } from './ChoresTab'
import { FlowTab } from './FlowTab'
import { Keymap } from './Keymap'
import { LeisureTab } from './LeisureTab'
import { RecordTab } from './RecordTab'
import { SettingsTab } from './SettingsTab'
import { ShelfTab } from './ShelfTab'
import { WhatsNew } from './WhatsNew'
import { Feedback } from './Feedback'
import { SyncMark } from './SyncMark'
import { onFeedback, takeFeedback, type FeedbackAsk } from '../lib/feedback'
import { tip } from '../lib/tips'
import { openHelp } from '../lib/welcome'
import { closeOne, dropMarks } from '../lib/marks'
import { dropCount } from '../lib/count'
import { IS_LINUX, IS_MAC } from '../lib/keys'
import { counting } from '../lib/steps'
import { useFilesCaught } from '../lib/filesDesk'
import { UndoBar } from './UndoBar'
import { stepIn, useDialog } from '../lib/a11y'

const TABS = ['Flow', 'Calendar', 'Shelf', 'Chores', 'Record', 'AI', 'Settings'] as const
/** Leisure has no tab of its own: it is behind the sofa in the Shelf's room, and asked for by its name as the tabs are. */
type Tab = (typeof TABS)[number] | 'Leisure'
const isTab = (t: string): t is Tab => t === 'Leisure' || (TABS as readonly string[]).includes(t)
/** The tab a page stands under, and where it is in their order. */
const under = (t: Tab): (typeof TABS)[number] => (t === 'Leisure' ? 'Shelf' : t)
const place = (t: Tab): number => TABS.indexOf(under(t)) + (t === 'Leisure' ? 0.5 : 0)

let remembered: Tab = 'Flow'

export function Deck({ s, close, kind }: { s: MayorlyState; close: () => void; kind: 'electron' | 'web' }) {
  // The header's coin count: while coins fly to or from it, it counts as they land.
  const shownCoins = useShownCoins(balance(s))
  // A picture or a file pasted or dropped on a row goes onto that task.
  useFilesCaught()
  // A shelf with no ledgers is where a new install starts.
  const [tab, setTabState] = useState<Tab>(() => {
    const asked = takeDeckTab()
    if (asked && isTab(asked)) return (remembered = asked)
    return hasCalendarAsk() ? 'Calendar' : s.ledgers.length === 0 && remembered === 'Flow' ? 'Shelf' : remembered
  })
  const [keymap, setKeymap] = useState(false)
  const [news, setNews] = useState<BuildNotes[] | null>(null)
  const openNotes = () => setNews(newsFor(BUILD.sections, [IS_MAC ? 'mac' : IS_LINUX ? 'linux' : 'windows']).slice(0, AGAIN))
  useEffect(() => {
    let on = true
    void bridge.whatsNew().then((fresh) => {
      if (!on) return
      const asked = takeNews()
      if (fresh.length) setNews(fresh)
      else if (asked) openNotes()
    })
    return () => void (on = false)
  }, [])
  // Closing the deck itself also puts the card away.
  useEffect(() => {
    if (news) return () => bridge.seenBuild()
  }, [news])
  // A request for the clerk about the calendar arrives: that tab, now.
  useEffect(() => onCalendarAsk(() => setTab('Calendar')), [])
  // The schedule hotkey with the deck already open: that tab, now.
  useEffect(() => onDeckTab((t) => {
    takeDeckTab()
    if (isTab(t)) setTab(t)
    if (takeNews()) openNotes()
  }), [])
  const closeNotes = () => setNews(null)
  // Feedback: the header's button, the tray's Send feedback, or a screenshot taken while the deck is open.
  const [feedback, setFeedback] = useState<FeedbackAsk | null>(() => takeFeedback())
  useEffect(() => onFeedback(() => setFeedback(takeFeedback())), [])
  useEffect(() => bridge.onFeedbackShot((shot) => setFeedback((f) => ({ shot: shot ?? f?.shot ?? null }))), [])
  // Read by the key handler below, which is not remade when the card opens or closes: it once read
  // `news` from the render it was made in, so after Got it every key stayed ignored until the app
  // happened to render again (an idle desk never did).
  const newsOpen = useRef(false)
  newsOpen.current = !!news || !!feedback
  const panel = useRef<HTMLElement>(null)
  useDialog(panel)
  const reduce = useReducedMotion()

  /** Which way the last tab change went: the new page slides in from that side. */
  const turn = useRef(1)
  const setTab = (t: Tab) => {
    turn.current = place(t) >= place(remembered) ? 1 : -1
    remembered = t
    setTabState(t)
    sfx.tick()
  }

  // The row of tabs is one stop for Tab, and the arrows go along it from there.
  const alongTabs = (e: ReactKeyboardEvent) => {
    const to = e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ? null : stepIn(e.key, TABS.indexOf(under(tab)), TABS.length)
    if (to === null) return
    e.preventDefault()
    e.stopPropagation()
    setTab(TABS[to])
    document.getElementById(`tab-${TABS[to]}`)?.focus()
  }

  // The sofa in the Shelf's room, and the way back.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [toLeisure, toShelf] = useMemo(() => [() => setTab('Leisure'), () => setTab('Shelf')], [])

  // The deck's own keys, from the keymap: close, the tabs, and the Keymap screen itself.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || newsOpen.current) return
      // A tab from anywhere, a box included, and the way to one where a number by itself is how far j goes.
      if ((IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey && /^[1-7]$/.test(e.key)) {
        e.preventDefault()
        setTab(TABS[Number(e.key) - 1])
        return recordUse('deck.tab')
      }
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select')
      if (typing) {
        if (e.key === 'Escape') (typing as HTMLElement).blur()
        return
      }
      const st = current()
      const a = st ? actionFor(e, 'deck', st.settings) : null
      if (a === 'deck.undo' || a === 'deck.redo') {
        e.preventDefault()
        void bridge.undo(a === 'deck.redo')
        return recordUse(a)
      }
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const i = TABS.indexOf(under(remembered))
      if (a === 'deck.close') dropCount() || closeOne() || dropMarks() || close()
      else if (a === 'deck.prevTab') setTab(TABS[(i + TABS.length - 1) % TABS.length])
      else if (a === 'deck.nextTab') setTab(TABS[(i + 1) % TABS.length])
      else if (a === 'deck.keymap') setKeymap(true)
      // While j or k is held a digit is how far, and where Settings says so it always is (lib/steps.ts).
      else if (!a && !e.shiftKey && /^[1-7]$/.test(e.key) && !counting() && st?.settings.tips.digits !== 'rows') setTab(TABS[Number(e.key) - 1])
      else return
      e.preventDefault()
      recordUse(a ?? 'deck.tab')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <motion.div
      className="deck-wrap"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
      // Not the second press of a double click on the tomato, whose first one opened it.
      onMouseDown={(e) => e.target === e.currentTarget && e.detail < 2 && close()}
    >
      {/* Flat at rest: no tilt and no lean toward the pointer, since any 3D turn resamples the
          founder's sprites inside. It still comes up out of the screen as it opens; at z 0 Motion
          writes no transform at all, so every sprite lands on whole pixels. */}
      <motion.section
        className="deck"
        initial={reduce ? false : { z: -120, opacity: 0 }}
        animate={{ z: 0, opacity: 1 }}
        // Springier than it was: it rises a touch past the screen and settles back, Balatro's bounce.
        transition={{ type: 'spring', stiffness: 300, damping: 17 }}
        role="dialog"
        aria-modal="true"
        aria-label="Deck"
        tabIndex={-1}
        ref={panel}
      >
        <header className="deck-head">
          <span className="deck-mark caps">Mayorly</span>
          <div className="tabs" role="tablist" aria-label="Pages of the deck" onKeyDown={alongTabs}>
            <span className="key" aria-hidden="true">{keyLabel(keysFor('deck.prevTab', s.settings)[0] ?? '')}</span>
            {TABS.map((t, i) => (
              <button key={t} id={`tab-${t}`} role="tab" aria-selected={under(tab) === t} tabIndex={under(tab) === t ? 0 : -1} aria-controls="deck-panel" className={`tab caps ${under(tab) === t ? 'on' : ''}`} onClick={() => setTab(t)} {...tip('deck.tab', `open ${t}`, String(i + 1))}>
                {t}
                <span className="tab-n mono num" aria-hidden="true">{i + 1}</span>
                {under(tab) === t && <motion.i layoutId="tab-bar" className="tab-bar" />}
              </button>
            ))}
            <span className="key" aria-hidden="true">{keyLabel(keysFor('deck.nextTab', s.settings)[0] ?? '')}</span>
          </div>
          <SyncMark />
          <button className="deck-feedback" onClick={openHelp} aria-label="Help" {...tip('deck.help')}>
            <Question size={16} />
            <span className="caps">Help</span>
          </button>
          <button className="deck-feedback" onClick={() => setFeedback({ shot: null })} aria-label="Send feedback">
            <ChatCircleText size={16} />
            <span className="caps">Feedback</span>
          </button>
          <span className="deck-balance" role="img" aria-label={`${balance(s)} coins`}>
            <span className="mono num">{shownCoins.toLocaleString()}</span>
            <span className="caps dim">Coins</span>
          </span>
          <button className="deck-close" onClick={close} aria-label="Close the deck" {...tip('deck.close', 'close the deck')}>
            <X size={18} />
          </button>
        </header>

        {/* layoutScroll: cards that animate their layout (the market's) stay put while this box scrolls. */}
        {/* Each tab's page slides in from the side you moved toward, past its place and back (the body is
            remade for each tab, so it starts at its top). */}
        <motion.div
          layoutScroll
          key={tab}
          className="deck-body"
          data-tab={tab}
          role="tabpanel"
          id="deck-panel"
          aria-labelledby={`tab-${under(tab)}`}
          initial={reduce ? false : { opacity: 0, x: 28 * turn.current }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: 'spring', stiffness: 520, damping: 26 }}
        >
          {tab === 'Flow' && <FlowTab s={s} />}
          {tab === 'Calendar' && <CalendarTab s={s} />}
          {tab === 'Shelf' && <ShelfTab s={s} leisure={toLeisure} />}
          {tab === 'Chores' && <ChoresTab s={s} />}
          {tab === 'Leisure' && <LeisureTab s={s} back={toShelf} />}
          {tab === 'Record' && <RecordTab s={s} />}
          {tab === 'AI' && <AiTab s={s} />}
          {tab === 'Settings' && <SettingsTab s={s} kind={kind} openKeymap={() => setKeymap(true)} openNotes={openNotes} />}
        </motion.div>
        <UndoBar s={s} />
        {keymap && <Keymap s={s} close={() => setKeymap(false)} />}
        {news && <WhatsNew news={news} close={closeNotes} />}
        {feedback && !news && <Feedback shot={feedback.shot} close={() => setFeedback(null)} />}
      </motion.section>
    </motion.div>
  )
}
