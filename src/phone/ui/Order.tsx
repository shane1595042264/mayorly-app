import { motion } from 'motion/react'
import { ArrowCounterClockwise, Check, Prohibit, Question } from '@phosphor-icons/react'
import { captured, tap } from '../feel'
import { applyOrder, closeOrder, skipOrder, undoOrder, type Order } from '../orders'
import '../setup.css'

// The clerk's answer to an instruction, in Capture under the box: each step done, with Undo for all of them, waiting for a
// yes, or not allowed; and what it could not do. The deck's card (capture/Capture.tsx), for a thumb.

/** `onTask`: the line as a task after all, where nothing came of it. `onAgain`: back in the box. */
export function OrderCard({ order, onTask, onAgain }: { order: Order; onTask: (line: string) => void; onAgain: (line: string) => void }) {
  const { line, plan, undone } = order
  const steps = plan?.steps ?? []
  const waits = steps.some((x) => x.status === 'ask')
  const done = steps.some((x) => x.status === 'done')
  // Nothing came of it, or part of it is for a computer: the words are still worth having.
  const left = !!plan && !waits && !done
  return (
    <motion.div className="capture-when" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <h3 className="section-title">For the clerk</h3>
      <div className="setup-order" role="group" aria-label="The clerk's answer" aria-live="polite">
        <p className="setup-order-line">{line}</p>
        {!plan && <p className="help">Reading it</p>}
        {steps.length > 0 && (
          <ul>
            {steps.map((x, i) => {
              const off = undone && x.status === 'done'
              return (
                <li key={i} className={`is-${off ? 'undone' : x.status}`}>
                  {x.status === 'done' ? <Check size={16} weight="bold" /> : x.status === 'never' ? <Prohibit size={16} /> : <Question size={16} />}
                  <span>{x.says}{off ? '. Undone.' : x.status === 'done' ? <span className="sr-only">, done</span> : x.status === 'never' ? '. It may not: Settings, House rules.' : <span className="sr-only">, waits for your yes</span>}</span>
                </li>
              )
            })}
          </ul>
        )}
        {plan?.calendarAsk && <p className="help">For the calendar, which the clerk works on a computer only: {plan.calendarAsk}</p>}
        {!!plan?.refused.length && <p className="help">Could not do: {plan.refused.join(', ')}.</p>}
        {plan && !steps.length && !plan.calendarAsk && !plan.refused.length && <p className="help">{plan.say || 'The clerk did nothing with that.'}</p>}
      </div>
      {plan && (
        <div className="capture-actions setup-acts">
          {waits && <button type="button" className="btn white" onClick={() => { captured(); applyOrder() }}><Check size={18} />Apply</button>}
          {waits && <button type="button" className="btn" onClick={() => { tap(); skipOrder() }}>Skip</button>}
          {!waits && done && !undone && <button type="button" className="btn" onClick={() => { tap(); undoOrder() }}><ArrowCounterClockwise size={18} />Undo</button>}
          {!waits && done && <button type="button" className="btn" onClick={() => { tap(); closeOrder(true) }}>OK</button>}
          {left && <button type="button" className="btn white" onClick={() => { closeOrder(true); onTask(line) }}>Keep it as a task</button>}
          {left && <button type="button" className="btn" onClick={() => { tap(); closeOrder(true); onAgain(line) }}>Say it again</button>}
        </div>
      )}
    </motion.div>
  )
}
