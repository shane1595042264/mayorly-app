import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowCounterClockwise, ArrowClockwise } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import type { UndoNote } from '../../../shared/undo'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'

/** So long the way back stands there. The key goes on taking back after it. */
const STAYS_MS = 7_000

/** Where it may stand, the best first. */
const PLACES = ['foot', 'left', 'right', 'top'] as const
type Place = (typeof PLACES)[number]
/** How far from the deck's edges, as in `.undo-bar`, and from its top, clear of its head. */
const EDGE = 18
const HEAD = 78

/** The first place where nothing that can be pressed lies under it. On a small screen a form's Start and Save were there. */
function freePlace(bar: HTMLElement): Place {
  const deck = bar.parentElement?.getBoundingClientRect()
  if (!deck) return 'foot'
  const w = bar.offsetWidth
  const h = bar.offsetHeight
  const at = (place: Place): [number, number] => [
    place === 'left' ? deck.left + EDGE : place === 'right' ? deck.right - EDGE - w : deck.left + (deck.width - w) / 2,
    place === 'top' ? deck.top + HEAD : deck.bottom - EDGE - h,
  ]
  const pressed = (x: number, y: number) =>
    !!document.elementsFromPoint(x, y).find((e) => !bar.contains(e))?.closest('button, a, input, select, textarea, label, [role="button"], [role="switch"]')
  const free = (place: Place) => {
    const [x, y] = at(place)
    for (let dx = 0; dx <= w; dx += 14) for (const dy of [2, h / 2, h - 2]) if (pressed(x + dx, y + dy)) return false
    return true
  }
  return PLACES.find(free) ?? 'foot'
}

/** What was just done, and Undo, at the foot of the deck: a task cleared by mistake is one press from back. */
export function UndoBar({ s }: { s: MayorlyState }) {
  const [note, setNote] = useState<UndoNote | null>(null)
  const [place, setPlace] = useState<Place>('foot')
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => bridge.onUndo((n) => n.loud && setNote(n)), [])
  useLayoutEffect(() => {
    if (note && bar.current) setPlace(freePlace(bar.current))
  }, [note])
  useEffect(() => {
    if (!note) return
    const id = window.setTimeout(() => setNote(null), STAYS_MS)
    return () => window.clearTimeout(id)
  }, [note])
  return (
    <AnimatePresence>
      {note && (
        <motion.div ref={bar} className={`undo-bar at-${place}`} role="status" key="undo" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
          <span className="undo-says">{note.says}</span>
          <button type="button" className="undo-do" onClick={() => void bridge.undo(note.next === 'redo')}>
            {note.next === 'redo' ? <ArrowClockwise size={14} /> : <ArrowCounterClockwise size={14} />}
            {note.next === 'redo' ? 'Redo' : 'Undo'}
            {note.next === 'undo' && s.settings.hotkeys.undo && <i className="key">{hotkeyLabel(s.settings.hotkeys.undo)}</i>}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
