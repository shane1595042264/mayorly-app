import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarBlank } from '@phosphor-icons/react'
import { dayAt, dayTime, dueOf, dueText, epochOf, fromText, momentOf, oftenOf, oftenSaid, ringSaid, startOfDayIn, wallClock, WEEKDAYS, type Entry, type EntryPatch, type Epoch } from '@core/index'
import { isEnter } from '../../../shared/ime'
import { useDialog } from '../lib/a11y'
import { reveal } from '../lib/listkeys'

// When something is due, typed as it is said: "fri 5pm", "in 3 days", "end of month", "none". The box says what it makes
// of the words as they are typed; Enter takes it. The same one stands under a row, in the strip for several, and in a
// task's sheet, where a second one says from when on.

/** "Fri, Jan 1, 5 PM", what the words in the box come to. */
const readBack = (t: Epoch, tz: string) => {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric' }).format(t)
  const { minutes } = wallClock(t, tz)
  return minutes === 24 * 60 - 1 || minutes === 0 ? day : `${day}, ${dayTime(minutes)}`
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

/** How often a task comes back, typed as it is said: "every friday at 5pm", "weekdays", "every 3 days", "once". */
export function OftenField({ e, set, tz, autoFocus = false, quick = false, done, more }: { e: Pick<Entry, 'repeat' | 'due' | 'notBefore'>; set: (p: EntryPatch) => void; tz: string; autoFocus?: boolean; quick?: boolean; done?: () => void; more?: ReactNode }) {
  const now = Date.now()
  const shown = oftenSaid(e.repeat)
  const [text, setText] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const is = text === null ? undefined : oftenOf(text, now, tz)
  const give = (x: NonNullable<ReturnType<typeof oftenOf>>) => set({ repeat: x.repeat, ...(x.due ? { due: x.due, notBefore: x.notBefore ?? null } : {}) })
  const take = () => {
    if (text === null || text.trim() === shown) return true
    if (!is) return false
    give(is)
    setText(null)
    return true
  }
  // By the day it is for, where it has one.
  const [day, date] = ((d) => [WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()], Number(d.slice(8))])(dayAt(e.due ?? e.notBefore ?? now, tz))
  const picks = ['every day', 'weekdays', `every ${day}`, `every other ${day}`, date > 28 ? 'every month on the last day' : `every month on the ${date}${['th', 'st', 'nd', 'rd'][date % 10 > 3 || (date > 10 && date < 14) ? 0 : date % 10]}`]
  return (
    <div className="when-field">
      <input
        ref={input}
        autoFocus={autoFocus}
        value={text ?? shown}
        aria-label="How often it comes back"
        placeholder={quick ? 'every friday at 5pm, every 3 days' : 'Once'}
        spellCheck={false}
        autoComplete="off"
        onFocus={(ev) => ev.target.select()}
        onChange={(ev) => setText(ev.target.value)}
        onBlur={() => { if (!take()) setText(null) }}
        onKeyDown={(ev) => {
          if (isEnter(ev)) {
            ev.preventDefault()
            if (take()) done ? done() : (ev.target as HTMLInputElement).blur()
            else input.current?.animate([0, -4, 4, -3, 2, 0].map((x) => ({ translate: `${x}px` })), 240)
          } else if (ev.key === 'Escape') {
            setText(null)
            if (done) { ev.stopPropagation(); done() }
          }
        }}
      />
      {(quick || (text !== null && text.trim() !== '')) && (
        <span className={`when-read ${text !== null && !is ? 'is-no' : ''}`} role="status">{text === null || !text.trim() ? 'Type how often, or pick one' : !is ? 'Say it as every friday, or every 3 days' : is.repeat ? `Comes back ${oftenSaid(is.repeat)}${is.due ? `, first ${dueText(is.due, now, tz).text}` : ''}` : 'Comes once'}</span>
      )}
      {quick && (
        <span className="when-quick">
          {picks.map((q) => <button key={q} type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { const x = oftenOf(q, now, tz); if (x) give(x); done?.() }}>{q[0].toUpperCase() + q.slice(1)}</button>)}
          {e.repeat ? <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { set({ repeat: null }); done?.() }}>Once</button> : null}
          {more}
        </span>
      )}
    </div>
  )
}

/** The box under a row's day, or over the strip: it goes as the cursor does. */
export function DuePop({ value, set, tz, close, what }: { value: Epoch | null | undefined; set: (at: Epoch | null) => void; tz: string; close: () => void; what: string }) {
  return <Pop says={`When ${what} is due`} close={close}><WhenField value={value} set={set} tz={tz} label="Due" autoFocus quick done={close} /></Pop>
}

/** The same for how often it comes back. `skip`: not this time, for one that does. */
export function OftenPop({ e, set, tz, close, what, skip }: { e: Pick<Entry, 'repeat' | 'due' | 'notBefore'>; set: (p: EntryPatch) => void; tz: string; close: () => void; what: string; skip?: () => void }) {
  return (
    <Pop says={`How often ${what} comes back`} close={close}>
      <OftenField e={e} set={set} tz={tz} autoFocus quick done={close} more={e.repeat && skip ? <button type="button" onMouseDown={(ev) => ev.preventDefault()} onClick={() => { skip(); close() }}>Skip this one</button> : null} />
    </Pop>
  )
}

export function Pop({ says, close, children }: { says: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // Tab goes round the box and the days under it, and what opened it has the cursor back.
  useDialog(box)
  useEffect(() => reveal(box.current), [])
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }
    window.addEventListener('pointerdown', off, true)
    return () => window.removeEventListener('pointerdown', off, true)
  }, [close])
  return (
    <div className="due-pop" ref={box} role="dialog" aria-modal="true" aria-label={says} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
      {children}
    </div>
  )
}

/** A row's day: "today 5 PM", "Fri", "late, since Fri"; and "from Tue" for one that is put off. Nothing where it has none. */
export function DueChip({ e, now, tz, onClick }: { e: Pick<Entry, 'due' | 'notBefore' | 'title'>; now: number; tz: string; onClick?: () => void }) {
  const off = e.notBefore && e.notBefore > now ? e.notBefore : null
  if (!e.due && !off) return null
  const due = e.due ? dueText(e.due, now, tz) : null
  // On its day, from then on is that day.
  const from = off && !(e.due && startOfDayIn(e.due, tz) === startOfDayIn(off, tz)) ? `from ${fromText(off, now, tz)}` : null
  const text = [due?.text, from].filter(Boolean).join(', ')
  const Box = onClick ? 'button' : 'span'
  return (
    <Box {...(onClick ? { type: 'button' as const, onClick, 'aria-label': `${e.title}: ${text}. Change when it is due` } : {})} className={`due-chip is-${due?.tone ?? 'later'} ${off ? 'is-off' : ''}`}>
      <CalendarBlank size={12} weight={due?.tone === 'late' || due?.tone === 'today' ? 'fill' : 'regular'} aria-hidden />
      {text}
    </Box>
  )
}
