import { readerWords } from '../../shared/ask'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDraft } from '../../renderer/src/lib/useDraft'
import { AnimatePresence, motion } from 'motion/react'
import { announce, captured, refuse, tap } from '../feel'
import { Broom, CalendarPlus, ListPlus, Microphone, Paperclip, Play, Stop } from '@phosphor-icons/react'
import { captureLine, captureShown, clearNotice, keepAsTask, placeAsk, sweepLater, sweepTray, useClerk } from '../ai'
import type { TimeAsk } from '../../shared/capture'
import { isEnter } from '../../shared/ime'
import { isList } from '../../shared/chores'
import { stripInstruction } from '../../shared/instruct'
import { fromFields } from '../calendar'
import { dictationAvailable, listen } from '../dictation'
import { closeOrder, giveOrder, isOrder, isOrderUnread, supersetIn, UNREAD, useOrder } from '../orders'
import { act, actAll, useMayorly } from '../store'
import { addList, LIST_UNDO_MS } from '../taskacts'
import { listLines, newLines } from '../tasks'
import { setSaid, slotsSaid } from '../supersets'
import { keepTyped } from '../typed'
import { findTasks, foldSearch, onDeskId, prefixClerk, readLine, whenSaid, type FileRef } from '@core/index'
import { OrderCard } from './Order'
import { CouchArt, LedgerDot, Sheet, TrayArt } from './parts'
import { marked } from './Picker'
import { FilesHeld } from '../../renderer/src/lib/Files'
import { useHeldFiles } from '../../renderer/src/lib/addFiles'
import { JustAdded, type Added } from './Recent'
import { Glyph } from '../../renderer/src/lib/glyphs'

// The inbox, one tap from anywhere, with the keyboard up as it comes: type a line or say it, and the clerk
// files it into a ledger (or onto the couch, or the calendar). Return adds it and the box is ready for the
// next, however long the clerk takes: each line is on the list below, where it went as soon as that is known.
// A pull leaves, also from the box itself. Add and start puts it on the desk at once and the clerk moves it afterwards. With no AI key, the line is filed
// by its first word when that names a ledger, else it waits in the tray. Something for the calendar
// with a time goes straight on as an event; with only a day, the sheet asks for the time, and a
// sheet closed before it was given keeps the line as a task. Several lines, pasted from another app,
// are offered as so many tasks, with one Undo for all of them; the clerk reads them in one go after.
// A line that says how Mayorly is to work goes to the clerk as an instruction (orders.ts), and `/ss study 25, home 10 x3`
// starts a superset, both as on a computer.

export function Capture({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const { ai, notice, ask } = useClerk()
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
  // Several lines: each a task of its own, but those that are on the list already.
  const lines = isList(text) ? listLines(text) : null
  const fresh = lines ? newLines(s, text).length : 0
  // When, as the words say it: "due Fri 5 PM", "rings tomorrow 9 AM".
  const tz = s.settings.calendar.tz
  const read = text.trim() ? whenSaid(readLine(text, s.ledgers, Date.now(), tz, s.settings.reminders.morningMin), Date.now(), tz).replace(/^, (.)/, (_, c: string) => c.toUpperCase()) : ''
  // Said to the clerk, not to be done by hand; and a superset in a line, which starts as it is added.
  const order = useOrder()
  const told = !lines && isOrder(text)
  const set = lines ? null : supersetIn(text, s, () => crypto.randomUUID())
  const existing = !lines && !told && !set && text.trim().length >= 3 ? findTasks(s, text, 3) : []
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
    onClose()
  }

  useEffect(() => {
    clearNotice()
    closeOrder()
    captureShown(true)
    // The keyboard is up from the tap that opened this (App's stand-in took it), and the microphone stands over it.
    field.current?.focus({ preventScroll: true })
    return () => {
      void stopRef.current?.()
      captureShown(false)
      closeOrder()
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
  const addAll = async () => {
    if (!fresh || busy || acting.current) return
    acting.current = true
    if (listening) await stopRef.current?.()
    captured()
    if (addList(text)) sweepLater(LIST_UNDO_MS + 1000)
    setText('')
    onClose()
  }

  const add = async (start: boolean, asTask = false) => {
    // Lines kept together are one line: a title has no line breaks in it.
    const typed = text.trim().replace(/\s*\n\s*/g, ' ')
    const line = asTask ? stripInstruction(typed) : typed
    // One press is one line: nothing is added twice while the microphone is on its way down.
    if (!line || busy || acting.current || held.coming) return
    const { files } = held
    if (same && !files.length) { setLeaving(existing); deskAtLeave.current = onDeskId(s); return startExisting(same) }
    if (set && !asTask && !files.length) return startSet()
    // What the clerk answered to the line before this one has been read; one it still asks about stays.
    closeOrder()
    acting.current = true
    if (listening) await stopRef.current?.()
    setText('')
    held.clear()
    captured()
    // With a picture or a file it is something to do, never an instruction.
    if (told && !asTask && !files.length) {
      acting.current = false
      // One that turns out to be something to do is filed like any other.
      if (!(await giveOrder(line))) await file(stripInstruction(line))
      return
    }
    if (start) {
      setBusy(true)
      await captureLine(line, true, files).finally(() => setBusy(false))
      return onClose()
    }
    // The next line may be written while the clerk reads this one, and the one before it.
    acting.current = false
    await file(line, files)
  }
  const file = async (line: string, files: FileRef[] = []) => {
    const n = ++count.current
    setAdded((all) => [{ n, text: line, ids: null }, ...all])
    const ids = await captureLine(line, false, files).catch(() => [])
    setAdded((all) => all.flatMap((x) => (x.n !== n ? [x] : ids.length ? [{ ...x, ids }] : [])))
  }
  const startSet = () => {
    if (!set?.ok) return refuse()
    acting.current = true
    setText('')
    actAll([{ type: 'superset/save', superset: set.superset }, { type: 'desk/deploy', mode: 'superset', supersetId: set.superset.id }])
    onClose()
  }
  // A tap on a button leaves the cursor, and so the keyboard, where it is.
  const stays = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() }

  return (
    <Sheet title="Capture" short className="capture-sheet" onClose={onClose}>
      <textarea
        ref={field}
        className="field capture-field"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (isEnter(e) && !e.shiftKey) {
            e.preventDefault()
            void (fresh ? addAll() : add(false))
          }
        }}
        placeholder={listening ? 'Listening' : canTalk ? 'Type a task, or tap the microphone and say it' : 'Type a task'}
        aria-label="Task to capture"
        enterKeyHint={lines ? 'done' : 'next'}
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
        {lines ? (
          <>
            {fresh > 0 && <motion.button type="button" className="btn white" {...stays} disabled={busy} onClick={() => void addAll()} whileTap={{ scale: 0.94 }}><ListPlus size={18} />{fresh === 1 ? 'Add 1 task' : `Add ${fresh} tasks`}</motion.button>}
            <motion.button type="button" className={`btn ${fresh ? '' : 'white'}`} {...stays} disabled={busy} onClick={() => void add(false)} whileTap={{ scale: 0.94 }}>One task</motion.button>
          </>
        ) : (
          <>
            <motion.button type="button" className="btn white" {...stays} disabled={!text.trim() || busy || (!!set && !set.ok)} onClick={() => void add(false)} whileTap={{ scale: 0.94 }}>{same ? 'Start it' : told ? 'Tell the clerk' : set ? 'Start it' : 'Add'}</motion.button>
            {told && <motion.button type="button" className="btn" {...stays} disabled={busy} onClick={() => void add(false, true)} whileTap={{ scale: 0.94 }}>Add as a task</motion.button>}
            {!same && !told && !set && <motion.button type="button" className="btn" {...stays} disabled={!text.trim() || busy} onClick={() => void add(true)} whileTap={{ scale: 0.94 }}><Play size={16} weight="fill" />Add and start</motion.button>}
          </>
        )}
      </div>
      {set ? <p className={set.ok ? 'help' : 'error'} role="status" style={{ marginTop: 10, marginBottom: 0 }}>{set.ok ? `${slotsSaid(s, set.superset)}. ${setSaid(set.superset)}.` : set.error}</p>
        : told ? <p className="help" role="status" style={{ marginTop: 10, marginBottom: 0 }}>The clerk does it, or asks first.</p>
          : !lines && read && <p className="help" role="status" style={{ marginTop: 10, marginBottom: 0 }}>{read}</p>}
      {!lines && !read && isOrderUnread(text) && <p className="help" role="status" style={{ marginTop: 10, marginBottom: 0 }}>{UNREAD}</p>}
      <FilesHeld held={held} />
      <button type="button" className="files-add" onClick={held.add}><Paperclip size={18} aria-hidden /> Add a picture or file</button>
      {lines && <p className="help" style={{ marginTop: 10, marginBottom: 0 }}>{listWords(lines.length, fresh)}</p>}
      {error && <p className="error">{error}</p>}
      <AnimatePresence initial={false}>
        {ask && <WhenCard key={`${ask.text}|${ask.day}`} ask={ask} />}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {order && <OrderCard key={order.n} order={order} onTask={(line) => { captured(); void file(line) }} onAgain={(line) => { setText(line); field.current?.focus() }} />}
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
                  <motion.button type="button" key={id} className="row search-row" whileTap={{ scale: 0.98 }} onClick={() => { setLeaving(existing); deskAtLeave.current = onDeskId(s); startExisting(f) }}>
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
        <motion.p key={notice?.text ?? (told || set || order ? 'none' : 'hint')} className={`help capture-note ${notice ? 'said' : ''} ${added.length ? 'is-short' : ''}`} aria-live="polite" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {notice ? notice.text : told || set || order ? '' : reads ? `Read by ${readerWords(reads)}: into a ledger, onto the couch, or on the calendar when it has a time.` : 'It goes to the tray, and a computer of yours with an AI plan files it while Mayorly is open there. Or name the ledger yourself, like legal: call the notary.'}
        </motion.p>
      </AnimatePresence>
      <JustAdded lines={added} />
      {reads && reads.kind !== 'free' && tray > 0 && (
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => void sweepTray()}>
          <Broom size={16} />Sort the tray, {tray} waiting
        </button>
      )}
    </Sheet>
  )
}

/** What Capture says of several lines: how many, and how many of them would be a second copy. */
const listWords = (lines: number, fresh: number) => {
  const had = lines - fresh
  if (lines === 1) return had ? 'It is on your list already.' : 'The same line, more than once.'
  if (!fresh) return `All ${lines} lines are on your list already.`
  return `${lines} lines, each a task of its own.${had ? ` ${had} of them ${had === 1 ? 'is' : 'are'} on your list already.` : ''}`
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
