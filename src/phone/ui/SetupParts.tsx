import { useState, type ComponentProps, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { CaretDown, CaretRight } from '@phosphor-icons/react'
import { tap } from '../feel'
import '../setup.css'

// What the sheets of ui/Setup.tsx have in common: a row that opens one, what was just done with its Undo, and a sheet
// opened over another.

/** A row that says how something stands and opens it. `words`: what somebody may search Settings for. */
export function OpenRow({ title, sub, words, icon, onOpen }: { title: string; sub: string; words?: string; icon?: ReactNode; onOpen: () => void }) {
  return (
    <div className="row setup-line" data-setting={words && `${title}, ${words}`}>
      <button type="button" className="setup-open" onClick={() => { tap(); onOpen() }}>
        {icon && <span className="setup-mark" aria-hidden>{icon}</span>}
        <span className="row-main"><span className="row-title">{title}</span><span className="row-sub">{sub}</span></span>
        <CaretRight size={16} />
      </button>
    </div>
  )
}

/** One out of several, by the system's own picker, with the mark that says it opens. */
export const Pick = (o: ComponentProps<'select'>) => <span className="setup-pick"><select className="field" {...o} /><CaretDown size={14} aria-hidden /></span>

export type Say = (text: string, back?: () => void, action?: string) => void

/** What was just done in a sheet, with its Undo, in the sheet itself: a toast waits until every sheet has gone. */
export function useSaid(): [note: ReactNode, say: Say, clear: () => void] {
  const [said, setSaid] = useState<{ n: number; text: string; back?: () => void; action: string } | null>(null)
  const say: Say = (text, back, action = 'Undo') => setSaid((x) => ({ n: (x?.n ?? 0) + 1, text, back, action }))
  const clear = () => setSaid(null)
  const note = said && (
    <div key={said.n} className="setup-said">
      <span role="status">{said.text}</span>
      {said.back && <button type="button" className="btn" onClick={() => { tap(); setSaid(null); said.back!() }}>{said.action}</button>}
    </div>
  )
  return [note, say, clear]
}

/** Sheets opened from within another: React hands a finger on them on to the one they were written in, which would go along with a pull. */
export function Over({ children }: { children: ReactNode }) {
  return <div style={{ display: 'contents' }} onPointerDown={(e) => e.stopPropagation()}><AnimatePresence>{children}</AnimatePresence></div>
}
