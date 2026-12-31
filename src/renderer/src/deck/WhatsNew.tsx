import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Sparkle } from '@phosphor-icons/react'
import type { BuildNotes } from '../../../shared/bridge'
import { BUILD, builtOn } from '../../../shared/build'
import { useDialog } from '../lib/a11y'
import { ArtIcon } from '../lib/Pixel'
import { ui9Frame } from './ui9'

// It comes up by itself, so an Enter may be the end of a sentence begun before: closed by that, nobody has
// read it, and the letters after it would be keys of the list below. It counts once the keys have rested.

/** Keys closer together than this are one piece of writing. */
const WRITES_MS = 600

export function WhatsNew({ news, close }: { news: BuildNotes[]; close: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  useDialog(card)
  const last = useRef(performance.now())
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const writes = performance.now() - last.current < WRITES_MS
      last.current = performance.now()
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault()
        if (e.key === 'Escape' || !writes) close()
      }
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close])

  // The same wood frame as the Controls screen; the CSS bevel until it is drawn.
  const frame = ui9Frame('ui9.panel.wood', 2)

  return createPortal(
    <div ref={card} className="keymap-wrap" role="dialog" aria-modal="true" aria-label="What changed" tabIndex={-1} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className={`whatsnew news-card ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <ArtIcon id="icon.clerk" size={18} fallback={<Sparkle size={18} weight="fill" />} />
          <h2 className="keymap-title">Updated</h2>
        </header>
        <p className="whatsnew-when mono num">
          Mayorly {BUILD.version}  <span className="dim">build</span> {BUILD.commit}  <span className="dim">built</span> {builtOn(BUILD)}
        </p>
        <div className="whatsnew-body">
          {news.map(({ title, lines }, i) => (
            <section key={i}>
              {title && <h3 className="whatsnew-title">{title}</h3>}
              <ul className="whatsnew-list">
                {lines.map((line, j) => <li key={j}>{line}</li>)}
              </ul>
            </section>
          ))}
          {!news.length && <p className="field-help">No notes came with this build.</p>}
        </div>
        <footer className="whatsnew-foot">
          <span className="field-help">Each line is shown once. Settings brings them back.</span>
          <button type="button" className="btn primary" onClick={close}>Got it</button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
