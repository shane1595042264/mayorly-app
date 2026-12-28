import { useEffect, useMemo, useRef, useState } from 'react'
import { grabbedNotes, keepDraft, useDraft } from '../lib/useDraft'
import { CaretRight, Check, Note, Paperclip, Prohibit, Question, Sparkle, X } from '@phosphor-icons/react'
import { choreLine, choreToday, matchLedger, parseSuperset, readLine, whenSaid, type Action, type FileRef, type MayorlyState } from '@core/index'
import { oftenText } from '../../../shared/chores'
import { pasted, takenBack, type Pasted, type PlanAction } from '../../../shared/import'
import { isList } from '../../../shared/lines'
import { looksLikeInstruction, stripInstruction, type InstructionPlan } from '../../../shared/instruct'
import { bridge } from '../bridge'
import { FilesHeld } from '../lib/Files'
import { useHeldFiles } from '../lib/filesDesk'
import { askCalendar } from '../lib/calendarAsk'
import { actionFor, keyLabel, keysFor, recordUse } from '../lib/keymap'
import { ArtIcon } from '../lib/Pixel'
import { readerWords } from '../../../shared/ask'
import { aiOn, current, dispatch, useAi } from '../store'
import { EXAMPLES } from '../../../shared/words'
import { Box } from './Box'

// The command line. Plain text is an entry for the clerk to file. A leading slash
// is an order:  /ss legal 25, dance 20 x3   /pomo dance   /flow   /hold   /stand
// The prompt is the founder's letter (icon.letter, an unfiled entry) and the clerk's answer carries
// the clerk's face (icon.clerk), each at 1x; until they are drawn, the caret and the sparkle.

interface Plan {
  tone: 'file' | 'tray' | 'order' | 'error' | 'idle'
  text: string
  run?: () => void
  /** File the line and put it on the desk now, the clock where it is. */
  start?: () => void
  /** The line is an instruction for the clerk: the box stays open for its answer. */
  instruct?: string
}

/**
 * `tasks`: the line is a task whatever it looks like (Find, which starts or adds, never instructs). `notes`: it was selected in
 * another app, and this is where it came from; a slash in front of it is then only a slash.
 */
export function plan(raw: string, s: MayorlyState, opts?: { tasks?: boolean; notes?: string | null; files?: FileRef[] }): Plan {
  const text = raw.trim()
  if (!text) return { tone: 'idle', text: `Type an entry. Begin with a ledger like ${EXAMPLES.prefix}, or couch: for the couch list, and add ~30 for an estimate.` }

  const from = { ...(opts?.notes ? { notes: opts.notes } : {}), ...(opts?.files?.length ? { files: opts.files } : {}) }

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

  // An instruction about how Mayorly works: the clerk reads it and does it, or asks first.
  if (!opts?.tasks && aiOn() && looksLikeInstruction(text)) {
    return { tone: 'order', text: `Clerk: ${stripInstruction(text)}`, instruct: text }
  }

  const f = readLine(text, s.ledgers, Date.now(), s.settings.calendar.tz, s.settings.reminders.morningMin)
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
    return { tone: 'file', text: `Chore   ${line.title}${line.when?.repeat ? `, ${oftenText({ repeat: line.when.repeat })}` : ''}`, run, start: run }
  }
  const ledger = s.ledgers.find((l) => l.id === f.ledgerId)
  const est = `${f.estimateMin ? `   est ${f.estimateMin}m` : ''}${whenSaid(f, Date.now(), s.settings.calendar.tz).replace(/^, /, '   ')}`
  // With a plan or a key, the clerk reads the line itself; the prefix is the floor, not the answer.
  const clerk = aiOn() && !ledger
  return {
    tone: ledger ? 'file' : clerk ? 'file' : 'tray',
    text: ledger ? `${ledger.code}  ${ledger.name}   ${f.title}${est}` : clerk ? `Clerk files   ${f.title}${est}` : `Tray   ${f.title}${est}`,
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
  const p = useMemo(() => plan(text, s, { tasks: notes !== null || held.files.length > 0, notes: notes ?? undefined, files: held.files }), [text, s, notes, held.files])
  const [flash, setFlash] = useState(0)
  const { reads } = useAi()
  const [order, setOrder] = useState<{ line: string; plan: InstructionPlan | null } | null>(null)
  const [list, setList] = useState<Pasted | null>(null)

  const instruct = async (line: string, startNow: boolean) => {
    setOrder({ line, plan: null })
    const r = await bridge.ai.instruct(line)
    // Read as a task after all: filed as one, as the line would have been.
    if (r.kind === 'task') {
      void dispatch({ type: 'entry/capture', text: stripInstruction(line), start: startNow })
      close()
      return
    }
    if (r.calendarAsk) askCalendar(r.calendarAsk)
    setOrder({ line, plan: r })
  }

  const submit = (keepOpen: boolean, startNow = false) => {
    if (p.instruct) {
      void instruct(p.instruct, startNow)
      setText('')
      return
    }
    const go = startNow && p.start ? p.start : p.run
    // A picture that is still being made smaller comes along: a moment, and Enter again.
    if (!go || held.coming) return
    go()
    if (p.tone !== 'order') held.clear()
    setText('')
    setNotes(null)
    setFlash((n) => n + 1)
    if (!keepOpen) close()
  }

  if (list) return <ListCard list={list} close={close} />
  if (order) return <OrderCard order={order} close={close} again={() => setOrder(null)} />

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
        <span className="capture-reader">{reads ? `Read by ${readerWords(reads)}` : 'No AI here yet: filed by its prefix'}</span>
      </div>
      <div className="capture-line" key={flash}>
        <ArtIcon id="icon.letter" size={18} className="capture-caret" fallback={<CaretRight size={18} weight="bold" className="capture-caret" aria-hidden />} />
        <input
          id="capture-input"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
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
            if (e.nativeEvent.isComposing || e.repeat) return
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
        <p className={`capture-preview tone-${p.tone}`} aria-live="polite">{p.text}</p>
        <footer className="hint-row">
          <span><i className="key">{keysFor('capture.start', s.settings).map(keyLabel).join(' / ')}</i> File and start</span>
          <span><i className="key">{keysFor('capture.file', s.settings).map(keyLabel).join(' / ')}</i> File only</span>
          <span><i className="key">{keysFor('capture.keep', s.settings).map(keyLabel).join(' / ')}</i> Keep open</span>
          <span><i className="key">Esc</i> Close</span>
          <button type="button" className="files-add" title="Or paste a picture, or drop a file here" onClick={held.add}><Paperclip size={15} aria-hidden /> Add a picture or file</button>
        </footer>
      </div>
    </Box>
  )
}

/** The card in the box has the keys as it comes, and again when what is on it changes: the button that did that is gone with it. */
function useCard(changes: unknown) {
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => card.current?.focus({ preventScroll: true }), [changes])
  return card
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

/** How long a card with nothing left to ask stays before it closes on its own; Undo works until then. */
const ORDER_LINGER_MS = 8000

/**
 * The clerk's answer to an instruction, in the capture box: each step done (with Undo), waiting
 * for Apply, or not allowed. Enter applies what waits, or closes; Esc closes.
 */
function OrderCard({ order, close, again }: { order: { line: string; plan: InstructionPlan | null }; close: () => void; again: () => void }) {
  const [steps, setSteps] = useState(order.plan?.steps ?? [])
  const [undone, setUndone] = useState(false)
  useEffect(() => setSteps(order.plan?.steps ?? []), [order.plan])
  const plan = order.plan
  const waiting = steps.some((x) => x.status === 'ask')
  const done = steps.some((x) => x.status === 'done')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Nothing to decide: the card goes by itself, as a capture would.
  useEffect(() => {
    if (!plan || waiting || undone) return
    timer.current = setTimeout(close, plan.kind === 'none' ? ORDER_LINGER_MS / 2 : ORDER_LINGER_MS)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [plan, waiting, undone, close])
  const apply = () => {
    for (const st of steps) if (st.status === 'ask') for (const a of st.actions) void dispatch(a)
    setSteps((xs) => xs.map((x) => (x.status === 'ask' ? { ...x, status: 'done' } : x)))
  }
  const skip = () => setSteps((xs) => xs.filter((x) => x.status !== 'ask'))
  const undo = () => {
    for (const st of [...steps].reverse()) if (st.status === 'done') for (const a of st.undo) void dispatch(a)
    setUndone(true)
    setTimeout(close, 900)
  }
  const card = useCard(`${!!plan}${steps.length}${done}${undone}`)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') close()
    // A button got to with Tab is pressed by its own Enter.
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (waiting) apply()
      else close()
    }
  }
  return (
    <Box
      label="The clerk's answer"
      className="capture"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
    >
      <span className="capture-label caps">Clerk</span>
      <div className="order-card" role="group" tabIndex={-1} onKeyDown={onKey} ref={card}>
        <p className="order-line"><ArtIcon id="icon.clerk" size={14} fallback={<Sparkle size={14} weight="fill" />} /> {stripInstruction(order.line)}</p>
        {!plan ? (
          <p className="order-say dim">Reading it…</p>
        ) : (
          <>
            {steps.length > 0 && (
              <ul className="order-steps">
                {steps.map((st, i) => (
                  <li key={i} className={`order-step is-${undone && st.status === 'done' ? 'undone' : st.status}`}>
                    {st.status === 'done' ? <Check size={14} weight="bold" /> : st.status === 'never' ? <Prohibit size={14} /> : <Question size={14} />}
                    <span>{st.says}{st.status === 'never' ? '. Not allowed: Settings, Clerk, What the clerk may do.' : ''}{undone && st.status === 'done' ? '. Undone.' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {plan.calendarAsk && <p className="order-say">The calendar opens with the clerk's plan for: {plan.calendarAsk}</p>}
            {plan.refused.length > 0 && <p className="order-say dim">Could not do: {plan.refused.join(', ')}.</p>}
            {(plan.say || plan.kind === 'none') && <p className="order-say dim">{plan.say || 'Nothing to do.'}</p>}
            <div className="form-actions">
              {waiting && <button type="button" className="btn primary" onClick={apply}>Apply</button>}
              {waiting && <button type="button" className="btn ghost" onClick={skip}>Skip</button>}
              {done && !undone && <button type="button" className="btn ghost" onClick={undo}>Undo</button>}
              {plan.kind === 'none' && <button type="button" className="btn ghost" onClick={again}>Say it again</button>}
              <button type="button" className="btn ghost" onClick={close}>Close</button>
            </div>
          </>
        )}
      </div>
      <footer className="hint-row">
        <span><i className="key">Enter</i> {waiting ? 'Apply' : 'Close'}</span>
        <span><i className="key">Esc</i> Close</span>
      </footer>
    </Box>
  )
}
