import { useEffect, useRef, useState } from 'react'
import { isEnter } from '../../../shared/ime'
import { useLeave } from './useLeave'

// A box with a number in it. What is typed stays in the box until Enter, or until the box is left or goes: sent at each
// key, 45 was 4 for a moment, and the plan, a sync and an undo each had that 4. An arrow is another matter: each press
// is a number of its own, so the arrows of the box and of the keyboard are sent at once.

/** What was typed, as a number between the ends: null for nothing at all, undefined for what is no number. */
export function numberIn(text: string, { min = 0, max = Infinity, whole = true }: { min?: number; max?: number; whole?: boolean } = {}): number | null | undefined {
  if (!text.trim()) return null
  const n = Number(text)
  if (!Number.isFinite(n)) return undefined
  return Math.min(max, Math.max(min, whole ? Math.round(n) : n))
}

/** How long what was sent stands in the box before the box goes by what the account says again. */
const SETTLE_MS = 400

/** `none`: what an empty box says, where one may be empty; without it an emptied box goes back to what it was. */
export function NumberBox({ value, set, label, none, min = 0, max, step = 5, whole = true, className = 'est' }: {
  value: number | null
  set: (n: number | null) => void
  label: string
  none?: string
  min?: number
  max?: number
  step?: number
  whole?: boolean
  className?: string
}) {
  const box = useRef<HTMLInputElement>(null)
  /** What stands in the box while it is not simply the value: typed, or sent a moment ago. */
  const [text, setText] = useState<string | null>(null)
  /** Typed and not sent yet. */
  const typed = useRef<string | null>(null)
  const settle = useRef(0)
  const send = (words: string) => {
    typed.current = null
    const n = numberIn(words, { min, max, whole })
    const to = n === null && none === undefined ? undefined : n
    // The account answers a moment later: until then the box keeps what was sent, or the old number would flash up.
    setText(to === undefined ? null : String(to ?? ''))
    window.clearTimeout(settle.current)
    settle.current = window.setTimeout(() => { if (typed.current === null) setText(null) }, SETTLE_MS)
    if (to === undefined) { if (box.current) box.current.value = String(value ?? '') }
    else if (to !== value) set(to)
  }
  const keep = () => { if (typed.current !== null) send(typed.current) }
  useLeave(() => {
    window.clearTimeout(settle.current)
    keep()
  })
  useEffect(() => { if (typed.current === null) setText(null) }, [value])
  return (
    <input
      ref={box}
      className={className}
      type="number"
      min={min}
      max={max}
      step={step}
      value={text ?? value ?? ''}
      placeholder={none}
      aria-label={label}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        // Letters, a paste and a deletion say what they are; a step of the arrows says nothing.
        if (!(e.nativeEvent as InputEvent).inputType) return send(e.target.value)
        typed.current = e.target.validity.badInput ? '?' : e.target.value
        setText(e.target.value)
      }}
      onBlur={keep}
      onKeyDown={(e) => {
        // In a form Enter goes on to send that, with what was typed here in it.
        if (isEnter(e)) e.currentTarget.form ? keep() : e.currentTarget.blur()
        else if (e.key === 'Escape') {
          typed.current = null
          setText(null)
          if (box.current) box.current.value = String(value ?? '')
        }
      }}
    />
  )
}
