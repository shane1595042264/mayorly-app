import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useIsPresent } from 'motion/react'
import { Sparkle } from '@phosphor-icons/react'
import type { BuildNotes } from '../../shared/bridge'
import { BUILD, builtOn } from '../../shared/build'
import { ArtIcon } from '../../renderer/src/lib/Pixel'
import { tap } from '../feel'
import { focusInto } from '../focus'
import { isTopSheet, sheetClosed, sheetOpened } from '../sheets'
import { holdToast } from '../toast'
import type { Card } from '../news'

// What changed since this phone was last told (news.ts): a card that pops up over whatever is on the screen. One tap
// closes it, on its button or anywhere outside. The button stands under the list and never scrolls away with it, however
// much there is to say, so there is always a way out (on a Mac the card and an update's question once held each other up).

/** Of what is older than the newest section, so many lines, and the rest at a tap. */
const FIRST = 2

function Section({ note, whole }: { note: BuildNotes; whole: boolean }) {
  const [all, setAll] = useState(whole)
  const lines = all ? note.lines : note.lines.slice(0, FIRST)
  const more = note.lines.length - lines.length
  return (
    <section className="news-section">
      <h3>{note.title}</h3>
      <ul>
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
      {more > 0 && <button type="button" className="news-more" onClick={() => { tap(); setAll(true) }}>{more} more</button>}
    </section>
  )
}

export function WhatsNew({ card, close }: { card: Card; close: () => void }) {
  // As a sheet does: a toast waits meanwhile, Escape closes what is on top, and a card on its way out takes no more taps.
  useEffect(() => holdToast(), [])
  const present = useIsPresent()
  const me = useRef<symbol | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (!present) return
    const id = sheetOpened()
    me.current = id
    const leave = focusInto(panel.current!, head.current!)
    return () => { sheetClosed(id); leave() }
  }, [present])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && me.current && isTopSheet(me.current)) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  // The second tap of a double tap that opened it is no tap outside.
  const born = useRef(0)
  useEffect(() => { born.current = performance.now() }, [])
  const outside = () => { if (performance.now() - born.current > 350) close() }
  return createPortal(
    <div className="news-layer" style={present ? undefined : { pointerEvents: 'none' }}>
      <motion.div className="news-back" onClick={outside} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.div
        ref={panel}
        className="news"
        role="dialog"
        aria-modal
        aria-label="What changed"
        initial={{ opacity: 0, scale: 0.82, y: 36 }}
        animate={{ opacity: 1, scale: 1, y: 0, transition: { type: 'spring', stiffness: 460, damping: 25, opacity: { duration: 0.12 } } }}
        exit={{ opacity: 0, scale: 0.94, y: 14, transition: { duration: 0.14 } }}
      >
        <header className="news-head">
          <ArtIcon id="icon.clerk" size={22} fallback={<Sparkle size={22} weight="fill" />} />
          <h2 ref={head}>What changed</h2>
          <p className="num">Mayorly {BUILD.version}, {builtOn(BUILD)}</p>
        </header>
        <div className="news-body">
          {card.news.map((note, i) => <Section key={note.title} note={note} whole={i === 0} />)}
        </div>
        <motion.button type="button" className="btn white news-ok" onClick={() => { tap(); close() }} whileTap={{ scale: 0.96 }}>Got it</motion.button>
      </motion.div>
    </div>,
    document.body,
  )
}
