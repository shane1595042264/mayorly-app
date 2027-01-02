import { useEffect, useMemo, useRef, useState } from 'react'
import { grabbedNotes, keepDraft, useDraft } from '../lib/useDraft'
import { CaretRight, Note, Paperclip, X } from '@phosphor-icons/react'
import { choreLine, choreToday, levelSaid, matchLedger, parseSuperset, readLine, whenSaid, type Action, type FileRef, type MayorlyState } from '@core/index'
import { oftenText } from '../../../shared/chores'
import { pasted, takenBack, type Pasted, type PlanAction } from '../../../shared/import'
import { isList } from '../../../shared/lines'
import { KNOBS, saidOf } from '../../../shared/commands'
import { orderWay, permit, resolveInstruction, stripInstruction, type OrderWay } from '../../../shared/instruct'
import { bridge } from '../bridge'
import { FilesHeld } from '../lib/Files'
import { useHeldFiles } from '../lib/filesDesk'
import { askCalendar } from '../lib/calendarAsk'
import { HERE } from '../lib/keyCapture'
import { actionFor, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { useLineRead } from '../lib/lineRead'
import { PartChips } from '../lib/PartChips'
import { ArtIcon } from '../lib/Pixel'
import { readerWords } from '../../../shared/ask'
import { aiOn, current, dispatch, useAi } from '../store'
import { EXAMPLES } from '../../../shared/words'
import { Box } from './Box'
import { ORDER_LINGER_MS, OrderCard, useCard, type Order } from './OrderCard'
import { slashEnter, slashList, slashTo, type Slash } from './slash'
import { SlashList, slashRow } from './SlashList'
import '../styles/capture.css'

// The command line. Plain text is an entry for the clerk to file. A leading slash
// is an order:  /ss legal 25, dance 20 x3   /pomo dance   /flow   /hold   /stand
// and lists them all as it is typed (slash.ts). A line that is said to Mayorly, and is nothing to do, is done here too:
// a setting by its name at once, what the clerk knows by the clerk, all else as Do anything does it (OrderCard.tsx).
// What was read out of a line stands under it, a chip for each (lib/lineRead.ts).
// The prompt is the founder's letter (icon.letter, an unfiled entry) and the clerk's answer carries
// the clerk's face (icon.clerk), each at 1x; until they are drawn, the caret and the sparkle.

interface Plan {
  tone: 'file' | 'tray' | 'order' | 'error' | 'idle'
  text: string
  /** The same without what the chips under the box say. */
  bare?: string
  run?: () => void
  /** File the line and put it on the desk now, the clock where it is. */
  start?: () => void
  /** The line is said to Mayorly: which way it goes. The box stays open for what comes of it. */
  way?: OrderWay
}

/**
 * `tasks`: the line is a task whatever it looks like (Find, which starts or adds, never instructs). `notes`: it was selected in
 * another app, and this is where it came from; a slash in front of it is then only a slash. `asIs`: words of it that are meant
 * as they are written.
 */
export function plan(raw: string, s: MayorlyState, opts?: { tasks?: boolean; notes?: string | null; files?: FileRef[]; asIs?: string[] }): Plan {
  const text = raw.trim()
  if (!text) return { tone: 'idle', text: `Begin with a ledger like ${EXAMPLES.prefix}, or couch: for the couch list. ~30 is an estimate, and / gives orders.` }

  const from = { ...(opts?.notes ? { notes: opts.notes } : {}), ...(opts?.files?.length ? { files: opts.files } : {}), ...(opts?.asIs?.length ? { asIs: opts.asIs } : {}) }

  if (text.startsWith('/') && typeof opts?.notes !== 'string') {
    const [cmd, ...rest] = text.slice(1).split(/\s+/)
    const arg = rest.join(' ')
    const go = (a: Action) => () => dispatch(a)
    switch (cmd.toLowerCase()) {
      case 'ss':
      case 'superset': {
        const r = parseSuperset(arg, s.ledgers, () => crypto.randomUUID())
        if (!r.ok) return { tone: 'error', text: r.error }
        const ss = r.superset
        const total = ss.slots.reduce((n, sl) => n + sl.minutes, 0)
        return {
          tone: 'order',
          text: `Start superset ${ss.name}: ${ss.slots.length} slots, ${total}m a round, ${ss.rounds ? `${ss.rounds} rounds` : 'loops until you stand down'}`,
          run: () => {
            dispatch({ type: 'superset/save', superset: ss })
            dispatch({ type: 'desk/deploy', mode: 'superset', supersetId: ss.id })
          },
        }
      }
      case 'pomo':
      case 'pomodoro': {
        const ledger = arg ? matchLedger(arg, s.ledgers) : null
        if (arg && !ledger) return { tone: 'error', text: `No ledger called "${arg}"` }
        return {
          tone: 'order',
          text: `Start the timer${ledger ? ` on ${ledger.name}` : ''}, ${s.settings.focusMin}m focus`,
          run: go({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: ledger?.id ?? null }),
        }
      }
      case 'flow':
      case 'blitz':
        return { tone: 'order', text: `Start the flow from the top, ${s.settings.focusMin}m focus`, run: go({ type: 'desk/deploy', mode: 'blitz' }) }
      case 'hold':
        return { tone: 'order', text: 'Hold the desk', run: go({ type: 'desk/pause' }) }
      case 'go':
      case 'resume':
        return { tone: 'order', text: 'Resume the desk', run: go({ type: 'desk/resume' }) }
      case 'skip':
        return { tone: 'order', text: 'Skip to the next block', run: go({ type: 'desk/skip' }) }
      case 'stand':
        return { tone: 'order', text: 'Stand down and end the sitting', run: go({ type: 'desk/standDown' }) }
      case 'cal':
      case 'calendar':
        if (!arg) return { tone: 'error', text: `Ask the clerk about the calendar: /cal ${EXAMPLES.calendar}` }
        return { tone: 'order', text: `Ask the clerk: ${arg}`, run: () => askCalendar(arg) }
      default:
        return { tone: 'error', text: 'Orders: /ss  /pomo  /flow  /hold  /go  /skip  /stand  /cal' }
    }
  }

  // Said to Mayorly, about how it works or about what is in it: it is done, or asked about first.
  const way = opts?.tasks ? null : orderWay(text, s, HERE, aiOn())
  if (way) {
    const knob = way.way === 'set' ? KNOBS[way.path] : null
    return { tone: 'order', text: knob && way.way === 'set' ? `Set ${knob.title}: ${saidOf(knob.is, way.value).toLowerCase()}` : `${way.way === 'clerk' ? 'Clerk' : 'Mayorly'}: ${stripInstruction(text)}`, way }
  }

  const f = readLine(text, s.ledgers, Date.now(), s.settings.calendar.tz, s.settings.reminders.morningMin, opts?.asIs)
  if (f.leisure) {
    return {
      tone: 'file',
      text: `Couch   ${f.title}`,
      run: () => dispatch({ type: 'entry/capture', text, ...from }),
      start: () => dispatch({ type: 'entry/capture', text, start: true, ...from }),
    }
  }
  if (f.chore) {
    const line = choreLine(f.title, choreToday(s, Date.now()))
    const run = () => dispatch({ type: 'entry/capture', text, ...from })
    return { tone: 'file', text: `Chore   ${line.title}${line.when?.repeat ? `, ${oftenText({ repeat: line.when.repeat })}` : ''}`, bare: `Chore   ${line.title}`, run, start: run }
  }
  const ledger = s.ledgers.find((l) => l.id === f.ledgerId)
  const section = ledger?.sections?.find((x) => x.id === f.sectionId)
  const est = `${f.level ? `   ${levelSaid(f.level)}` : ''}${f.estimateMin ? `   est ${f.estimateMin}m` : ''}${whenSaid(f, Date.now(), s.settings.calendar.tz).replace(/^, /, '   ')}`
  // With a plan or a key, the clerk reads the line itself; the prefix is the floor, not the answer.
  const clerk = aiOn() && !ledger
  const bare = `${ledger ? `${ledger.code}  ${ledger.name}${section ? `, ${section.name}` : ''}` : clerk ? 'Clerk files' : 'Tray'}   ${f.title}`
  return {
    tone: ledger ? 'file' : clerk ? 'file' : 'tray',
    text: `${bare}${est}`,
    bare,
    run: () => dispatch({ type: 'entry/capture', text, ...from }),
    start: () => dispatch({ type: 'entry/capture', text, start: true, ...from }),
  }
}

export function Capture({ s, close }: { s: MayorlyState; close: () => void }) {
  // Something selected in another app has the box until it is used, with where it came from; a line of one's own begun before waits.
  const [notes, setNotes] = useState(grabbedNotes)
  const [text, setText] = useDraft(notes === null ? 'capture' : 'grab', 'capture-input')
  // Pictures and files pasted, dropped or chosen here go onto the task the line becomes.
  const held = useHeldFiles()
  // An order's list, while its name is typed; something selected in another app has a slash that is only one.
  const slashes = notes === null ? slashList(text) : []
  const line = useLineRead(s, text, notes === null ? 'capture' : 'grab', slashes.length === 0 && !text.trim().startsWith('/'))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const p = useMemo(() => plan(text, s, { tasks: notes !== null || held.files.length > 0, notes: notes ?? undefined, files: held.files, asIs: line.asIs }), [text, s, notes, held.files, line.kept])
  const [picked, setPicked] = useState(0)
  const at = Math.min(picked, Math.max(0, slashes.length - 1))
  const [flash, setFlash] = useState(0)
  const ai = useAi()
  const { reads } = ai
  const [order, setOrder] = useState<Order | null>(null)
  const [list, setList] = useState<Pasted | null>(null)

  const instruct = async (said: string, way: OrderWay, startNow: boolean) => {
    if (way.way === 'tell') return setOrder({ line: said, plan: null, rest: stripInstruction(said) })
    if (way.way === 'set') {
      // Named so plainly that nobody has to read it, and done as far as the clerk may change settings.
      const set = permit(resolveInstruction({ kind: 'ops', ops: [{ op: 'set', path: way.path, value: way.value }] }, s, Date.now(), () => crypto.randomUUID(), HERE), s.settings.clerk.allow)
      for (const x of set.steps) if (x.status === 'done') for (const a of x.actions) void dispatch(a)
      return setOrder({ line: said, plan: set, rest: null })
    }
    setOrder({ line: said, plan: null, rest: null })
    const r = await bridge.ai.instruct(said)
    // Read as a task after all: filed as one, as the line would have been.
    if (r.kind === 'task') {
      void dispatch({ type: 'entry/capture', text: stripInstruction(said), start: startNow })
      close()
      return
    }
    if (r.calendarAsk) askCalendar(r.calendarAsk)
    // What the clerk has no way to do is said the other way: all of it, or the part that is left.
    setOrder(r.kind === 'none' ? { line: said, plan: null, rest: stripInstruction(said) } : { line: said, plan: r, rest: r.rest ?? null })
  }

  const write = (t: string) => {
    setText(t)
    line.changed(t, t.length)
    setPicked(0)
    document.getElementById('capture-input')?.focus()
  }
  /** The order the keys are on: run, or into the box where it needs more. */
  const give = (o: Slash, keepOpen = false) => {
    const does = slashEnter(o, text)
    if ('type' in does) return write(does.type)
    const { run } = plan(does.run, s)
    // It says itself what is wrong with it.
    if (!run) return write(does.run)
    run()
    setText('')
    setPicked(0)
    if (!keepOpen) close()
  }

  const submit = (keepOpen: boolean, startNow = false) => {
    if (slashes[at]) return give(slashes[at], keepOpen)
    if (p.way) {
      void instruct(text.trim(), p.way, startNow)
      setText('')
      line.clear()
      return
    }
    const go = startNow && p.start ? p.start : p.run
    // A picture that is still being made smaller comes along: a moment, and Enter again.
    if (!go || held.coming) return
    go()
    if (p.tone !== 'order') held.clear()
    setText('')
    line.clear()
    setNotes(null)
    setFlash((n) => n + 1)
    if (!keepOpen) close()
  }

  const label = (id: string) => keysFor(id, s.settings).map(keyLabel).join(' / ')

  if (list) return <ListCard list={list} close={close} />
  if (order) return <OrderCard order={order} close={close} again={() => { setText(order.line); setOrder(null) }} />

  return (
    <Box
      label="Capture"
      close={close}
      className="capture"
      data-files-held
      initial={{ opacity: 0, y: 24, scale: 0.86, rotate: -2 }}
      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
      exit={{ opacity: 0, y: 16, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 520, damping: 18 }}
    >
      <div className="capture-head">
        <label className="capture-label caps" htmlFor="capture-input">Capture</label>
        {/* Which AI reads the line, or that none does. */}
        <span className="capture-reader">{reads ? `Read by ${readerWords(reads)}` : ai.locked ? 'Filed by its prefix. Your own AI reads it for free, or Premium does' : 'No AI here yet: filed by its prefix'}</span>
      </div>
      <div className="capture-line" key={flash}>
        <ArtIcon id="icon.letter" size={18} className="capture-caret" fallback={<CaretRight size={18} weight="bold" className="capture-caret" aria-hidden />} />
        <input
          id="capture-input"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          role={slashes.length ? 'combobox' : undefined}
          aria-expanded={slashes.length ? true : undefined}
          aria-controls={slashes.length ? 'slash-list' : undefined}
          aria-activedescendant={slashes.length ? slashRow(at) : undefined}
          value={text}
          onChange={(e) => {
            line.changed(e.target.value, e.target.selectionStart ?? e.target.value.length)
            setText(e.target.value)
            setPicked(0)
          }}
          onPaste={(e) => {
            // One line of text has no line breaks to keep: a list in it became one long title.
            const words = e.clipboardData.getData('text')
            const found = isList(words) ? pasted(s, words, text, Date.now(), () => crypto.randomUUID()) : null
            if (!found) return
            e.preventDefault()
            setText('')
            setList(found)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            // The keys Find goes through its list with.
            const step = slashes.length ? actionFor(e.nativeEvent, 'find', s.settings) : null
            if (step === 'find.down' || step === 'find.up') {
              e.preventDefault()
              return setPicked((at + (step === 'find.down' ? 1 : slashes.length - 1)) % slashes.length)
            }
            if (e.repeat) return
            if (e.key === 'Tab' && !e.shiftKey && slashes[at] && slashTo(slashes[at], text) !== text) {
              e.preventDefault()
              return write(slashTo(slashes[at], text))
            }
            if (line.key(e)) return
            if (e.key === 'Escape') close()
            else {
              const action = actionFor(e.nativeEvent, 'capture', s.settings)
              if (!action) return
              e.preventDefault()
              recordUse(action)
              submit(action === 'capture.keep', action === 'capture.start')
            }
          }}
          placeholder={EXAMPLES.capture}
        />
      </div>
      {notes && (
        <p className="capture-from">
          <Note size={14} aria-hidden />
          <span title={notes}>{notes.split('\n').filter(Boolean).join('  ')}</span>
          <button type="button" className="icon-btn" aria-label="Leave out where it came from" title="Leave it out" onClick={() => { keepDraft('grab-notes', ''); setNotes(''); document.getElementById('capture-input')?.focus() }}><X size={13} /></button>
        </p>
      )}
      <FilesHeld held={held} />
      <div className="capture-under">
        {slashes.length > 0 && <SlashList list={slashes} at={at} s={s} point={setPicked} act={(o) => give(o)} />}
        {/* What it says of the order, once something stands behind its name. */}
        {(!slashes.length || /\S\s+\S/.test(text)) && (
          <p className={`capture-preview tone-${p.tone}`} aria-live="polite">
            {p.bare && line.parts.length ? <><span aria-hidden>{p.bare}</span><span className="sr-only">{p.text}</span></> : p.text}
          </p>
        )}
        {!p.way && <PartChips line={line} />}
        <footer className="hint-row">
          {slashes.length > 0 ? (
            <>
              <span><i className="key">{label('capture.start')}</i> {'type' in slashEnter(slashes[at], text) ? 'Write it' : 'Run'}</span>
              <span><i className="key">{label('find.up')}</i> <i className="key">{label('find.down')}</i> Choose</span>
              <span><i className="key">Tab</i> Complete</span>
              <span><i className="key">Esc</i> Close</span>
            </>
          ) : (
            <>
              {p.way ? <span><i className="key">{label('capture.start')}</i> Do it</span> : (
                <>
                  <span><i className="key">{label('capture.start')}</i> File and start</span>
                  <span><i className="key">{label('capture.file')}</i> File only</span>
                  <span><i className="key">{label('capture.keep')}</i> Keep open</span>
                </>
              )}
              <span><i className="key">Esc</i> Close</span>
              <button type="button" className="files-add" title="Or paste a picture, or drop a file here" onClick={held.add}><Paperclip size={15} aria-hidden /> Add a picture or file</button>
            </>
          )}
        </footer>
      </div>
    </Box>
  )
}

/** A pasted list: each line a task, or one task with the lines under it. What was done can be undone while the card is up. */
export function ListCard({ list, close }: { list: Pasted; close: () => void }) {
  const [did, setDid] = useState<PlanAction[] | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const card = useCard(did)
  const add = (actions: PlanAction[]) => {
    for (const a of actions) void dispatch(a as Action)
    setDid(actions)
    timer.current = setTimeout(close, ORDER_LINGER_MS)
  }
  const undo = () => {
    const s = current()
    if (did && s) for (const a of takenBack({ actions: did }, s)) void dispatch(a)
    close()
  }
  return (
    <Box label="A pasted list" className="capture" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16, transition: { duration: 0.15 } }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}>
      <span className="capture-label caps">Capture</span>
      <div
        className="order-card" role="group" tabIndex={-1} ref={card}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
          else if (e.key === 'Enter' && e.target === e.currentTarget && !e.repeat) {
            e.preventDefault()
            if (did) close()
            else add(e.shiftKey ? list.one : list.many)
          } else if (e.key === 'u' && did) undo()
        }}
      >
        <p className="order-line">{did ? (did === list.one ? `Added ${list.title}, with ${list.count} on its checklist` : `Added ${list.count} tasks`) : `A list with ${list.count} things on it`}</p>
        <div className="form-actions">
          {did ? <button type="button" className="btn ghost" onClick={undo}>Undo</button> : (
            <>
              <button type="button" className="btn primary" onClick={() => add(list.many)}>Add {list.count} tasks</button>
              <button type="button" className="btn" onClick={() => add(list.one)}>One task with a checklist</button>
            </>
          )}
          <button type="button" className="btn ghost" onClick={close}>{did ? 'Close' : 'Cancel'}</button>
        </div>
      </div>
      <footer className="hint-row">
        {did ? <span><i className="key">U</i> Undo</span> : <><span><i className="key">Enter</i> {list.count} tasks</span><span><i className="key">Shift+Enter</i> One task</span></>}
        <span><i className="key">Esc</i> Close</span>
      </footer>
    </Box>
  )
}
