import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChatCircleText, ImageSquare, X } from '@phosphor-icons/react'
import { filedAs, onItsWay, whenConnected } from '../../../shared/feedback'
import type { PendingFeedback } from '../../../shared/outbox'
import { bridge } from '../bridge'
import { useDialog } from '../lib/a11y'
import { lettered } from '../lib/letters'
import { useAccount } from '../store'
import { FeedbackHistory } from './FeedbackHistory'
import { ui9Frame } from './ui9'

// Feedback to the founder (MAYOR-45): a few words and, if one came, the screenshot, sent through
// the shell to mayorly-api, which files a ticket on the Jira board. Cmd or Ctrl+Enter sends, Esc
// closes. The screenshot can be dropped before sending. The card's other side is the history
// (MAYOR-74, FeedbackHistory.tsx): what was sent, where it stands and what is to do.

export function Feedback({ shot: given, close }: { shot: string | null; close: () => void }) {
  const account = useAccount()
  const [side, setSide] = useState<'write' | 'history'>('write')
  const [text, setText] = useState('')
  const [shot, setShot] = useState<string | null>(given)
  const [state, setState] = useState<{ sending?: boolean; sent?: string; error?: string }>({})
  const [edit, setEdit] = useState<string>()
  const waiting = useRef<string | undefined>(undefined)
  const here = useRef(true)
  const leave = () => {
    if (waiting.current) bridge.feedbackLeft(waiting.current)
    waiting.current = undefined
  }
  useEffect(() => {
    here.current = true
    return () => { here.current = false; leave() }
  }, [])
  const box = useRef<HTMLTextAreaElement>(null)
  const card = useRef<HTMLDivElement>(null)
  useDialog(card)
  // A screenshot taken while the history shows is for writing about.
  useEffect(() => {
    setShot(given)
    if (!given) return
    // With the last one sent it is for the next.
    if (side === 'history' && state.sent) {
      leave()
      setEdit(undefined)
      setText('')
      setState({})
    }
    setSide('write')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [given])
  // The box is made again on every way back, with the cursor before what was written.
  useEffect(() => {
    const el = box.current
    if (side !== 'write' || !el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
    el.scrollTop = el.scrollHeight
  }, [side])
  /** When the sides last turned: the card changes its size, so a double click's second press lands outside it. */
  const turned = useRef(0)
  /** The Thanks was on the screen when the history opened; one that comes meanwhile is still to be said. */
  const thanked = useRef(false)
  const turn = (to: 'write' | 'history') => {
    if (to !== side) turned.current = performance.now()
    if (to === 'history') {
      if (side === 'write') thanked.current = !!state.sent
    } else if (state.sent && (side === 'write' || thanked.current)) {
      // The last one sent, and its Thanks seen: an empty box for the next.
      leave()
      setEdit(undefined)
      setText('')
      setShot(null)
      setState({})
    }
    setSide(to)
  }

  const open = (row: PendingFeedback) => {
    leave()
    setEdit(row.id)
    setText(row.text)
    setShot(row.screenshot ?? null)
    setState({ error: row.refused })
    setSide('write')
  }

  const send = async () => {
    if (!text.trim() || state.sending) return
    setState({ sending: true })
    let saved: string | undefined
    try {
      const r = await bridge.sendFeedback({ text: text.trim(), screenshot: shot }, edit, (id) => {
        saved = id
        if (!here.current) return bridge.feedbackLeft(id)
        waiting.current = id
        setEdit(undefined)
        setState({ sent: onItsWay })
      })
      if (waiting.current === saved) setState({ sent: 'key' in r ? filedAs(r.key) : r.waits === 'connection' ? whenConnected : onItsWay })
    } catch (err) {
      if (waiting.current !== saved) return
      if (saved) setEdit(saved)
      setState({ error: err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'It did not send. Try again.' })
      setSide('write')
    } finally {
      if (waiting.current === saved) waiting.current = undefined
    }
  }

  const discard = async () => {
    if (!edit) return
    setState({ sending: true })
    try {
      await bridge.discardFeedback(edit)
      close()
    } catch {
      setState({ error: 'Could not discard feedback. Try again.' })
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        // Out of the words first, where there are some: what is round them has letters.
        if (document.activeElement === box.current && text.trim() && !state.sent) box.current?.blur()
        else close()
      } else if (side === 'write' && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        if (state.sent) close()
        else void send()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const frame = ui9Frame('ui9.panel.wood', 2)

  return createPortal(
    <div ref={card} className="keymap-wrap" role="dialog" aria-modal="true" aria-label="Feedback" tabIndex={-1} onMouseDown={(e) => e.target === e.currentTarget && performance.now() - turned.current > 400 && close()}>
      <section {...lettered(true, 'feedback')} className={`whatsnew feedback ${side === 'history' ? 'is-history' : ''} ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <ChatCircleText size={20} weight="fill" />
          <h2 className="keymap-title">Feedback</h2>
          <div className="seg feedback-sides" role="radiogroup" aria-label="Write or look back">
            {(['write', 'history'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={side === v} className={side === v ? 'on' : ''} onClick={() => turn(v)}>{v === 'write' ? 'Write' : 'History'}</button>
            ))}
          </div>
          <button type="button" className="deck-close feedback-x" onClick={close} aria-label="Close feedback">
            <X size={16} />
          </button>
        </header>
        {side === 'history' ? <FeedbackHistory sent={state.sent} openDraft={open} /> : state.sent ? (
          <>
            <p className="feedback-done" role="status">{state.sent}</p>
            <footer className="whatsnew-foot">
              {account ? <button type="button" className="btn ghost" onClick={() => turn('history')}>See where it stands</button> : <span />}
              <button type="button" className="btn primary" onClick={close}>Done</button>
            </footer>
          </>
        ) : (
          <>
            <p className="field-help">What went wrong, what you wish it did, anything. It goes straight to the person who makes Mayorly.</p>
            <textarea
              ref={box}
              aria-label="Tell me"
              className="feedback-text"
              rows={5}
              maxLength={8000}
              value={text}
              placeholder="Tell me..."
              onChange={(e) => setText(e.target.value)}
            />
            {shot && (
              <figure className="feedback-shot">
                <img src={shot} alt="The screenshot to send" />
                <button type="button" className="btn" onClick={() => setShot(null)}>
                  <X size={14} /> Leave the screenshot out
                </button>
              </figure>
            )}
            {!shot && (
              <p className="field-help feedback-hint">
                <ImageSquare size={14} /> Take a screenshot while this is open and it is attached.
              </p>
            )}
            {state.error && <p className="field-error">{state.error}</p>}
            <footer className="whatsnew-foot">
              {edit && <button type="button" className="btn ghost" disabled={state.sending} onClick={() => void discard()}>Discard feedback</button>}
              <span className="field-help">{navigator.platform.startsWith('Mac') ? 'Cmd' : 'Ctrl'}+Enter sends</span>
              <button type="button" className="btn primary" disabled={!text.trim() || state.sending} onClick={() => void send()}>
                {state.sending ? 'Sending' : 'Send'}
              </button>
            </footer>
          </>
        )}
      </section>
    </div>,
    document.body,
  )
}
