import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Prohibit, Question, Sparkle } from '@phosphor-icons/react'
import { stripInstruction, type InstructionPlan } from '../../../shared/instruct'
import type { Told } from '../../../shared/tell'
import { isEnter } from '../../../shared/ime'
import { bridge } from '../bridge'
import { ArtIcon } from '../lib/Pixel'
import { dispatch } from '../store'
import { Box } from './Box'

// What came of a line that was said to Mayorly, in the capture box. What the clerk made of it stands as steps: done (with
// Undo), waiting for Apply, or not allowed. What is none of the clerk's business went the way of Do anything (tell.ts), and
// its answer stands under them: what was done, a question, or which of several is meant. Enter does what is asked first.

/** `plan`: the clerk's steps, null while it reads and where it is not asked. `rest`: said the other way, once it is known. */
export interface Order { line: string; plan: InstructionPlan | null; rest: string | null }

/** How long a card with nothing left to ask stays before it closes on its own; Undo works until then. */
export const ORDER_LINGER_MS = 8000

/** The card in the box has the keys as it comes, and again when what is on it changes: the button that did that is gone with it. A question has them in its box. */
export function useCard(changes: unknown) {
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => (card.current?.querySelector('input') ?? card.current)?.focus({ preventScroll: true }), [changes])
  return card
}

/** Something said to Mayorly in one's own words, and what it says to it. */
function useTold() {
  const [told, setTold] = useState<{ text: string; is: Told | null } | null>(null)
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])
  const say = useCallback(async (text: string, picked?: string) => {
    const mine = { text, is: null as Told | null }
    setTold(mine)
    const is = await bridge.tell(text, picked).catch((e: unknown): Told => ({ says: e instanceof Error ? e.message : 'That did not work' }))
    if (here.current) setTold((t) => (t === mine ? { text, is } : t))
    return is
  }, [])
  return { told, say }
}

/** `again`: back into the box with the line. */
export function OrderCard({ order, close: shut, again }: { order: Order; close: () => void; again: () => void }) {
  const { plan, rest } = order
  const [steps, setSteps] = useState(plan?.steps ?? [])
  const [undone, setUndone] = useState(false)
  const [answer, setAnswer] = useState('')
  const { told, say } = useTold()
  useEffect(() => setSteps(plan?.steps ?? []), [plan])
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (!rest || asked.current === rest) return
    asked.current = rest
    void say(rest)
  }, [rest, say])

  const reading = (!plan && !rest) || (!!rest && !told?.is)
  const waiting = steps.some((x) => x.status === 'ask')
  const does = steps.some((x) => x.status === 'done')
  const open = !!told?.is?.options || !!told?.is?.asks
  const done = !undone && (does || !!told?.is?.undoes)
  const close = useCallback(() => {
    // A question left unanswered is over, or the next sentence would have it asked again.
    if (open) void bridge.tell('never mind')
    shut()
  }, [open, shut])
  /** It said something that is there to be read: that stays. */
  const says = !!told?.is && !told.is.undoes
  // Nothing to decide: the card goes by itself, as a capture would.
  useEffect(() => {
    if (reading || waiting || undone || open || says) return
    const t = setTimeout(close, ORDER_LINGER_MS)
    return () => clearTimeout(t)
  }, [reading, waiting, undone, open, says, close])

  const apply = () => {
    for (const st of steps) if (st.status === 'ask') for (const a of st.actions) void dispatch(a)
    setSteps((xs) => xs.map((x) => (x.status === 'ask' ? { ...x, status: 'done' } : x)))
  }
  const skip = () => setSteps((xs) => xs.filter((x) => x.status !== 'ask'))
  const undo = async () => {
    setUndone(true)
    // The last thing done goes back first.
    if (told?.is?.undoes) await say('undo')
    for (const st of [...steps].reverse()) if (st.status === 'done') for (const a of st.undo) void dispatch(a)
    if (!told?.is?.undoes) setTimeout(close, 900)
  }
  const asTask = () => {
    void dispatch({ type: 'entry/capture', text: stripInstruction(order.line) })
    close()
  }
  const give = (text: string, picked?: string) => {
    setAnswer('')
    void say(text, picked)
  }
  const card = useCard(`${reading}${steps.length}${does}${undone}${told?.is?.says ?? ''}`)
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') return close()
    if (e.target instanceof HTMLInputElement) {
      if (!isEnter(e) || e.repeat || !answer.trim()) return
      e.preventDefault()
      return give(answer.trim())
    }
    // A button got to with Tab is pressed by its own Enter.
    if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      if (waiting) apply()
      else if (!reading && !e.repeat) close()
    } else if (e.key === 'u' && done && !reading) void undo()
    else if (/^[1-9]$/.test(e.key) && told?.is?.options?.[Number(e.key) - 1]) {
      const o = told.is.options[Number(e.key) - 1]
      give(o.title, o.id)
    }
  }
  const nothing = !reading && !waiting && !open && !done
  return (
    <Box
      label="What came of it"
      className="capture"
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16, transition: { duration: 0.15 } }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }}
    >
      <span className="capture-label caps">{plan || !rest ? 'Clerk' : 'Mayorly'}</span>
      <div className="order-card" role="group" tabIndex={-1} onKeyDown={onKey} ref={card}>
        <p className="order-line"><ArtIcon id="icon.clerk" size={14} fallback={<Sparkle size={14} weight="fill" />} /> {stripInstruction(order.line)}</p>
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
        {plan?.calendarAsk && <p className="order-say">The calendar opens with the clerk's plan for: {plan.calendarAsk}</p>}
        {!!plan?.refused.length && <p className="order-say dim">Could not do: {plan.refused.join(', ')}.</p>}
        {plan?.say && !rest && <p className="order-say dim">{plan.say}</p>}
        <div className="order-told" role="status" aria-live="polite">
          {reading && <p className="is-at-it">Reading it<i /><i /><i /></p>}
          {told?.is && <p>{told.is.says}</p>}
        </div>
        {told?.is?.options && (
          <div className="order-pick" role="group" aria-label="Which one">
            {told.is.options.map((o, i) => (
              <button key={o.id} type="button" className="btn" onClick={() => give(o.title, o.id)}><i className="key">{i + 1}</i> <span>{o.title}</span> <span className="dim">{o.where}</span></button>
            ))}
          </div>
        )}
        {told?.is?.asks && !told.is.options && <input className="field" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Your answer" aria-label="Your answer" spellCheck={false} autoComplete="off" />}
        {!reading && (
          <div className="form-actions">
            {waiting && <button type="button" className="btn primary" onClick={apply}>Apply</button>}
            {waiting && <button type="button" className="btn ghost" onClick={skip}>Skip</button>}
            {done && <button type="button" className="btn ghost" onClick={() => void undo()}>Undo</button>}
            {nothing && <button type="button" className="btn ghost" onClick={again}>Say it again</button>}
            {nothing && <button type="button" className="btn ghost" onClick={asTask}>Add it as a task</button>}
            <button type="button" className="btn ghost" onClick={close}>Close</button>
          </div>
        )}
      </div>
      <footer className="hint-row">
        {told?.is?.options ? <span><i className="key">1</i> to <i className="key">{Math.min(9, told.is.options.length)}</i> That one</span> : !reading && <span><i className="key">Enter</i> {waiting ? 'Apply' : told?.is?.asks ? 'Answer' : 'Close'}</span>}
        {done && !reading && !told?.is?.asks && <span><i className="key">U</i> Undo</span>}
        <span><i className="key">Esc</i> Close</span>
      </footer>
    </Box>
  )
}
