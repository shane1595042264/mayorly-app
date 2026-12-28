import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowCounterClockwise, ArrowClockwise } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import type { UndoNote } from '../../../shared/undo'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'

/** So long the way back stands there. The key goes on taking back after it. */
const STAYS_MS = 7_000

/** What was just done, and Undo, at the foot of the deck: a task cleared by mistake is one press from back. */
export function UndoBar({ s }: { s: MayorlyState }) {
  const [note, setNote] = useState<UndoNote | null>(null)
  useEffect(() => bridge.onUndo((n) => n.loud && setNote(n)), [])
  useEffect(() => {
    if (!note) return
    const id = window.setTimeout(() => setNote(null), STAYS_MS)
    return () => window.clearTimeout(id)
  }, [note])
  return (
    <AnimatePresence>
      {note && (
        <motion.div className="undo-bar" role="status" key="undo" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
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
