import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Sparkle } from '@phosphor-icons/react'
import type { BuildInfo } from '../../../shared/bridge'
import { builtOn } from '../../../shared/build'
import { useDialog } from '../lib/a11y'
import { ArtIcon } from '../lib/Pixel'
import { ui9Frame } from './ui9'

// What changed, once per build: the first time a build launches on a machine the deck opens
// on this card. Settings can bring it back. Enter, Esc, a click outside or the button close it.

export function WhatsNew({ build, close }: { build: BuildInfo; close: () => void }) {
  const card = useRef<HTMLDivElement>(null)
  useDialog(card)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault()
        close()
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
      <section className={`whatsnew ${frame ? 'is-framed' : ''}`} style={frame}>
        <header className="whatsnew-head">
          <ArtIcon id="icon.clerk" size={18} fallback={<Sparkle size={18} weight="fill" />} />
          <h2 className="keymap-title">Updated</h2>
        </header>
        <p className="whatsnew-when mono num">
          Mayorly {build.version}  <span className="dim">build</span> {build.commit}  <span className="dim">built</span> {builtOn(build)}
        </p>
        {build.notes ? (
          <>
            <h3 className="whatsnew-title">{build.notes.title}</h3>
            <ul className="whatsnew-list">
              {build.notes.lines.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          </>
        ) : (
          <p className="field-help">No notes came with this build.</p>
        )}
        <footer className="whatsnew-foot">
          <span className="field-help">Shown once per build. Settings brings it back.</span>
          <button type="button" className="btn primary" onClick={close}>Got it</button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
