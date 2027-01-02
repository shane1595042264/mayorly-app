import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ImageSquare, X } from '@phosphor-icons/react'
import { useAccount } from '../account'
import { tap } from '../feel'
import { filedAs, onItsWay, whenConnected } from '../../shared/feedback'
import { closeFeedback, discardFeedback, openFeedback, pictureOf, submitFeedback, type FeedbackSheet } from '../feedback'
import { FeedbackHistory } from './FeedbackHistory'
import { Sheet } from './parts'

// The feedback sheet: a few words and a picture, the screenshot that brought it up or one picked
// from the phone (Add a picture: iOS's own picker, Photos, the camera or Files). Send files a
// ticket for the person who makes Mayorly (shared/feedback.ts, the API's /feedback). Its other side
// is the history (MAYOR-74, FeedbackHistory.tsx): what was sent, where it stands, what is to do.

export function Feedback({ shot: given, n, edit, receipt }: FeedbackSheet) {
  const { account } = useAccount()
  const [side, setSide] = useState<'write' | 'history'>('write')
  const [text, setText] = useState(edit?.text ?? '')
  const [shot, setShot] = useState(given)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(edit?.refused ?? null)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const pick = async (file: File | undefined) => {
    if (!file) return
    setReading(true)
    setError(null)
    try {
      setShot(await pictureOf(file))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setReading(false)
      if (picker.current) picker.current.value = ''
    }
  }
  // A screenshot taken while the history shows is for writing about.
  useEffect(() => {
    setShot(given)
    if (!given) return
    setSide('write')
  }, [given])
  // The box is made again on every way back, with the cursor before what was written.
  useEffect(() => {
    if (side !== 'write') return
    const t = setTimeout(() => {
      const el = field.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
      el.scrollTop = el.scrollHeight
    }, 250)
    return () => clearTimeout(t)
  }, [side])
  /** When the sides last turned: the sheet changes its height, so a second tap in the same place lands outside it. */
  const turned = useRef(0)
  /** The Thanks was on the screen when the history opened; one that comes meanwhile is still to be said. */
  const thanked = useRef(false)
  const turn = (to: 'write' | 'history') => {
    if (to === side && !(to === 'write' && receipt)) return
    tap()
    if (to !== side) turned.current = performance.now()
    if (to === 'history') thanked.current = !!receipt
    // The last one sent, and its Thanks seen: an empty box for the next.
    else if (receipt && (side === 'write' || thanked.current)) return openFeedback()
    setSide(to)
  }

  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await submitFeedback(text.trim(), shot, n, edit?.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      // Turned to the history meanwhile: the words and why they did not go are on this side.
      setSide('write')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="Feedback" short className={`feedback-sheet ${side === 'history' ? 'is-history' : ''}`} onClose={() => { if (performance.now() - turned.current > 400) closeFeedback() }} onDone={closeFeedback}>
      <div className="seg pilled fb-sides" role="radiogroup" aria-label="Write or look back">
        {(['write', 'history'] as const).map((v) => (
          <button type="button" key={v} role="radio" aria-checked={side === v} onClick={() => turn(v)}>
            {side === v && <motion.i className="seg-pill" initial={turned.current ? { x: v === 'history' ? '-100%' : '100%' } : false} animate={{ x: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
            <span>{v === 'write' ? 'Write' : 'History'}</span>
          </button>
        ))}
      </div>
      {side === 'history' ? <FeedbackHistory sent={receipt?.key ?? null} /> : receipt ? (
        <>
          <p className="help" style={{ fontSize: 16, color: 'var(--text)' }} role="status">{receipt.key ? filedAs(receipt.key) : receipt.waiting ? whenConnected : onItsWay}</p>
          <div className="capture-actions">
            {(account || !receipt.key) && <motion.button type="button" className="btn" onClick={() => turn('history')} whileTap={{ scale: 0.94 }}>See where it stands</motion.button>}
            <motion.button type="button" className="btn white" onClick={closeFeedback} whileTap={{ scale: 0.94 }}>Done</motion.button>
          </div>
        </>
      ) : (
        <>
          <p className="help" style={{ marginTop: 0 }}>What went wrong, what you wish it did, anything. It goes straight to the person who makes Mayorly.</p>
          <textarea ref={field} className="field capture-field" value={text} onChange={(e) => setText(e.target.value)} placeholder="Tell me..." aria-label="Feedback" rows={4} maxLength={8000} />
          {shot && (
            <figure className="feedback-shot">
              <img src={shot} alt="The picture to send" />
              <button type="button" className="btn" onClick={() => setShot(null)}><X size={14} />Leave it out</button>
            </figure>
          )}
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
          <div className="capture-actions">
            <motion.button type="button" className="btn" disabled={busy || reading} onClick={() => picker.current?.click()} whileTap={{ scale: 0.94 }}><ImageSquare size={16} aria-hidden />{reading ? 'Reading' : shot ? 'Another picture' : 'Add a picture'}</motion.button>
            <motion.button type="button" className="btn white" disabled={!text.trim() || busy || reading} onClick={() => void send()} whileTap={{ scale: 0.94 }}>{busy ? 'Sending' : 'Send'}</motion.button>
          </div>
          {edit && (
            <div className="capture-actions">
              <motion.button type="button" className="btn" disabled={busy} whileTap={{ scale: 0.94 }} onClick={() => {
                setBusy(true)
                void discardFeedback(edit.id).catch((err: Error) => { setError(err.message); setBusy(false) })
              }}>Discard it</motion.button>
            </div>
          )}
          {error && <p className="error">{error}</p>}
        </>
      )}
    </Sheet>
  )
}
