import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { ArrowBendUpRight, CalendarBlank, Check, Flag, Lightning, Sun, Trash } from '@phosphor-icons/react'
import { LEVELS, type Entry, type Level } from '@core/index'
import { dayKey, startOfDayIn, zonedEpoch } from '../../shared/windows'
import { titleShown } from '../../shared/links'
import { addDays, DAY, midDate } from '../calendar'
import { tap } from '../feel'
import { allMarked, doToMarked, hideMarkable, markAll, markedOnes, showMarkable, startMarks, stopMarks, tasksSaid, toggleMark, useMarks, type ToAll } from '../marks'
import { current, useMayorly } from '../store'
import { anySheet } from '../sheets'
import { daysOffered } from '../tasks'
import { CouchArt, LedgerDot, Sheet, TrayArt, useOpen, useWhileUp } from './parts'
import { TaskMarks } from './Task'
import '../marks.css'

// Marking rows and what is done to them (marks.ts): the button in a list's head, a row as it is while one marks, and
// the bar at the foot of the screen, over the places' own.

/** In a list's head, for the tasks it shows. Gone with the page, the marks are gone too. */
export function SelectButton({ ids }: { ids: string[] }) {
  const marking = useMarks() !== null
  const me = useRef({}).current
  const present = useIsPresent()
  const list = ids.join()
  useLayoutEffect(() => { if (present) showMarkable(me, ids); else hideMarkable(me) }, [present, list]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hideMarkable(me), [me])
  // Nothing left to mark, such as after all of it was cleared elsewhere.
  useEffect(() => { if (marking && !ids.length) stopMarks() }, [marking, list]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ids.length && !marking) return null
  return <button type="button" className="btn select-btn" onClick={() => { tap(); if (marking) stopMarks(); else startMarks() }}>{marking ? 'Done' : 'Select'}</button>
}

/** An open task as a row while one marks: all of it is one box to tick. */
export function MarkRow({ e, on, now, children }: { e: Entry; on: boolean; now: number; children?: ReactNode }) {
  const { tz } = useMayorly().settings.calendar
  return (
    <button type="button" role="checkbox" aria-checked={on} className={`row chore-line mark-row ${on ? 'is-marked' : ''}`} onClick={() => { tap(); toggleMark(e.id) }}>
      <span className="mark-box" aria-hidden><i><Check size={15} weight="bold" /></i></span>
      <span className="row-main">
        <span className="row-title">{titleShown(e.title)}</span>
        <TaskMarks t={e} now={now} tz={tz} />
      </span>
      {children}
    </button>
  )
}

/** Drawn once by App, in a row of its own over the places, so nothing of the list is under it. */
export function MarkBar() {
  const marks = useMarks()
  const s = useMayorly()
  const [asked, ask, close] = useOpen<'day' | 'ledger' | 'level'>()
  useEffect(() => {
    if (!marks) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !anySheet()) stopMarks() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [marks !== null]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = marks?.size ?? 0
  const rush = n > 0 && s.entries.every((e) => !marks!.has(e.id) || !!e.rush)
  const today = startOfDayIn(Date.now(), s.settings.calendar.tz)
  const go = (what: ToAll) => () => { tap(); doToMarked(what) }
  const button = (label: string, said: string, icon: ReactNode, onClick: () => void, tone = '') => <button key={label} type="button" className={tone} disabled={!n} aria-label={said} onClick={onClick}>{icon}{label}</button>
  return (
    <>
      {marks && (
        <section className="mark-bar" aria-label="What is marked">
          <div className="mark-head">
            <p role="status"><b className="num">{n}</b> marked</p>
            <button type="button" className="btn" onClick={() => { tap(); markAll() }}>{allMarked() ? 'None' : 'All'}<span className="sr-only"> of the list</span></button>
          </div>
          <div className="mark-acts">
            {button('Today', 'For today', <Sun size={21} />, go({ day: today }))}
            {button('Day', 'For a day', <CalendarBlank size={21} />, () => { tap(); ask('day') })}
            {button('Ledger', 'File to a ledger', <ArrowBendUpRight size={21} />, () => { tap(); ask('ledger') })}
            {button('Priority', 'A priority', <Flag size={21} />, () => { tap(); ask('level') })}
            {button('Up next', rush ? 'No longer up next' : 'Up next', <Lightning size={21} weight={rush ? 'fill' : 'regular'} />, go({ rush: !rush }))}
            {button('Clear', 'Clear them', <Check size={21} />, go({ to: 'clear' }))}
            {button('Delete', 'Delete them', <Trash size={21} />, go({ to: 'delete' }), 'is-danger')}
          </div>
        </section>
      )}
      <AnimatePresence>
        {asked?.it === 'day' && <DaySheet key={`mark-day-${asked.n}`} onClose={close} />}
        {asked?.it === 'ledger' && <LedgerSheet key={`mark-ledger-${asked.n}`} onClose={close} />}
        {asked?.it === 'level' && <LevelSheet key={`mark-level-${asked.n}`} onClose={close} />}
      </AnimatePresence>
    </>
  )
}

/** What it was opened for stays in its words while it slides away. */
const useCount = () => useWhileUp({ n: markedOnes().length }).n

function DaySheet({ onClose }: { onClose: () => void }) {
  const tz = current().settings.calendar.tz
  const n = useCount()
  const days = daysOffered(Date.now(), tz)
  const today = days[0].day
  const pick = (day: number) => () => { tap(); onClose(); doToMarked({ day }) }
  // Done by the button under it and not as the box changes: iOS says each day a finger passes in its picker.
  const [typed, setTyped] = useState('')
  const [y, m, d] = typed.split('-').map(Number)
  const day = y && m && d ? startOfDayIn(zonedEpoch(tz, y, m, d, 720), tz) : null
  const good = day !== null && day >= today && day < addDays(today, 3660, tz)
  return (
    <Sheet title={`A day for ${tasksSaid(n)}`} short onClose={onClose}>
      <div className="menu">
        {days.map((x) => <button key={x.label} type="button" onClick={pick(x.day)}><CalendarBlank size={20} />{x.label}</button>)}
      </div>
      <label className="label" htmlFor="mark-day">Another day</label>
      <input id="mark-day" className="field num" type="date" min={dayKey(today + DAY / 2, tz)} value={typed} onChange={(e) => setTyped(e.target.value)} />
      {good && <button type="button" data-field="go" className="btn white mark-go" onClick={pick(day)}>For {midDate(day, tz)}</button>}
      <p className="help">They are planned from that day on, and a due that comes before it goes along.</p>
    </Sheet>
  )
}

function LedgerSheet({ onClose }: { onClose: () => void }) {
  const s = useWhileUp(useMayorly())
  const n = useCount()
  const pick = (what: ToAll) => () => { tap(); onClose(); doToMarked(what) }
  return (
    <Sheet title={`File ${tasksSaid(n)}`} short onClose={onClose}>
      <div className="menu mark-ledgers">
        {s.ledgers.map((l) => <button key={l.id} type="button" onClick={pick({ ledgerId: l.id })}><LedgerDot ledger={l} />{l.name}</button>)}
        <button type="button" onClick={pick({ ledgerId: null })}><TrayArt size={20} />Tray</button>
        <button type="button" onClick={pick({ to: 'couch' })}><CouchArt size={20} />Couch</button>
      </div>
    </Sheet>
  )
}

/** How much they matter, all alike; what they have now is said where it is one and the same. */
function LevelSheet({ onClose }: { onClose: () => void }) {
  const s = useWhileUp(useMayorly())
  const { n, all } = useWhileUp({ n: markedOnes().length, all: new Set(markedOnes().map((id) => s.entries.find((e) => e.id === id)?.level ?? null)) })
  const pick = (level: Level | null) => () => { tap(); onClose(); doToMarked({ level }) }
  return (
    <Sheet title={`Priority for ${tasksSaid(n)}`} short onClose={onClose}>
      <div className="menu mark-levels">
        {[...LEVELS, null].map((l) => (
          <button key={String(l)} type="button" onClick={pick(l)}>
            <Flag size={20} weight={l ? 'fill' : 'regular'} className={l ? `is-p${l}` : ''} /><span>{l ? `Priority ${l}` : 'No priority'}</span>
            {all.size === 1 && all.has(l) && <><Check size={18} /><span className="sr-only">as it is now</span></>}
          </button>
        ))}
      </div>
      <p className="help">1 matters most. The calendar goes by it between two that are due at the same time.</p>
    </Sheet>
  )
}
