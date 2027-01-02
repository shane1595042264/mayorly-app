import { readerWords } from '../../shared/ai/names'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useDraft } from '../../renderer/src/lib/useDraft'
import { useLineRead } from '../../renderer/src/lib/lineRead'
import { PartChips } from '../../renderer/src/lib/PartChips'
import { AnimatePresence, motion } from 'motion/react'
import { announce, captured, refuse, tap } from '../feel'
import { Broom, CalendarPlus, ListChecks, ListPlus, Microphone, Paperclip, Play, Stop } from '@phosphor-icons/react'
import { useAccount } from '../account'
import { captureLine, captureShown, clearNotice, keepAsTask, placeAsk, sweepLater, sweepTray, useClerk } from '../ai'
import type { TimeAsk } from '../../shared/capture'
import { isEnter } from '../../shared/ime'
import { isList } from '../../shared/chores'
import { KNOBS, saidOf } from '../../shared/commands'
import { stripInstruction, type OrderWay } from '../../shared/instruct'
import { fromFields } from '../calendar'
import { dictationAvailable, listen } from '../dictation'
import { closeOrder, isOrderUnread, supersetIn, UNREAD, useOrder } from '../orders'
import { addOffer, offerOf, oneLine } from '../pastelist'
import { act, actAll, useMayorly } from '../store'
import { addList, LIST_UNDO_MS } from '../taskacts'
import { listLines, newLines } from '../tasks'
import { setSaid, slotsSaid } from '../supersets'
import { closeTalk, giveLine, talkLeft, useTalk, wayOf } from '../told'
import { keepTyped } from '../typed'
import { findTasks, foldSearch, levelSaid, onDeskId, placeInShelf, prefixClerk, readLine, whenSaid, type FileRef } from '@core/index'
import { OrderCard } from './Order'
import { CouchArt, LedgerDot, Sheet, TrayArt } from './parts'
import { marked } from './Picker'
import { FilesHeld } from '../../renderer/src/lib/Files'
import { useHeldFiles } from '../../renderer/src/lib/addFiles'
import { JustAdded, type Added } from './Recent'
import { TalkCard } from './Told'
import { Glyph } from '../../renderer/src/lib/glyphs'
import '../capture.css'

// The inbox, one tap from anywhere, with the keyboard up as it comes: type a line or say it, and the clerk
// files it into a ledger (or onto the couch, or the calendar). Return adds it and the box is ready for the
// next, however long the clerk takes: each line is on the list below, where it went as soon as that is known.
// A pull leaves, also from the box itself. Add and start puts it on the desk at once and the clerk moves it afterwards. With no AI key, the line is filed
// by its first word when that names a ledger, else it waits in the tray. Something for the calendar
// with a time goes straight on as an event; with only a day, the sheet asks for the time, and a
// sheet closed before it was given keeps the line as a task. Several lines, pasted from another app,
// are offered as so many tasks, or as one with them on its checklist, with one Undo for all of them (pastelist.ts); the
// clerk reads them in one go after. What was read out of a line stands under it, a chip for each, and one tapped says that
// its words are meant as they are written. A line that is said to Mayorly and is nothing to do is done here too
// (told.ts), and `/ss study 25, home 10 x3` starts a superset, both as on a computer.

export function Capture({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const { ai, notice, ask } = useClerk()
  const { account } = useAccount()
  // A sheet swiped away with a line in it has it again when it is opened.
  const [text, setDraft] = useDraft('capture')
  const setText = (t: string) => { setDraft(t); keepTyped(t) }
  // A photo, a picture or a file for the task the line becomes.
  const held = useHeldFiles()
  const [listening, setListening] = useState(false)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<Added[]>([])
  const count = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const stopRef = useRef<(() => Promise<void>) | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const reads = ai?.reads ?? null
  const tray = s.entries.filter((e) => e.ledgerId === null && e.doneAt === null).length
  const canTalk = dictationAvailable()
  // Several lines: each a task of its own, but those that are on the list already, or one task with them to tick off.
  const several = isList(text)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const offer = useMemo(() => (several ? offerOf(s, text, Date.now(), () => crypto.randomUUID()) : null), [several, text, s.entries, s.leisure, s.chores, s.ledgers])
  // The same line twice, or a name with one thing under it, is no list.
  const lines = several && !offer ? listLines(text) : null
  const fresh = offer ? offer.fresh : lines ? newLines(s, text).length : 0
  // Said to Mayorly, not to be done by hand; and a superset in a line, which starts as it is added.
  const order = useOrder()
  const talk = useTalk()
  const way = several || held.files.length ? null : wayOf(text, s)
  const set = several ? null : supersetIn(text, s, () => crypto.randomUUID())
  const read = useLineRead(s, text, 'capture', !several && !way && !set)
  // When, as the words say it, for whoever hears the page: "due Fri 5 PM", "rings tomorrow 9 AM"; how much it matters, and under which heading.
  const tz = s.settings.calendar.tz
  const is = !several && !way && text.trim() ? readLine(text, s.ledgers, Date.now(), tz, s.settings.reminders.morningMin, read.asIs) : null
  const when = is ? whenSaid(is, Date.now(), tz).slice(2) : ''
  const heard = [when, is?.level ? levelSaid(is.level) : '', is?.sectionId ? `in ${placeInShelf(s, is)}` : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())
  const existing = !several && !way && !set && text.trim().length >= 3 ? findTasks(s, text, 3) : []
  // Under the buttons, so they never move as you type; held as they were once one is tapped.
  const [leaving, setLeaving] = useState<typeof existing | null>(null)
  const shown = leaving ?? existing
  const deskAtLeave = useRef<string | null>(null)
  // The line is exactly a task you already have: Add and Return start that task, never a copy.
  const same = existing.find((f) => foldSearch(f.kind === 'entry' ? f.entry.title : f.item.title) === foldSearch(prefixClerk.file(text.trim(), s.ledgers).title || text))
  const acting = useRef(false)
  const startExisting = (f: NonNullable<typeof same>) => {
    if (acting.current) return
    acting.current = true
    tap()
    const onDesk = (f.kind === 'entry' ? f.entry.id : f.item.id) === onDeskId(s)
    act(f.kind === 'entry' ? { type: 'desk/select', entryId: f.entry.id, ledgerId: f.entry.ledgerId } : { type: 'desk/select', leisureId: f.item.id })
    if (onDesk) announce('start')
    setText('')
    read.clear()
    onClose()
  }

  useEffect(() => {
    clearNotice()
    closeOrder()
    closeTalk()
    captureShown(true)
    // The keyboard is up from the tap that opened this (App's stand-in took it), and the microphone stands over it.
    field.current?.focus({ preventScroll: true })
    return () => {
      void stopRef.current?.()
      captureShown(false)
      closeOrder()
      talkLeft()
      // Closed without a time for the calendar: the line is kept as a task, and a toast says where.
      keepAsTask()
    }
  }, [])
  // With nothing to scroll in it, a pull down on the box takes the sheet away.
  const [pulls, setPulls] = useState(true)
  useLayoutEffect(() => { const el = field.current; if (el) setPulls(el.scrollHeight <= el.clientHeight + 1) }, [text])

  const toggleMic = async () => {
    setError(null)
    if (listening) {
      await stopRef.current?.()
      return
    }
    // The keyboard goes: what is heard is written in the box, and it is all there is to look at.
    field.current?.blur()
    const before = text.trim() ? `${text.trim()} ` : ''
    try {
      stopRef.current = await listen((heard, final) => {
        setText(before + heard)
        if (final) {
          setListening(false)
          stopRef.current = null
        }
      })
      setListening(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  // The sheet gives way to the word of what was added, whose Undo takes all of it back.
  const addAll = async (as: 'many' | 'one' = 'many') => {
    if ((as === 'many' && !fresh) || busy || acting.current) return
    acting.current = true
    if (listening) await stopRef.current?.()
    captured()
    if (offer ? addOffer(offer, as) : addList(text)) sweepLater(LIST_UNDO_MS + 1000)
    setText('')
    read.clear()
    onClose()
  }

  const add = async (start: boolean, asTask = false) => {
    const typed = oneLine(text)
    const line = asTask ? stripInstruction(typed) : typed
    // One press is one line: nothing is added twice while the microphone is on its way down.
    if (!line || busy || acting.current || held.coming) return
    const { files } = held
    const { asIs } = read
    if (same && !files.length) { setLeaving(existing); deskAtLeave.current = onDeskId(s); return startExisting(same) }
    if (set && !asTask && !files.length) return startSet()
    // What the clerk answered to the line before this one has been read; one it still asks about stays.
    closeOrder()
    closeTalk()
    acting.current = true
    if (listening) await stopRef.current?.()
    setText('')
    read.clear()
    held.clear()
    captured()
    // With a picture or a file it is something to do, never an instruction (`way`).
    if (way && !asTask) {
      acting.current = false
      // One that turns out to be something to do is filed like any other.
      if (!(await giveLine(line, way))) await file(stripInstruction(line))
      return
    }
    if (start) {
      setBusy(true)
      await captureLine(line, true, files, asIs).finally(() => setBusy(false))
      return onClose()
    }
    // The next line may be written while the clerk reads this one, and the one before it.
    acting.current = false
    await file(line, files, asIs)
  }
  const file = async (line: string, files: FileRef[] = [], asIs: string[] = []) => {
    const n = ++count.current
    setAdded((all) => [{ n, text: line, ids: null }, ...all])
    const ids = await captureLine(line, false, files, asIs).catch(() => [])
    setAdded((all) => all.flatMap((x) => (x.n !== n ? [x] : ids.length ? [{ ...x, ids }] : [])))
  }
  const startSet = () => {
    if (!set?.ok) return refuse()
    acting.current = true
    setText('')
    actAll([{ type: 'superset/save', superset: set.superset }, { type: 'desk/deploy', mode: 'superset', supersetId: set.superset.id }])
    onClose()
  }
  const again = (line: string) => { setText(line); field.current?.focus() }
  // A tap on a button leaves the cursor, and so the keyboard, where it is.
  const stays = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() }

  return (
    <Sheet title="Capture" short className="capture-sheet" onClose={onClose}>
      <textarea
        ref={field}
        className="field capture-field"
        value={text}
        onChange={(e) => {
          read.changed(e.target.value, e.target.selectionStart ?? e.target.value.length)
          setText(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || read.key(e)) return
          if (isEnter(e) && !e.shiftKey) {
            e.preventDefault()
            void (fresh ? addAll() : add(false))
          }
        }}
        placeholder={listening ? 'Listening' : canTalk ? 'Type a task, or tap the microphone and say it' : 'Type a task'}
        aria-label="Task to capture"
        enterKeyHint={several ? 'done' : 'next'}
        rows={2}
        data-pull={pulls ? '' : undefined}
      />
      <div className="capture-actions">
        {canTalk && (
          <motion.button type="button" className={`mic ${listening ? 'on' : ''}`} onClick={() => void toggleMic()} aria-label={listening ? 'Stop listening' : 'Say a task'} aria-pressed={listening} whileTap={{ scale: 0.88 }}>
            {listening && [0, 0.6].map((d) => (
              <motion.i key={d} className="mic-ring" initial={{ scale: 1, opacity: 0.55 }} animate={{ scale: 1.9, opacity: 0 }} transition={{ duration: 1.2, repeat: Infinity, delay: d, ease: 'easeOut' }} />
            ))}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={listening ? 'stop' : 'mic'} style={{ display: 'grid' }} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                {listening ? <Stop size={26} weight="fill" /> : <Microphone size={26} weight="fill" />}
              </motion.span>
            </AnimatePresence>
          </motion.button>
        )}
        {several ? (
          <>
            {fresh > 0 && <motion.button type="button" className="btn white" {...stays} disabled={busy} onClick={() => void addAll()} whileTap={{ scale: 0.94 }}><ListPlus size={18} />{fresh === 1 ? 'Add 1 task' : `Add ${fresh} tasks`}</motion.button>}
            {offer && <motion.button type="button" className={`btn ${fresh ? '' : 'white'}`} {...stays} disabled={busy} onClick={() => void addAll('one')} whileTap={{ scale: 0.94 }}><ListChecks size={18} />One with a checklist</motion.button>}
            <motion.button type="button" className={`btn ${fresh || offer ? '' : 'white'}`} {...stays} disabled={busy} onClick={() => void add(false)} whileTap={{ scale: 0.94 }}>{offer ? 'One as it is' : 'One task'}</motion.button>
          </>
        ) : (
          <>
            <motion.button type="button" className="btn white" {...stays} disabled={!text.trim() || busy || (!!set && !set.ok)} onClick={() => void add(false)} whileTap={{ scale: 0.94 }}>{same ? 'Start it' : way ? (way.way === 'clerk' ? 'Tell the clerk' : 'Do it') : set ? 'Start it' : 'Add'}</motion.button>
            {way && <motion.button type="button" className="btn" {...stays} disabled={busy} onClick={() => void add(false, true)} whileTap={{ scale: 0.94 }}>Add as a task</motion.button>}
            {!same && !way && !set && <motion.button type="button" className="btn" {...stays} disabled={!text.trim() || busy} onClick={() => void add(true)} whileTap={{ scale: 0.94 }}><Play size={16} weight="fill" />Add and start</motion.button>}
          </>
        )}
      </div>
      {set ? <p className={set.ok ? 'help' : 'error'} role="status" style={{ marginTop: 10, marginBottom: 0 }}>{set.ok ? `${slotsSaid(s, set.superset)}. ${setSaid(set.superset)}.` : set.error}</p>
        : way ? <p className="help" role="status" style={{ marginTop: 10, marginBottom: 0 }}>{wayWords(way)}</p>
          : heard && <p className="sr-only" role="status">{heard}</p>}
      <PartChips line={read} size={16} onPress={tap} />
      {!several && !way && !when && isOrderUnread(text) && <p className="help" role="status" style={{ marginTop: 10, marginBottom: 0 }}>{UNREAD}</p>}
      <FilesHeld held={held} />
      <button type="button" className="files-add" onClick={held.add}><Paperclip size={18} aria-hidden /> Add a picture or file</button>
      {several && <p className="help" style={{ marginTop: 10, marginBottom: 0 }}>{listWords(offer?.count ?? lines!.length, fresh, !!offer)}</p>}
      {error && <p className="error">{error}</p>}
      <AnimatePresence initial={false}>
        {ask && <WhenCard key={`${ask.text}|${ask.day}`} ask={ask} />}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {order && <OrderCard key={order.n} order={order} onTask={(line) => { captured(); void file(line) }} onAgain={again} />}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {talk && <TalkCard key={talk.n} talk={talk} onTask={(line) => { captured(); void file(line) }} onAgain={again} />}
      </AnimatePresence>
      {/* A line that is already a task offers that task, so Capture never makes a second copy. */}
      <AnimatePresence initial={false}>
        {shown.length > 0 && !listening && (
          <motion.div key="existing" className="capture-existing" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
            <h3 className="section-title">Already on your list</h3>
            <div className="list">
              {shown.map((f) => {
                const id = f.kind === 'entry' ? f.entry.id : f.item.id
                const title = f.kind === 'entry' ? f.entry.title : f.item.title
                const l = f.kind === 'entry' ? s.ledgers.find((x) => x.id === f.entry.ledgerId) : undefined
                const where = f.kind === 'entry' ? l?.name ?? 'Tray' : 'Couch'
                // Drawn as the picker draws a match: the ledger's icon and dot, the typed words lit.
                const icon = f.kind === 'leisure' ? <CouchArt size={18} /> : l ? <span className="glyph-dot" style={{ color: 'var(--muted)' }}><Glyph name={l.glyph} size={18} /><LedgerDot ledger={l} /></span> : <TrayArt size={18} />
                const desk = leaving ? deskAtLeave.current : onDeskId(s)
                return (
                  <motion.button type="button" key={id} className="row search-row" data-task={id} whileTap={{ scale: 0.98 }} onClick={() => { setLeaving(existing); deskAtLeave.current = onDeskId(s); startExisting(f) }}>
                    <span className="glyph">{icon}</span>
                    <span className="row-main"><span className="row-title">{marked(title, foldSearch(text).split(' ').filter(Boolean))}</span><span className="row-sub">{id === desk ? 'On the desk now' : where}</span></span>
                    {/* What a tap does, said at the row's end. */}
                    {id !== desk && <span className="row-go" aria-label="Start it"><Play size={14} weight="fill" /></span>}
                  </motion.button>
                )
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={notice?.text ?? (way || set || order || talk ? 'none' : 'hint')} className={`help capture-note ${notice ? 'said' : ''} ${added.length ? 'is-short' : ''}`} aria-live="polite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {notice ? notice.text : way || set || order || talk ? '' : reads ? `Read by ${readerWords(reads)}: into a ledger, onto the couch, or on the calendar when it has a time.` : `${!account ? 'It goes to the tray. Once you are signed in, a computer of yours with Claude or ChatGPT files it, for free. ' : ai?.locked ? 'It goes to the tray. A computer of yours that is signed in to Claude or ChatGPT files it, for free, or Mayorly\'s own AI does with Premium. ' : 'It goes to the tray, and a computer of yours that is signed in to Claude or ChatGPT files it while Mayorly is open there. '}Or name the ledger yourself, like legal: call the notary.`}
        </motion.p>
      </AnimatePresence>
      <JustAdded lines={added} />
      {reads && tray > 0 && (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => void sweepTray()}>
          <Broom size={16} />Sort the tray, {tray} waiting
        </button>
      )}
    </Sheet>
  )
}

/** What Capture says of a line that is said to Mayorly. */
const wayWords = (way: OrderWay) => {
  if (way.way !== 'set') return `${way.way === 'clerk' ? 'The clerk' : 'Mayorly'} does it, or asks first.`
  const k = KNOBS[way.path]
  return `${k.title}: ${saidOf(k.is, way.value).toLowerCase()}.`
}

/** What Capture says of several lines: how many, and how many of them would be a second copy. */
const listWords = (lines: number, fresh: number, list: boolean) => {
  const had = lines - fresh
  if (lines === 1) return had ? 'It is on your list already.' : 'The same line, more than once.'
  if (!fresh) return `All ${lines} of them are on your list already.`
  return `${lines} ${list ? 'things: a task each, or one task with them on its checklist' : 'lines, each a task of its own'}.${had ? ` ${had} of them ${had === 1 ? 'is' : 'are'} on your list already.` : ''}`
}

/** How long an event runs, as the length picker says it: 45 min, 1 h, 1 h 30 min. */
const lengthLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`)

/** A line the clerk read as something for the calendar, on a day, with no time said: the time, then on it goes. */
function WhenCard({ ask }: { ask: TimeAsk }) {
  const s = useMayorly()
  const tz = s.settings.calendar.tz
  const [title, setTitle] = useState(ask.title)
  const [day, setDay] = useState(ask.day)
  const [time, setTime] = useState('')
  const [minutes, setMinutes] = useState(ask.minutes)
  const start = fromFields(day, time, tz)
  const lengths = [...new Set([15, 30, 45, 60, 90, 120, 180, ask.minutes])].sort((a, b) => a - b)
  return (
    <motion.div className="capture-when" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <h3 className="section-title">On the calendar</h3>
      <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Event name" maxLength={160} />
      <div className="cal-when-fields" style={{ marginTop: 8 }}>
        <input className="field num" type="date" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value)} />
        <input className="field num" type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <select className="field" style={{ marginTop: 8 }} aria-label="How long" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
        {lengths.map((m) => <option key={m} value={m}>{lengthLabel(m)}</option>)}
      </select>
      <div className="capture-actions">
        <motion.button type="button" className="btn white" disabled={start === null || !title.trim()} whileTap={{ scale: 0.94 }} onClick={() => { if (start === null) return; captured(); placeAsk(title, start, start + minutes * 60_000) }}>
          <CalendarPlus size={18} />{time ? 'Add to the calendar' : 'Pick a time'}
        </motion.button>
        <motion.button type="button" className="btn" whileTap={{ scale: 0.94 }} onClick={() => { tap(); keepAsTask() }}>Keep as a task</motion.button>
      </div>
    </motion.div>
  )
}
