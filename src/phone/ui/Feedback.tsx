import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { X } from '@phosphor-icons/react'
import { closeFeedback, submitFeedback } from '../feedback'
import { Sheet } from './parts'

// The feedback sheet: a few words and, when a screenshot brought it up, the picture. Send files
// a ticket for the person who makes Mayorly (shared/feedback.ts, the API's /feedback).

export function Feedback({ shot: given }: { shot: string | null }) {
  const [text, setText] = useState('')
  const [shot, setShot] = useState(given)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setShot(given), [given])
  useEffect(() => void setTimeout(() => field.current?.focus(), 250), [])

  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      setSent((await submitFeedback(text.trim(), shot)).key)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Feedback" short className="feedback-sheet" onClose={closeFeedback}>
      {sent ? (
        <>
          <p className="help" style={{ fontSize: 16, color: 'var(--text)' }}>Thanks. It is filed as {sent}.</p>
          <div className="capture-actions">
            <motion.button type="button" className="btn white" onClick={closeFeedback} whileTap={{ scale: 0.94 }}>Done</motion.button>
          </div>
        </>
      ) : (
        <>
          <p className="help" style={{ marginTop: 0 }}>What went wrong, what you wish it did, anything. It goes straight to the person who makes Mayorly.</p>
          <textarea ref={field} className="field capture-field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell me..." aria-label="Feedback" rows={4} maxLength={8000} />
          {shot && (
            <figure className="feedback-shot">
              <img src={shot} alt="The screenshot to send" />
              <button type="button" className="btn" onClick={() => setShot(null)}><X size={14} />Leave it out</button>
            </figure>
          )}
          <div className="capture-actions">
            <motion.button type="button" className="btn white" disabled={!text.trim() || busy} onClick={() => void send()} whileTap={{ scale: 0.94 }}>{busy ? 'Sending' : 'Send'}</motion.button>
          </div>
          {error && <p className="error">{error}</p>}
        </>
      )}
    </Sheet>
  )
}
