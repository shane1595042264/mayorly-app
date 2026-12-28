import { Repeat, X } from '@phosphor-icons/react'
import type { MayorlyState } from '@core/index'
import type { Reach } from '@core/calevents'
import { aloneSays, oftenPicks, oftenSays, REACHES, type Alone, type Ends, type EventRead } from '../../../shared/eventform'
import { tip } from '../lib/tips'
import '../styles/series.css'

// An event that comes back, on the deck: which of them a change is for, how often it comes, and the line that offers the
// others what a drag or a key did to one.

/** This one, it and the later ones, or all. */
export function ReachPick({ value, set }: { value: Reach; set: (r: Reach) => void }) {
  return (
    <div className="seg reach-pick" role="radiogroup" aria-label="Which of them this is for">
      {REACHES.map(([r, says]) => <button key={r} type="button" role="radio" aria-checked={value === r} className={value === r ? 'on' : ''} onClick={() => set(r)}>{says}</button>)}
    </div>
  )
}

/** How often it comes and until when. The words are read as they are typed, and said back under them. */
export function OftenFields({ read, often, setOften, settle, ends, setEnds, now, tz, autoFocus = false }: {
  /** The cursor leaves the box: what was read goes into the boxes it is for. */
  settle: () => void; read: EventRead; often: string; setOften: (t: string) => void; ends: Ends; setEnds: (e: Ends) => void; now: number; tz: string; autoFocus?: boolean
}) {
  const start = read.start ?? now
  const says = read.oftenProblem ? `${read.oftenProblem}.` : read.repeat ? `${oftenSays(read, now, tz)}.` : ''
  return (
    <>
      <div className="field cal-often">
        <label className="field-label caps" htmlFor="cal-often">How often</label>
        <input id="cal-often" value={often} onChange={(ev) => setOften(ev.target.value)} onFocus={(ev) => ev.target.select()} onBlur={settle} placeholder="Once" spellCheck={false} autoComplete="off" autoFocus={autoFocus} aria-describedby="cal-often-says" />
        <span id="cal-often-says" className={`when-read ${read.oftenProblem ? 'is-no' : ''}`} role="status">{says}</span>
        {/* While the cursor is in the box: a press on one leaves it there. */}
        <span className="when-quick">
          {oftenPicks(start, tz).map((p) => <button key={p} type="button" tabIndex={-1} onMouseDown={(ev) => ev.preventDefault()} onClick={() => setOften(p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}
          {often.trim() && <button type="button" tabIndex={-1} onMouseDown={(ev) => ev.preventDefault()} onClick={() => setOften('')}>Once</button>}
        </span>
      </div>
      {read.repeat && (
        <div className="field">
          <label className="field-label caps" htmlFor="cal-ends">Ends</label>
          <span className="cal-ends">
            <select id="cal-ends" value={ends.kind} onChange={(ev) => setEnds({ ...ends, kind: ev.target.value as Ends['kind'] })}>
              <option value="never">Never</option>
              <option value="day">On a day</option>
              <option value="times">After so many times</option>
            </select>
            {ends.kind === 'day' && <input type="date" aria-label="The last day it may come" value={ends.day} onChange={(ev) => setEnds({ ...ends, day: ev.target.value })} />}
            {ends.kind === 'times' && <input inputMode="numeric" className="num" aria-label="How many times" placeholder="10" value={ends.times} onChange={(ev) => setEnds({ ...ends, times: ev.target.value.replace(/\D/g, '').slice(0, 3) })} />}
          </span>
        </div>
      )}
    </>
  )
}

/** Only this one was moved, or deleted: the others can have it too. It is there for as long as that is so. */
export function AloneLine({ s, alone, now, also, close }: { s: MayorlyState; alone: Alone; now: number; also: (r: 'later' | 'all') => void; close: () => void }) {
  const says = aloneSays(s, alone, now)
  if (!says) return null
  return (
    <div className="cal-alone" role="status">
      <Repeat size={14} aria-hidden />
      <span className="cal-alone-says">{says}.</span>
      <button type="button" className="icon-btn" aria-label="Leave it at this one" title="Leave it at this one" onClick={close}><X size={12} /></button>
      <span className="cal-alone-acts">
        <button type="button" className="btn ghost small" onClick={() => also('later')} {...tip('cal.later', 'the same for the later ones')}>This and later</button>
        <button type="button" className="btn ghost small" onClick={() => also('all')} {...tip('cal.all', 'the same for all of them')}>All of them</button>
      </span>
    </div>
  )
}
