import { motion } from 'motion/react'
import { ListChecks, ListPlus } from '@phosphor-icons/react'
import { captured, tap } from '../feel'
import { addOffer, type Offer } from '../pastelist'
import '../capture.css'

// A list pasted into a ledger's own box, where there is room for one line: what it can become, as Capture offers it.

/** `onDone`: it was added, one way or another. */
export function PastedList({ offer, asItIs, onDone, onCancel }: { offer: Offer; asItIs: () => void; onDone: () => void; onCancel: () => void }) {
  const { count, fresh } = offer
  const add = (as: 'many' | 'one') => {
    captured()
    addOffer(offer, as)
    onDone()
  }
  return (
    <motion.div className="pasted-list" role="group" aria-label="A pasted list" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <p className="help" role="status">A list with {count} things on it.{count > fresh ? ` ${count - fresh === count ? 'All' : count - fresh} of them ${count - fresh === 1 ? 'is' : 'are'} on your list already.` : ''}</p>
      <div className="capture-actions">
        {fresh > 0 && <button type="button" className="btn white" onClick={() => add('many')}><ListPlus size={18} />{fresh === 1 ? 'Add 1 task' : `Add ${fresh} tasks`}</button>}
        <button type="button" className={`btn ${fresh ? '' : 'white'}`} onClick={() => add('one')}><ListChecks size={18} />One with a checklist</button>
        <button type="button" className="btn" onClick={() => { asItIs(); onDone() }}>One as it is</button>
        <button type="button" className="btn" onClick={() => { tap(); onCancel() }}>Cancel</button>
      </div>
    </motion.div>
  )
}
