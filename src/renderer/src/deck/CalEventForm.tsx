import { useEffect, useRef, useState } from 'react'
import { dayAt } from '@core/when'
import { comesText, type EventOn, type Reach } from '@core/calevents'
import { eventProblem, fromFields, MIN, toFields } from '../../../shared/daylayout'
import { boxesOf, eventPatch, oftenBoxes, oftenSays, readEvent, type Ends } from '../../../shared/eventform'
import { leadsWith, leadWord } from '../../../shared/ringer'
import { lettered } from '../lib/letters'
import { useEscape } from '../lib/marks'
import { draftOf, keepDraft } from '../lib/useDraft'
import { current, dispatch } from '../store'
import { OftenFields, ReachPick } from './CalSeries'

// An event of your own, new or changed: the planner routes around it from the moment it is saved, and nothing is saved
// before. Its times are by the calendar's clock; in the hour the clocks show twice each keeps the one it was. It may come
// back (core/calevents.ts), which can be written in its title in one line, and one of a series is changed alone, with the
// later ones or with all of them.

/** An instant as the value a datetime-local box wants, in the calendar's zone, and back. */
const toLocal = (t: number, tz: string) => { const f = toFields(t, tz); return `${f.date}T${f.time}` }
const fromLocal = (v: string, tz: string, near?: number, after?: number) => fromFields(v.slice(0, 10), v.slice(11), tz, near, after)

/** When an event rings: as the settings have it, so long ahead, or never. */
function RemindPick({ value, set }: { value: number | null | undefined; set: (min: number | null | undefined) => void }) {
  const r = current()?.settings.reminders
  const usual = !r?.on ? 'reminders are off' : leadWord(r.eventMin).toLowerCase()
  return (
    <label className="field"><span className="field-label caps">Reminder</span>
      <select value={value === undefined ? 'usual' : value === null ? 'never' : value} onChange={(ev) => set(ev.target.value === 'usual' ? undefined : ev.target.value === 'never' ? null : Number(ev.target.value))}>
        <option value="usual">As usual: {usual}</option>
        {leadsWith(value).map((min) => <option key={min} value={min}>{leadWord(min)}</option>)}
        <option value="never">Never</option>
      </select>
    </label>
  )
}

/** `event`: the one that is changed, one of a series on its day; none is a new one, from `at`. `often`: into the box for how often it comes. */
export function CalEventForm({ event, at, tz, often: straight = false, done }: { event?: EventOn; at: { start: number; end: number }; tz: string; often?: boolean; done: () => void }) {
  // A new one begun and left, the deck closing as another app is looked at, is there again.
  const [was] = useState(() => (event ? null : draftOf<{ title: string; start: string; end: string; note: string; often?: string; ends?: Ends }>('event')))
  const [title, setTitle] = useState(event?.title ?? was?.title ?? '')
  const [start, setStart] = useState(was?.start ?? toLocal(at.start, tz))
  const [end, setEnd] = useState(was?.end ?? toLocal(at.end, tz))
  const [note, setNote] = useState(event?.note ?? was?.note ?? '')
  const [remindMin, setRemind] = useState<number | null | undefined>(event?.remindMin)
  const [boxes] = useState(() => oftenBoxes(event ?? null))
  const [often, setOften] = useState(was?.often ?? boxes.often)
  const [ends, setEnds] = useState<Ends>(was?.ends ?? boxes.ends)
  // One of a series: which of them what is changed here is for.
  const [reach, setReach] = useState<Reach>(straight ? 'later' : 'one')
  const one = event?.series ? reach : undefined
  // One that holds time for a task comes once: the task is what comes back.
  const comes = one !== 'one' && !event?.entryId
  useEffect(() => { if (!event && (title || note)) keepDraft('event', { title, start, end, note, often, ends }) }, [event, title, start, end, note, often, ends])
  const now = Date.now()
  const a = fromLocal(start, tz, at.start)
  const b = fromLocal(end, tz, at.end, a ?? undefined)
  const read = readEvent({ title, start: a, end: b, often: comes ? often : '', ends }, now, tz, !event)
  // Written in its title, its day, its time and how often go into their boxes as the cursor leaves it.
  const line = read.title !== title
  const problem = eventProblem(read.title, read.start, read.end) ?? (comes ? read.oftenProblem : null)
  // Begun earlier or later, it lasts as long as it did.
  const length = useRef(a !== null && b !== null && b > a ? b - a : 60 * MIN)
  const begin = (v: string) => {
    setStart(v)
    const t = fromLocal(v, tz, at.start)
    // A year half typed is one of the first few.
    if (t !== null && t > 0) setEnd(toLocal(t + length.current, tz))
  }
  const finish = (v: string) => {
    setEnd(v)
    const t = fromLocal(v, tz, at.end, a ?? undefined)
    if (t !== null && a !== null && t > a) length.current = t - a
  }
  const settle = () => {
    if (read.start === null || read.end === null || read.oftenProblem) return
    const f = boxesOf(read)
    setTitle(f.title)
    setOften(f.often)
    setEnds(f.ends)
    setStart(toLocal(read.start, tz))
    setEnd(toLocal(read.end, tz))
  }
  const leave = () => {
    if (!event) keepDraft('event', null)
    done()
  }
  useEscape(true, leave)
  const save = () => {
    if (problem || read.start === null || read.end === null) return
    if (event) {
      const patch = eventPatch(event, read, note, remindMin, one)
      if (Object.keys(patch).length) dispatch({ type: 'calendar/event-update', id: event.id, ...(one ? { scope: one } : {}), patch })
    } else {
      dispatch({
        type: 'calendar/event-add', title: read.title, start: read.start, end: read.end, note: note || undefined, ...(remindMin === undefined ? {} : { remindMin }),
        ...(read.repeat ? { repeat: read.repeat, until: read.until, ...(read.times ? { times: read.times } : {}) } : {}),
      })
    }
    leave()
  }
  return (
    <form className="cal-sel" {...lettered(true)} onSubmit={(ev) => { ev.preventDefault(); save() }}>
      <h3 className="side-title caps">{event ? 'Edit event' : 'New event'}</h3>
      {!event && <p className="field-help">Yours: the planner routes around it and never moves it.</p>}
      {event?.series && (
        <>
          <ReachPick value={reach} set={setReach} />
          <p className="field-help">It comes {comesText(event, dayAt(now, tz))}. {reach === 'one' ? 'What you change here is for this one alone.' : reach === 'later' ? 'The ones before it stay as they were.' : 'A new time is for all of them, on their own days.'}</p>
        </>
      )}
      <label className="field"><span className="field-label caps">Title</span><input autoFocus={!straight} value={title} onChange={(ev) => setTitle(ev.target.value)} onBlur={() => { if (line) settle() }} placeholder={event ? 'Dentist' : 'Dentist, or standup every weekday at 9:30'} maxLength={160} /></label>
      {line && <p className="when-read" role="status">{read.title}. {oftenSays(read, now, tz)}.</p>}
      <label className="field"><span className="field-label caps">From</span><input type="datetime-local" value={start} onChange={(ev) => begin(ev.target.value)} /></label>
      <label className="field"><span className="field-label caps">To</span><input type="datetime-local" value={end} onChange={(ev) => finish(ev.target.value)} /></label>
      {comes && <OftenFields read={line ? { ...read, repeat: null } : read} often={often} setOften={setOften} settle={settle} ends={ends} setEnds={setEnds} now={now} tz={tz} autoFocus={straight} />}
      <label className="field"><span className="field-label caps">Note</span><input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="optional" maxLength={400} /></label>
      <RemindPick value={remindMin} set={setRemind} />
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={!!problem}>Save</button>
        <button type="button" className="btn ghost" onClick={leave}>Cancel</button>
      </div>
      <p className="field-help" role="status">{problem && problem !== read.oftenProblem && title.trim() ? `${problem}.` : 'Enter saves. Esc leaves a box, then the form.'}</p>
    </form>
  )
}
