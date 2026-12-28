import { useEffect, useRef, useState } from 'react'
import type { CalEvent } from '@core/index'
import { eventProblem, fromFields, MIN, toFields } from '../../../shared/daylayout'
import { leadsWith, leadWord } from '../../../shared/ringer'
import { draftOf, keepDraft } from '../lib/useDraft'
import { current, dispatch } from '../store'

// An event of your own, new or changed: the planner routes around it from the moment it is saved, and nothing is saved
// before. Its times are by the calendar's clock; in the hour the clocks show twice each keeps the one it was.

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

/** `event`: the one that is changed; none is a new one, from `at`. */
export function CalEventForm({ event, at, tz, done }: { event?: CalEvent; at: { start: number; end: number }; tz: string; done: () => void }) {
  // A new one begun and left, the deck closing as another app is looked at, is there again.
  const [was] = useState(() => (event ? null : draftOf<{ title: string; start: string; end: string; note: string }>('event')))
  const [title, setTitle] = useState(event?.title ?? was?.title ?? '')
  const [start, setStart] = useState(was?.start ?? toLocal(at.start, tz))
  const [end, setEnd] = useState(was?.end ?? toLocal(at.end, tz))
  const [note, setNote] = useState(event?.note ?? was?.note ?? '')
  const [remindMin, setRemind] = useState<number | null | undefined>(event?.remindMin)
  useEffect(() => { if (!event && (title || note)) keepDraft('event', { title, start, end, note }) }, [event, title, start, end, note])
  const a = fromLocal(start, tz, at.start)
  const b = fromLocal(end, tz, at.end, a ?? undefined)
  const problem = eventProblem(title, a, b)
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
  const leave = () => {
    if (!event) keepDraft('event', null)
    done()
  }
  const save = () => {
    if (problem || a === null || b === null) return
    if (event) dispatch({ type: 'calendar/event-update', id: event.id, patch: { title, start: a, end: b, note, remindMin: remindMin === undefined ? 'default' : remindMin } })
    else dispatch({ type: 'calendar/event-add', title, start: a, end: b, note: note || undefined, ...(remindMin === undefined ? {} : { remindMin }) })
    leave()
  }
  return (
    <form className="cal-sel" onSubmit={(ev) => { ev.preventDefault(); save() }} onKeyDown={(ev) => { if (ev.key === 'Escape') leave(); ev.stopPropagation() }}>
      <h3 className="side-title caps">{event ? 'Edit event' : 'New event'}</h3>
      {!event && <p className="field-help">Yours: the planner routes around it and never moves it.</p>}
      <label className="field"><span className="field-label caps">Title</span><input autoFocus value={title} onChange={(ev) => setTitle(ev.target.value)} placeholder="Dentist" maxLength={160} /></label>
      <label className="field"><span className="field-label caps">From</span><input type="datetime-local" value={start} onChange={(ev) => begin(ev.target.value)} /></label>
      <label className="field"><span className="field-label caps">To</span><input type="datetime-local" value={end} onChange={(ev) => finish(ev.target.value)} /></label>
      <label className="field"><span className="field-label caps">Note</span><input value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="optional" maxLength={400} /></label>
      <RemindPick value={remindMin} set={setRemind} />
      <div className="form-actions">
        <button type="submit" className="btn primary" disabled={!!problem}>Save</button>
        <button type="button" className="btn ghost" onClick={leave}>Cancel</button>
      </div>
      <p className="field-help" role="status">{problem && title.trim() ? `${problem}.` : 'Enter saves, Esc leaves it.'}</p>
    </form>
  )
}
