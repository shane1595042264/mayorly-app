import { useEffect, useRef, type PointerEvent } from 'react'
import { DotsSixVertical } from '@phosphor-icons/react'
import { say, stepIn } from './a11y'

/**
 * The handle a row of a list is moved by: dragged, or, once Tab got to it, with Up and Down, Home and End. `at` counts
 * from 0, and `move` is given the place the row is to have. `said`: where it stands, in other words than its number.
 */
export function Grip({ what, at, of, said, move, grab }: { what: string; at: number; of: number; said?: string; move: (to: number) => void; grab: (e: PointerEvent) => void }) {
  const button = useRef<HTMLButtonElement>(null)
  // A row that changed its place is taken off the page and put back, and the focus is lost with it.
  const moved = useRef(false)
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    button.current?.focus()
    say(`${what}, ${said ?? `${at + 1} of ${of}`}`)
  }, [at])
  return (
    <button
      ref={button}
      type="button"
      className="grip"
      aria-label={`Move ${what}`}
      aria-keyshortcuts="ArrowUp ArrowDown Home End"
      title="Drag it, or Up and Down once Tab got here"
      onPointerDown={grab}
      // A hand that dragged it did not come for the arrows, which are the list's.
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        const to = e.key === 'ArrowUp' ? Math.max(0, at - 1) : e.key === 'ArrowDown' ? Math.min(of - 1, at + 1) : stepIn(e.key, at, of, 'column')
        if (to === null) return
        e.preventDefault()
        e.stopPropagation()
        if (to === at) return say(`${what} is ${at ? 'last' : 'first'}`)
        moved.current = true
        move(to)
      }}
    >
      <DotsSixVertical size={16} aria-hidden />
    </button>
  )
}
