import { useEffect, useRef, useState } from 'react'
import { CalendarBlank } from '@phosphor-icons/react'
import { dueOf, dueText, epochOf, momentOf, ringSaid, startOfDayIn, wallClock, type Entry, type Epoch } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { reveal } from '../lib/listkeys'

// When something is due, typed as it is said: "fri 5pm", "in 3 days", "end of month", "none". The box says what it makes
// of the words as they are typed; Enter takes it. The same one stands under a row, in the strip for several, and in a
// task's sheet, where a second one says from when on.

/** "Fri, Jan 1, 5 PM", what the words in the box come to. */
const readBack = (t: Epoch, tz: string) => {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric' }).format(t)
  const { minutes } = wallClock(t, tz)
  return minutes === 24 * 60 - 1 || minutes === 0 ? day : `${day}, ${new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hour: 'numeric', minute: '2-digit' }).format(t).replace(':00', '')}`
}
const QUICK = ['Today', 'Tomorrow', 'This weekend', 'Next week']

export function WhenField({ value, set, tz, label, morning, from = false, autoFocus = false, quick = false, done }: {
  value: Epoch | null | undefined
  set: (at: Epoch | null) => void
  tz: string
  label: string
  /** A moment it rings, rather than by when: a day alone is that morning, at so many minutes. */
  morning?: number
  /** From when on, rather than by when. */
  from?: boolean
  autoFocus?: boolean
  /** With the days most often meant as buttons. */
  quick?: boolean
  done?: () => void
}) {
  const now = Date.now()
  const rings = morning !== undefined
  const shown = value ? (rings ? ringSaid(value, now, tz).replace(/^, rings /, '') : from ? readBack(value, tz) : dueText(value, now, tz).text.replace(/^late, since /, '')) : ''
  const [text, setText] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const read = (t: string): Epoch | null | undefined => {
    if (!from && !rings) return dueOf(t, now, tz)
    if (!t.trim() || /^(?:none|no|now|any ?time|off|clear)$/i.test(t.trim())) return null
    const m = momentOf(t.trim().replace(/^(?:from|after|not before|starting|on)\s+/i, ''), now, tz)
    const at = m ? epochOf(rings ? { day: m.day, min: m.min ?? morning } : m, tz, 'start') : undefined
    // What has passed rings no more.
    return rings && at !== undefined && at <= now ? undefined : at
  }
  const is = text === null ? undefined : read(text)
  const take = () => {
    if (text === null || text.trim() === shown) return true
    if (is === undefined) return false
    if (is !== (value ?? null)) set(is)
    setText(null)
    return true
  }
  return (
    <div className="when-field">
      <input
        ref={input}
        autoFocus={autoFocus}
        value={text ?? shown}
        aria-label={label}
        placeholder={rings ? 'at 5pm, in 20 min' : from ? 'Any time' : 'fri 5pm, in 3 days'}
        spellCheck={false}
        autoComplete="off"
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (!take()) setText(null) }}
        onKeyDown={(e) => {
          if (isEnter(e)) {
            e.preventDefault()
            if (take()) done ? done() : (e.target as HTMLInputElement).blur()
            else input.current?.animate([0, -4, 4, -3, 2, 0].map((x) => ({ translate: `${x}px` })), 240)
          } else if (e.key === 'Escape') {
            setText(null)
            if (done) { e.stopPropagation(); done() }
          }
        }}
      />
      {(quick || (text !== null && text.trim() !== '')) && (
        // In the box of its own the line is there from the start, so that it never grows past the foot of the deck.
        <span className={`when-read ${is === undefined ? 'is-no' : ''}`} role="status">{text === null || !text.trim() ? 'Type a day, or pick one' : is === undefined ? (rings ? 'No time to come in that' : 'No day in that') : is === null ? (rings ? 'No reminder' : from ? 'Any time' : 'No due day') : rings ? `Rings ${ringSaid(is, now, tz).replace(/^, rings /, '')}` : readBack(is, tz)}</span>
      )}
      {quick && (
        <span className="when-quick">
          {QUICK.map((q) => <button key={q} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { const at = read(q); if (at) set(at); done?.() }}>{q}</button>)}
          {value ? <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { set(null); done?.() }}>None</button> : null}
        </span>
      )}
    </div>
  )
}

/** The box under a row's day, or over the strip: it goes as the cursor does. */
export function DuePop({ value, set, tz, close, what }: { value: Epoch | null | undefined; set: (at: Epoch | null) => void; tz: string; close: () => void; what: string }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => reveal(box.current), [])
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    window.addEventListener('pointerdown', off, true)
    return () => window.removeEventListener('pointerdown', off, true)
  }, [close])
  return (
    <div className="due-pop" ref={box} role="dialog" aria-label={`When ${what} is due`} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <WhenField value={value} set={set} tz={tz} label="Due" autoFocus quick done={close} />
    </div>
  )
}

/** A row's day: "today 5 PM", "Fri", "late, since Fri"; and "from Tue" for one that is put off. Nothing where it has none. */
export function DueChip({ e, now, tz, onClick }: { e: Pick<Entry, 'due' | 'notBefore' | 'title'>; now: number; tz: string; onClick?: () => void }) {
  const off = e.notBefore && e.notBefore > now ? e.notBefore : null
  if (!e.due && !off) return null
  const due = e.due ? dueText(e.due, now, tz) : null
  // On its day, from then on is that day.
  const from = off && !(e.due && startOfDayIn(e.due, tz) === startOfDayIn(off, tz)) ? `from ${dueText(off, now, tz).text.replace(/ 12 AM$/, '')}` : null
  const text = [due?.text, from].filter(Boolean).join(', ')
  const Box = onClick ? 'button' : 'span'
  return (
    <Box {...(onClick ? { type: 'button' as const, onClick, 'aria-label': `${e.title}: ${text}. Change when it is due` } : {})} className={`due-chip is-${due?.tone ?? 'later'} ${off ? 'is-off' : ''}`}>
      <CalendarBlank size={12} weight={due?.tone === 'late' || due?.tone === 'today' ? 'fill' : 'regular'} aria-hidden />
      {text}
    </Box>
  )
}
