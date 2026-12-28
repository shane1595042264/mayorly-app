import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Id, MayorlyState } from '@core/index'
import { say } from './a11y'
import { fileTo, type Where } from './filing'
import { useHeld } from './held'
import { ledgerVars } from './themes'

// While a row is dragged by its grip the ledgers stand down the side of the deck, and it can be dropped on one, with all
// that is marked if it is one of those. The keys for it are [ and ], and F for the list to pick from.

const TRAY = '@tray'

export interface Drag {
  /** The row whose grip it is. */
  row: Id
  /** What goes along: the row, or all that is marked. */
  ids: Id[]
  /** The ledger under the pointer; '' beside them, where nothing comes of letting go. */
  over: string | null
}
export interface Drop {
  drag: Drag | null
  /** Whether the pointer is among the ledgers just now: the list is not to be put into another order meanwhile. */
  over: () => boolean
  begin: (id: Id, stop: () => void) => void
  move: (at: { x: number; y: number }) => void
  /** The row was let go of, at that place of the list: on a ledger it is filed there, and beside one, or where Esc ended it, nothing comes of it. */
  end: (id: Id, at: number) => void
  /** A row gets that place of the list. */
  put: (id: Id, to: number) => void
}

/** `put`: what the list does to give a row a place; `back`: the rows as they were, for one that was dropped elsewhere. */
export function useDrop(s: MayorlyState, marks: ReadonlySet<Id>, ids: Id[], put: (id: Id, to: number) => void, back: () => void): Drop {
  const [drag, setDrag] = useState<Drag | null>(null)
  const now = useRef<Drag | null>(null)
  const off = useRef(false)
  const stop = useRef<(() => void) | null>(null)
  const set = (d: Drag | null) => {
    now.current = d
    setDrag(d)
  }
  const on = drag !== null
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      off.current = true
      stop.current?.()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [on])
  return useHeld<Drop>({
    drag, put,
    over: () => now.current?.over != null,
    begin: (id, end) => {
      off.current = false
      stop.current = end
      set({ row: id, ids: marks.has(id) ? ids.filter((x) => marks.has(x)) : [id], over: null })
    },
    move: ({ x, y }) => {
      if (!now.current) return
      const over = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]')?.dataset.drop ?? null
      if (over !== now.current.over) set({ ...now.current, over })
    },
    end: (id, at) => {
      const d = now.current
      set(null)
      stop.current = null
      if (d?.over == null && !off.current) return put(id, at)
      back()
      if (off.current || !d?.over) return
      const to: Where = d.over === TRAY ? null : d.over
      const going = d.ids.filter((id) => s.entries.find((e) => e.id === id)?.ledgerId !== to)
      if (going.length) {
        fileTo(s, going, to)
        say(`${going.length === 1 ? s.entries.find((e) => e.id === going[0])?.title : `${going.length} tasks`} to ${s.ledgers.find((l) => l.id === to)?.name ?? 'the tray'}`)
      }
    },
  })
}

/** The ledgers to drop it on, over the side of the deck. */
export function Drops({ s, drop }: { s: MayorlyState; drop: Drop }) {
  const { drag } = drop
  const deck = drag && document.querySelector('.deck')
  if (!drag || !deck) return null
  const from = new Set(drag.ids.map((id) => s.entries.find((e) => e.id === id)?.ledgerId ?? TRAY))
  const places = [...s.ledgers.map((l) => ({ id: l.id, code: l.code, name: l.name, ledger: l })), { id: TRAY, code: 'TRAY', name: 'No ledger yet', ledger: null }]
  return createPortal(
    <div className="drops" data-drop="" aria-hidden>
      <p className="caps">{drag.ids.length === 1 ? 'Drop it on a ledger' : `Drop all ${drag.ids.length} on a ledger`}</p>
      {places.map((p) => (
        <div key={p.id} data-drop={p.id} className={`drop-to ${drag.over === p.id ? 'is-over' : ''} ${from.size === 1 && from.has(p.id) ? 'is-here' : ''}`} style={ledgerVars(p.ledger)}>
          <span className="file-code mono">{p.code}</span>
          <span className="file-name ellipsis">{p.name}</span>
        </div>
      ))}
    </div>,
    deck,
  )
}
