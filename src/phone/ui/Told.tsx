import { useState } from 'react'
import { motion } from 'motion/react'
import { ArrowCounterClockwise } from '@phosphor-icons/react'
import { isEnter } from '../../shared/ime'
import { captured, tap } from '../feel'
import { closeTalk, leaveTalk, say, undoTalk, type Talk } from '../told'
import '../setup.css'
import '../capture.css'

// What Mayorly says to a sentence in Capture, under the box: what it did, with Undo; which of several is meant, each a
// button; or a question, with a box for the answer. The deck's card (capture/OrderCard.tsx), for a thumb.

/** `onTask`: the line as a task after all, where nothing came of it. `onAgain`: back in the box. */
export function TalkCard({ talk, onTask, onAgain }: { talk: Talk; onTask: (line: string) => void; onAgain: (line: string) => void }) {
  const { text, is } = talk
  const [answer, setAnswer] = useState('')
  const open = !!is && !!(is.asks || is.options)
  const nothing = !!is && !open && !is.undoes && text !== 'undo'
  const give = () => {
    if (!answer.trim()) return
    captured()
    setAnswer('')
    void say(answer.trim())
  }
  return (
    <motion.div className="capture-when" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      <h3 className="section-title">Mayorly</h3>
      <div className="setup-order" role="group" aria-label="What came of it">
        <p className="setup-order-line told-line">{text === 'undo' ? 'Undo' : text}</p>
        <p className={is ? 'told-says' : 'help'} aria-live="polite">{is ? is.says : 'Reading it'}</p>
      </div>
      {is?.options && (
        <div className="list told-pick" role="group" aria-label="Which one">
          {is.options.map((o) => (
            <button key={o.id} type="button" className="row" onClick={() => { captured(); void say(o.title, o.id) }}>
              <span className="row-main"><span className="row-title">{o.title}</span><span className="row-sub">{o.where}</span></span>
            </button>
          ))}
        </div>
      )}
      {is?.asks && !is.options && <input className="field told-answer" value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => isEnter(e) && give()} placeholder="Your answer" aria-label="Your answer" enterKeyHint="send" autoComplete="off" />}
      {is && (
        <div className="capture-actions setup-acts">
          {is.asks && !is.options && <button type="button" className="btn white" disabled={!answer.trim()} onClick={give}>Answer</button>}
          {!open && is.undoes && <button type="button" className="btn" onClick={() => { tap(); void undoTalk() }}><ArrowCounterClockwise size={18} />Undo</button>}
          {nothing && <button type="button" className="btn" onClick={() => { tap(); closeTalk(true); onAgain(text) }}>Say it again</button>}
          {nothing && <button type="button" className="btn" onClick={() => { closeTalk(true); onTask(text) }}>Keep it as a task</button>}
          <button type="button" className="btn" onClick={() => { tap(); leaveTalk() }}>{open ? 'Never mind' : 'OK'}</button>
        </div>
      )}
    </motion.div>
  )
}
