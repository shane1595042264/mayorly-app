import { useEffect, useRef, useState } from 'react'

// A slider that shows where it is at once and does what it is for a little behind: a drag is a hundred steps a second,
// and each one that is sent is a change of the state, a word to every window and a line for the account's other devices.

/** How often the value is sent while it moves. */
export const SEND_MS = 100
/** What it was moved to is shown until the state says the same, or for this long, where that was refused. */
const HOLD_MS = 1000

/** The newest of many, sent at most every `ms`, the first at once and the last for sure. */
export function paced<T>(send: (x: T) => void, ms = SEND_MS) {
  let next: { x: T } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const go = () => {
    timer = null
    if (!next) return
    const { x } = next
    next = null
    timer = setTimeout(go, ms)
    send(x)
  }
  return {
    put(x: T) {
      next = { x }
      if (!timer) go()
    },
    /** It has come to rest: what was not sent yet goes now. */
    end() {
      if (timer) clearTimeout(timer)
      timer = null
      const last = next
      next = null
      if (last) send(last.x)
    },
  }
}

export const percent = (n: number) => `${Math.round(n * 100)}%`

interface Props {
  label: string
  value: number
  min: number
  max: number
  step: number
  /** The value in words, beside it. */
  says: (value: number) => string
  onChange: (value: number) => void
}

/** A field with a slider: dragged, or with the arrow keys a step at a time, Page Up and Page Down several, Home and End to its ends. */
export function Slider({ label, value, min, max, step, says, onChange }: Props) {
  /** Where the hand has it, until the state has caught up. */
  const [hand, setHand] = useState<{ at: number; moving: boolean } | null>(null)
  const send = useRef(onChange)
  send.current = onChange
  const [pace] = useState(() => paced((x: number) => send.current(x)))
  const box = useRef<HTMLInputElement>(null)
  const byKey = useRef(false)

  const [end] = useState(() => () => {
    byKey.current = false
    pace.end()
    setHand((h) => (h?.moving ? { ...h, moving: false } : h))
  })

  useEffect(() => {
    const el = box.current
    // The browser says `change` as the hand lets go, wherever that is. Of a key it does at every step of one held down.
    const done = () => byKey.current || end()
    el?.addEventListener('change', done)
    // Closed in the middle of a drag: it stays where it was moved to.
    return () => {
      el?.removeEventListener('change', done)
      pace.end()
    }
  }, [end, pace])

  useEffect(() => {
    if (!hand || hand.moving) return
    if (hand.at === value) return setHand(null)
    const id = setTimeout(() => setHand(null), HOLD_MS)
    return () => clearTimeout(id)
  }, [hand, value])

  const shown = hand?.at ?? value
  return (
    <label className="field">
      <span className="field-label caps">{label}</span>
      <input
        ref={box} type="range" min={min} max={max} step={step} value={shown} aria-valuetext={says(shown)}
        onChange={(e) => {
          const at = Number(e.target.value)
          setHand({ at, moving: true })
          pace.put(at)
        }}
        onKeyDown={() => { byKey.current = true }} onKeyUp={end} onBlur={end}
      />
      <span className="field-help mono num">{says(shown)}</span>
    </label>
  )
}
