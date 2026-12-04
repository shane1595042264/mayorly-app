import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChatCircleText, ImageSquare, X } from '@phosphor-icons/react'
import { bridge } from '../bridge'
import { ui9Frame } from './ui9'

// Feedback to the founder (MAYOR-45): a few words and, if one came, the screenshot, sent through
// the shell to mayorly-api, which files a ticket on the Jira board. Cmd or Ctrl+Enter sends, Esc
// closes. The screenshot can be dropped before sending.

export function Feedback({ shot: given, close }: { shot: string | null; close: () => void }) {
  const [text, setText] = useState('')
  const [shot, setShot] = useState<string | null>(given)
  const [state, setState] = useState<{ sending?: boolean; sent?: string; error?: string }>({})
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => setShot(given), [given])
  useEffect(() => box.current?.focus(), [])

  const send = async () => {
    if (!text.trim() || state.sending) return
    setState({ sending: true })
    try {
      const r = await bridge.sendFeedback({ text: text.trim(), screenshot: shot })
      setState({ sent: r.key })
    } catch (err) {
      setState({ error: err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'It did not send. Try again.' })
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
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
    <div className="keymap-wrap" role="dialog" aria-label="Send feedback" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className={`whatsnew feedback ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <ChatCircleText size={20} weight="fill" />
          <h2 className="keymap-title">Feedback</h2>
          <button type="button" className="deck-close feedback-x" onClick={close} aria-label="Close feedback">
            <X size={16} />
          </button>
        </header>
        {state.sent ? (
          <>
            <p className="feedback-done">Thanks. It is filed as {state.sent}.</p>
            <footer className="whatsnew-foot">
              <span />
              <button type="button" className="btn primary" onClick={close}>Done</button>
            </footer>
          </>
        ) : (
          <>
            <p className="field-help">What went wrong, what you wish it did, anything. It goes straight to the person who makes Mayorly.</p>
            <textarea
              ref={box}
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
