import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { ArrowLeft } from '@phosphor-icons/react'
import { dayAt, lookBack, span, heldSaid, waitsSaid, type Entry, type Id, type MayorlyState } from '@core/index'
import { actionFor, keyLabel, keymapOpen, keysFor, recordUse } from '../lib/keymap'
import { lettered } from '../lib/letters'
import { tip } from '../lib/tips'
import { current, useNow } from '../store'
import { Done } from './RecordTab'
import { MarkStrip, rowProps, TaskCells, useTaskList } from './TaskList'

// A look back over the week and on to the next (core/record.ts, lookBack), a minute of it: what is late, what has waited
// for a long time, what comes up, and beside them what was cleared. They are rows as in any list of tasks, with all its
// keys, so each is put off, given a day, deleted or started where it stands. One that has been decided about goes from the
// page and the next moves up. Nothing here is to be filled in, and nothing is kept of it.

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
/** So many of each at a time: as they go, the next ones come up. */
const EACH = 8
const RECORD_BACK_KEYS = [
  'list.top', 'list.bottom', 'list.clear', 'list.delete', 'list.rename', 'list.mark',
  'list.due', 'list.often', 'list.wait', 'list.estimate', 'list.level', 'list.twin',
  'list.copy', 'list.link', 'list.file', 'list.moveDown', 'list.moveUp', 'list.later',
  'list.restore', 'list.history', 'list.market',
] as const

export function RecordBack({ s, back, openHistory }: { s: MayorlyState; back: () => void; openHistory: (id?: string) => void }) {
  const now = useNow(5000)
  const tz = s.settings.calendar.tz
  // By the minute: what is late turns with the time, and nothing else here does.
  const at = Math.floor(now / 60_000)
  const look = useMemo(() => lookBack(s, Date.now()), [s, at])
  // Put off or given a day here, it is not put in front of you again among what comes up. Undone, it is back where it was.
  const met = useRef(new Set<Id>()).current
  for (const e of look.late) met.add(e.id)
  for (const w of look.waiting) met.add(w.entry.id)
  const late = look.late.slice(0, EACH)
  const waiting = look.waiting.slice(0, EACH)
  const held = look.held.slice(0, EACH)
  const comes = look.ahead.filter((e) => !met.has(e.id))
  const ahead = comes.slice(0, EACH)
  const list = useTaskList(s, [...late, ...waiting.map((w) => w.entry), ...held, ...ahead].map((e) => e.id), ({ action }) => {
    if (action === 'list.history') openHistory()
    else if (action === 'list.market') back()
    else return false
    return true
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      const st = current()
      const a = st ? actionFor(e, 'shelf', st.settings) : null
      if (a !== 'shelf.back') return
      e.preventDefault()
      recordUse(a)
      back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [back])

  const live = s.desk.block?.entryId ?? null
  const key = (id: string, does: string) => <span><i className="key">{keyLabel(keysFor(id, s.settings)[0] ?? '')}</i> {does}</span>
  let n = 0
  const row = (e: Entry, why?: string) => (
    <li key={e.id} {...rowProps(list, e, now, live === e.id)} data-plain="">
      <TaskCells l={list} e={e} n={++n} now={now} live={live === e.id} />
      {why && <span className="rec-why">{why}</span>}
    </li>
  )
  const part = (title: string, all: number, rows: ReactNode[], none: string) => (
    <section>
      <h3 className="side-title caps">{title} {all > 0 && <span className="mono num dim">{all.toLocaleString()}</span>}</h3>
      {rows.length === 0 ? <p className="dim small">{none}</p> : <ol className="flow-list">{rows}</ol>}
      {all > rows.length && <p className="dim small rec-more">And {(all - rows.length).toLocaleString()} more, which come up as these go.</p>}
    </section>
  )
  const cleared = look.cleared.slice(0, 14)
  const short = (t: number) => (dayAt(t, tz) === dayAt(now, tz) ? 'today' : weekday.format(Date.parse(dayAt(t, tz))))
  return (
    <div className="rec-back" {...lettered(true, 'record-back', RECORD_BACK_KEYS)}>
      <header className="rec-head">
        <button type="button" className="btn ghost" onClick={back} {...tip('shelf.back', 'go back to the record')}><ArrowLeft size={14} /> Back</button>
        <h2>The last seven days, and the next</h2>
        <span className="grow" />
        <div className="hint-row rec-keys">{key('list.later', 'Tomorrow')}{key('list.due', 'Another day')}{key('list.delete', 'Delete')}{key('list.clear', 'Clear')}{key('list.go', 'Start')}{key('list.restore', 'Undo')}</div>
      </header>
      <div className="flow">
        <div className="rec-back-main">
          {part('Late', look.late.length, late.map((e) => row(e)), 'Nothing is late.')}
          {part('Waiting for a long time', look.waiting.length, waiting.map((w) => row(w.entry, waitsSaid(w, now, tz))), 'Nothing has waited for a month.')}
          {look.held.length > 0 && part('Out of the flow until then', look.held.length, held.map((e) => row(e, heldSaid(s, e, now, tz))), '')}
          {part('Coming up', comes.length, ahead.map((e) => row(e)), 'Nothing has a day in the next seven.')}
          <MarkStrip l={list} />
        </div>
        <aside className="flow-side">
          <h3 className="side-title caps">Cleared</h3>
          <p className="rec-sum">{look.cleared.length === 0 ? 'Nothing cleared' : `${look.cleared.length.toLocaleString()} cleared`}{look.focusMs >= 60_000 ? `, ${span(look.focusMs)} on the desk.` : '.'}</p>
          <ol className="rec-done">
            {cleared.map((e) => <Done key={e.id} s={s} e={e} now={now} when={short(e.doneAt!)} on={false} narrow open={() => openHistory(e.id)} />)}
          </ol>
          {look.cleared.length > cleared.length && <p className="dim small">And {(look.cleared.length - cleared.length).toLocaleString()} more, <button type="button" className="rec-link" onClick={() => openHistory()} {...tip('list.history', 'open the history')}>in the history</button>.</p>}
        </aside>
      </div>
    </div>
  )
}
