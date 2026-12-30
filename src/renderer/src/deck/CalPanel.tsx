import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarPlus, Check, PencilSimple, Play, PushPin, PushPinSlash, Repeat, Trash } from '@phosphor-icons/react'
import { span, type Entry, type Id, type MayorlyState } from '@core/index'
import { comesText } from '@core/calevents'
import { dayAt } from '@core/when'
import { dayTimeLabel, runningOn, troubleWords, whenLabel, type Trouble, type Worked } from '../../../shared/daylayout'
import { isEnter } from '../../../shared/ime'
import { field, lettered, writing } from '../lib/letters'
import { tip } from '../lib/tips'
import { useLeave } from '../lib/useLeave'
import { dispatch } from '../store'
import type { Item, Named } from './CalGrid'
import { TaskSheet } from './TaskList'

// What the calendar has picked, beside it: an entry's session, a pin, an event, one of the rows below, or a stretch that
// was worked. An entry has everything its sheet has in any list (TaskSheet), so nothing about it is changed here in a
// way of its own.

export type Shown =
  | { kind: 'item'; item: Item }
  /** A row: an entry the plan could not place, is not to, or placed without knowing how long it takes. */
  | { kind: 'entry'; entry: Entry; says: string }
  | { kind: 'worked'; worked: Worked; named: Named }

/** What a key and its button both do. */
export interface Acts {
  start: (e: Entry) => void
  clear: (e: Entry) => void
  pin: () => void
  off: () => void
  edit: () => void
  remove: () => void
}

/** Why an entry stands among the plan's troubles, with the day it was due. */
export const whyOf = (t: Trouble, late: boolean, tz: string) => troubleWords(t, late, t.entry.due != null ? dayTimeLabel(t.entry.due, tz) : null)

export function CalPanel({ s, shown, late, tz, acts, naming, named, inside, enter }: { s: MayorlyState; shown: Shown; late: Trouble[]; tz: string; acts: Acts; naming: number; named: () => void; /** The keys are in here, and how they get in with the cursor. */ inside: boolean; enter: () => void }) {
  const e = shown.kind === 'entry' ? shown.entry : shown.kind === 'worked' ? shown.named.entry : shown.item.kind === 'external' ? null : shown.item.entry
  const box = useRef<HTMLElement>(null)
  const id = shown.kind === 'item' ? shown.item.id : shown.kind === 'entry' ? shown.entry.id : shown.worked.id
  // Its sheet brings itself into view as it opens (TaskList.tsx), which here would hide what it is about.
  useEffect(() => { const el = box.current?.parentElement; if (el) el.scrollTop = 0 }, [id])
  const ledger = e && s.ledgers.find((l) => l.id === e.ledgerId)
  const running = !!e && runningOn(s, e.id)
  const start = e && (running
    ? <span className="cal-running">On the desk</span>
    : <button type="button" className="btn" onClick={() => acts.start(e)} {...tip('list.go', 'start what you are on; j and k pick it')}><Play size={14} /> Start now</button>)
  const clear = e && <button type="button" className="btn ghost" onClick={() => acts.clear(e)} {...tip('list.clear', 'clear what you are on; j and k pick it')}><Check size={14} /> Clear</button>
  const sheet = e && <TaskSheet key={`sheet:${e.id}`} s={s} e={e} live={running} />
  const head = (kicker: string, title: string, says: ReactNode, buttons: ReactNode) => (
    <section className="cal-sel" ref={box} {...lettered(inside && !!e)} onFocus={(ev) => { if (writing(ev.target)) enter() }}>
      <h3 className="side-title caps">{kicker}</h3>
      {e ? <Name key={`name:${e.id}`} e={e} title={title} naming={naming} done={named} /> : <p className="cal-sel-title">{title}</p>}
      <div className="field-help">{says}</div>
      {buttons && <div className="form-actions">{buttons}</div>}
      {sheet}
    </section>
  )

  if (shown.kind === 'entry') {
    return head(ledger ? `${ledger.code}  ${ledger.name}` : 'Tray', shown.entry.title, shown.says, (
      <>
        {start}
        {shown.entry.offCalendar && <button type="button" className="btn ghost" onClick={acts.off} {...tip('cal.off', 'put what you are on back on the calendar')}><CalendarPlus size={14} /> Put back</button>}
        {clear}
      </>
    ))
  }
  if (shown.kind === 'worked') {
    const { worked: w, named: n } = shown
    return head('Worked', n.title, `${whenLabel(w.start, w.end, tz)}, ${span(w.end - w.start)}.${n.gone ? ' It is in the trash.' : n.entry || !w.entryId ? '' : ' Cleared since.'}`, start && <>{start}{clear}</>)
  }
  const { item } = shown
  const when = whenLabel(item.start, item.end, tz)
  if (item.kind === 'block') {
    const why = late.find((t) => t.entryId === item.entry.id)
    return head(
      `${ledger?.code ?? 'Tray'}  block ${item.block.chunk} of ${item.block.of}`, item.entry.title,
      <>
        {when}.{item.block.late || why ? ` ${why ? whyOf(why, true, tz) : 'Past its due'}.` : ''}{item.block.assumed ? ' No estimate yet, so the default length; give it one below.' : ''}
      </>,
      <>
        {start}
        <button type="button" className="btn ghost" onClick={acts.pin} {...tip('cal.pin', 'pin the block where it is')}><PushPin size={14} /> Pin here</button>
        {clear}
      </>,
    )
  }
  if (item.kind === 'event') {
    const { event } = item
    const pin = event.entryId !== null
    // One of a series that is no longer as the others are, which it can be again.
    const alone = event.series && s.calendar.events.some((x) => x.id === event.id)
    return head(
      event.origin === 'clerk' ? 'Placed by the clerk' : pin ? 'Pinned' : 'Your event', event.title,
      <>
        {when}.{event.series && <> Comes {comesText(event, dayAt(Date.now(), tz))}.{alone && ' This one was changed by itself.'}</>}
        {event.note && <span className="cal-note">{event.note}</span>}
      </>,
      <>
        {start}
        <button type="button" className="btn ghost" onClick={acts.edit} {...tip('list.rename', 'change the event you are on')}><PencilSimple size={14} /> Edit</button>
        {pin
          ? <button type="button" className="btn ghost" onClick={acts.pin} {...tip('cal.pin', 'take the pin away')}><PushPinSlash size={14} /> Unpin</button>
          : <button type="button" className="btn ghost" onClick={acts.remove} {...tip('list.delete', 'delete the event you are on')}><Trash size={14} /> Delete</button>}
        {alone && <button type="button" className="btn ghost" title="Its title, its time and its note as the others have them" onClick={() => dispatch({ type: 'calendar/event-delete', id: event.id, bare: true })}><Repeat size={14} /> Like the others</button>}
        {clear}
      </>,
    )
  }
  const from = s.calendar.feeds.find((f) => f.id === item.external.feedId)?.label
  return head(item.external.free ? 'Outside, free' : 'Outside, busy', item.external.title, `${when}. From ${from ? `the calendar ${from}` : 'a subscribed calendar'}; ${item.external.free ? 'marked free, so the planner may use its time.' : 'the planner routes around it.'}`, null)
}

/** The entry's name, and the box that changes it: r, or a double click. */
function Name({ e, title, naming, done }: { e: Entry; title: string; naming: number; done: () => void }) {
  const [text, setText] = useState<string | null>(null)
  const start = () => setText(e.title)
  useEffect(() => {
    if (!naming) return
    start()
    done()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [naming])
  const keep = () => {
    if (text?.trim() && text.trim() !== e.title) dispatch({ type: 'entry/update', id: e.id, patch: { title: text } })
    setText(null)
  }
  // Another item picked with a key, or the deck closed by its own, takes the box away with the cursor in it.
  useLeave(keep)
  if (text === null) return <p className="cal-sel-title" data-press="dblclick" {...field('title')} onDoubleClick={start} title="Double-click to rename">{title}</p>
  return (
    <input
      className="cal-name"
      autoFocus
      value={text}
      aria-label="Name"
      onChange={(ev) => setText(ev.target.value)}
      onBlur={keep}
      onKeyDown={(ev) => {
        if (isEnter(ev)) (ev.target as HTMLInputElement).blur()
        if (ev.key === 'Escape') setText(null)
      }}
    />
  )
}

/** One list of rows under the panel: what the plan could not do, and what it was not asked to. */
export interface RowList { id: string; title: string; help?: string; warn?: boolean; rows: { id: Id; entry: Entry; says: string }[]; more: number }

export function CalRows({ s, lists, sel, pick, acts, more }: { s: MayorlyState; lists: RowList[]; sel: string | null; pick: (id: string) => void; acts: { start: (e: Entry) => void; off: (e: Entry) => void }; more: (list: string) => void }) {
  if (!lists.length) return null
  return (
    <div className="cal-rows">
      {lists.map((l) => (
        <section key={l.id} aria-label={l.title}>
          <h3 className={`side-title caps ${l.warn ? 'is-warn' : ''}`}>{l.title} <span className="mono num">{l.rows.length + l.more}</span></h3>
          {l.help && <p className="field-help">{l.help}</p>}
          <ul>
            {l.rows.map((r) => {
              const ledger = s.ledgers.find((x) => x.id === r.entry.ledgerId)
              return (
                <li key={r.id} className={`cal-row ${sel === r.id ? 'is-selected' : ''}`} data-row={r.id} aria-current={sel === r.id ? 'true' : undefined} onClick={() => pick(r.id)}>
                  <span className="cal-row-main">
                    <span className="cal-row-title" title={r.entry.title}>{ledger && <b className="mono">{ledger.code} </b>}{r.entry.title}</span>
                    {r.says && <span className="cal-row-says">{r.says}</span>}
                  </span>
                  {r.entry.offCalendar && (
                    <button type="button" className="icon-btn" aria-label={`Put ${r.entry.title} back on the calendar`} title="Put it back on the calendar" onClick={() => acts.off(r.entry)} {...tip('cal.off', 'put the row you are on back on the calendar; j and k pick the row')}><CalendarPlus size={14} /></button>
                  )}
                  <button type="button" className="icon-btn" aria-label={`Start ${r.entry.title}`} title="Start it now" onClick={() => acts.start(r.entry)} {...tip('list.go', 'start the row you are on; j and k pick the row')}><Play size={14} /></button>
                </li>
              )
            })}
            {l.more > 0 && (
              <li className={`cal-row is-more ${sel === `more:${l.id}` ? 'is-selected' : ''}`} data-row={`more:${l.id}`} aria-current={sel === `more:${l.id}` ? 'true' : undefined} onClick={() => more(l.id)}>{l.more} more</li>
            )}
          </ul>
        </section>
      ))}
    </div>
  )
}
