import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarBlank, CaretLeft, CaretRight, GearSix, Sparkle, Warning, X } from '@phosphor-icons/react'
import { eventsIn, type EventOn } from '@core/calevents'
import { nextLevel, openFlow, tomorrowIn, type Entry, type EntryPatch, type Id, type MayorlyState } from '@core/index'
import { addDays, dayTimeLabel, firstWeekday, hasWork, hoursOn, lengthLabel, MIN, minuteOn, newEventTimes, shortDate, startEntry, type Trouble, troubles, wallMinutes, weekDays, weekStart, type Worked, workedDay } from '../../../shared/daylayout'
import { alsoOthers, type Alone } from '../../../shared/eventform'
import { startOfDayIn } from '../../../shared/windows'
import { bridge } from '../bridge'
import { askCalendar } from '../lib/calendarAsk'
import { hold, holding } from '../lib/count'
import { actionFor, keymapOpen, recordUse } from '../lib/keymap'
import { lettered } from '../lib/letters'
import { useListKeys } from '../lib/listkeys'
import { useEscape } from '../lib/marks'
import { noteOrigin } from '../lib/origin'
import { ArtIcon } from '../lib/Pixel'
import { walkKey } from '../lib/steps'
import { tip } from '../lib/tips'
import { current, dispatch, useNow } from '../store'
import { AskClerk } from './AskClerk'
import { CalEventForm } from './CalEventForm'
import { CalGrid, setWorkDay, type Item, type Named } from './CalGrid'
import { CalPanel, CalRows, whyOf, type RowList, type Shown } from './CalPanel'
import { AloneLine } from './CalSeries'
import { PlanSettings } from './PlanSettings'

// The calendar: a week of the plan. Blocks are what the planner placed (derived, redrawn on every replan), events are
// yours and never move, outside events are busy time from Google, and what is over is what the desk really did. The
// week is walked with j and k and its days with h and l, and every other key of a list acts on what is picked, as
// anywhere: Enter starts it, Space goes into its sheet, d says when it is due. [ and ] turn the week, t comes back to
// now. What the plan could not place, was not asked to, or placed without knowing how long it takes stands in rows
// beside it, which are walked and acted on as the rest.

/** Rows a list beside the week shows before it says how many more. */
const ROWS_SHOWN = 6
const QUARTER = 15 * MIN
const DAY_MS = 24 * 60 * MIN
/** The plan is made again within a few hundred milliseconds of a change. */
const REPLAN_WAIT_MS = 1500

/** What can be shown of the week: the plan's blocks still ahead (one that is over the replan has not caught up with yet), and the events touching it. */
function itemsIn(s: MayorlyState, open: Map<Id, Entry>, from: number, to: number, now: number): Item[] {
  const out: Item[] = []
  const { blocks, external } = s.calendar
  for (const b of blocks) {
    const entry = open.get(b.entryId)
    if (entry && b.end > now && b.end > from && b.start < to) out.push({ kind: 'block', id: b.id, start: b.start, end: b.end, block: b, entry })
  }
  // One that comes back once for each time.
  for (const e of eventsIn(s, from, to)) out.push({ kind: 'event', id: e.id, start: e.start, end: e.end, event: e, entry: (e.entryId && open.get(e.entryId)) || null })
  for (const x of external) if (!x.allDay && x.end > from && x.start < to) out.push({ kind: 'external', id: x.id, start: x.start, end: x.end, external: x })
  return out.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
}

/** What the calendar hears while its plan's settings are up beside it. */
const PLAN_KEYS = ['cal.prevWeek', 'cal.nextWeek', 'cal.today', 'cal.pin', 'cal.new', 'cal.ask', 'cal.room', 'cal.off', 'cal.dayOff', 'cal.longer', 'cal.shorter', 'cal.later', 'cal.all', 'cal.settings', 'list.left', 'list.right', 'list.top', 'list.bottom', 'list.moveUp', 'list.moveDown', 'list.clear', 'list.delete', 'list.rename', 'list.cues', 'list.due', 'list.often', 'list.estimate', 'list.rush', 'list.level', 'list.later', 'list.restore']

export function CalendarTab({ s }: { s: MayorlyState }) {
  const now = useNow(30_000)
  const cal = s.calendar
  const tz = s.settings.calendar.tz
  const today = startOfDayIn(now, tz)
  const first = firstWeekday()
  const [weekOffset, setWeekOffset] = useState(0)
  const start = addDays(weekStart(today, tz, first), weekOffset * 7, tz)
  const days = useMemo(() => weekDays(start, tz), [start, tz])
  const ends = useMemo(() => days.map((d) => addDays(d, 1, tz)), [days, tz])
  // The first time, this is when a Mac asks for Contacts; after that it reads them again if it has been a while.
  useEffect(() => bridge.birthdays?.shown(), [])

  const flow = useMemo(() => openFlow(s), [s.entries])
  const open = useMemo(() => new Map(flow.map((e) => [e.id, e])), [flow])
  const items = useMemo(() => itemsIn(s, open, days[0], ends[6], now), [cal, open, days, ends, now])

  // What was worked, up to now: looked up in the log by the days shown (core/logindex.ts), and the names it goes by.
  const worked = useMemo(() => days.map((d, i) => (d > now ? [] : workedDay(s, d, ends[i], now))), [s.segments, days, ends, now])
  const names = useMemo(() => {
    const on = new Set(worked.flat().map((w) => w.entryId))
    const out = new Map<Id, Named>()
    const put = (e: Entry, gone: boolean) => { if (on.has(e.id)) out.set(e.id, { title: e.title, ledger: s.ledgers.find((l) => l.id === e.ledgerId) ?? null, entry: gone || e.doneAt !== null ? null : e, gone }) }
    if (on.size) {
      for (const e of s.trash) put(e, true)
      for (const e of s.entries) put(e, false)
    }
    return out
  }, [worked, s.entries, s.trash, s.ledgers])
  const nameOf = useCallback((w: Worked): Named => {
    const ledger = s.ledgers.find((l) => l.id === w.ledgerId) ?? null
    return (w.entryId && names.get(w.entryId)) || { title: ledger?.name ?? 'Focus, no entry', ledger, entry: null, gone: false }
  }, [names, s.ledgers])

  // The rows beside the week.
  const { late, waiting } = useMemo(() => troubles(s, now), [cal, s.entries, s.settings.calendar, now])
  // horizonEnd is the midnight that starts the day after the last planned day; the last day is what the eye wants.
  const lastDay = cal.horizonEnd ? shortDate(startOfDayIn(cal.horizonEnd - 1, tz), tz) : null
  const [all, setAll] = useState<string[]>([])
  const lists = useMemo(() => {
    const list = (id: string, title: string, rows: { entry: Entry; says: string }[], rest: Partial<RowList> = {}): RowList => {
      const shown = all.includes(id) ? rows : rows.slice(0, ROWS_SHOWN)
      return { id, title, more: rows.length - shown.length, rows: shown.map((r) => ({ ...r, id: `${id}:${r.entry.id}` })), ...rest }
    }
    const why = (t: Trouble, isLate: boolean) => ({ entry: t.entry, says: `${whyOf(t, isLate, tz)}.` })
    const firstOf = (id: Id) => cal.blocks.find((b) => b.entryId === id && b.end > now)
    const guessed = flow.filter((e) => !e.estimateMin && !e.offCalendar && firstOf(e.id))
    return [
      list('late', 'Past due', late.map((t) => why(t, true)), { warn: true }),
      list('waiting', 'Waiting past the plan', waiting.map((t) => why(t, false)), { help: `The plan ends ${lastDay ?? 'today'}. A longer one, in the plan's settings, reaches further.` }),
      list('guess', 'Planned without an estimate', guessed.map((e) => ({ entry: e, says: `${dayTimeLabel(firstOf(e.id)!.start, tz)}, at the default length.` }))),
      list('off', 'Off the calendar', flow.filter((e) => e.offCalendar).map((e) => ({ entry: e, says: e.due != null ? `Due ${dayTimeLabel(e.due, tz)}.` : '' }))),
    ].filter((l) => l.rows.length)
  }, [late, waiting, flow, cal.blocks, all, tz, lastDay, now])

  const [adding, setAdding] = useState(false)
  const [panel, setPanel] = useState(false)
  const [editing, setEditing] = useState<false | 'often' | 'edit'>(false)
  const [naming, setNaming] = useState(0)
  const [look, setLook] = useState<Worked | null>(null)
  const [dayOn, setDayOn] = useState<number | null>(null)
  const [jump, setJump] = useState(0)
  // A key that goes into the sheet, once the sheet is there.
  const [into, setInto] = useState<{ box: string } | null>(null)
  // The keys are on the sheet beside the week, by the letters on its fields, and not the calendar's.
  const [inside, setInside] = useState(false)
  // One of the calendar's own keys (d, E, D, r) is putting the cursor in a box: left again, the keys are the calendar's.
  const own = useRef(false)
  // What a drag or a key did to one of a series, for as long as the others can have it too.
  const [alone, setAlone] = useState<Alone | null>(null)
  // A day h or l went to, once its week is: what is nearest there is picked.
  const [toDay, setToDay] = useState<{ day: number; min: number } | null>(null)

  const itemAt = (id: string | null) => items.find((i) => i.id === id) ?? null
  const rowAt = (id: string | null) => lists.flatMap((l) => l.rows).find((r) => r.id === id) ?? null
  const entryAt = (id: string | null): Entry | null => {
    const it = itemAt(id)
    return it ? (it.kind === 'external' ? null : it.entry) : rowAt(id)?.entry ?? null
  }
  const ids = [...new Set(items.map((i) => i.id)), ...lists.flatMap((l) => [...l.rows.map((r) => r.id), ...(l.more ? [`more:${l.id}`] : [])])]

  const begin = (e: Entry) => {
    const a = startEntry(s, e.id)
    if (a) dispatch(a)
  }
  const clear = (e: Entry, from: string | null) => {
    noteOrigin(from ? document.querySelector(`[data-row="${CSS.escape(from)}"]`) : null)
    dispatch({ type: 'entry/complete', id: e.id })
  }
  // One of a series is changed and deleted alone, and the line beside the week offers the others the same.
  const change = (e: EventOn, patch: { start?: number; end?: number }) => {
    dispatch({ type: 'calendar/event-update', id: e.id, patch })
    setAlone(e.series ? { id: e.id, did: 'moved' } : null)
  }
  const remove = (e: EventOn) => {
    dispatch({ type: 'calendar/event-delete', id: e.id })
    setAlone(e.series ? { id: e.id, did: 'deleted' } : null)
  }
  const also = (reach: 'later' | 'all') => {
    const a = alone && alsoOthers(s, alone, reach)
    if (!a) return
    dispatch(a)
    setAlone(null)
  }
  const pin = (it: Item | null) => {
    if (it?.kind === 'block') dispatch({ type: 'calendar/pin', blockId: it.block.id })
    // One of a series that holds a task's time gives that back, and is as the others are.
    else if (it?.kind === 'event' && it.event.entryId) dispatch({ type: 'calendar/event-delete', id: it.event.id, bare: true })
  }
  const off = (e: Entry | null) => { if (e) dispatch({ type: 'entry/update', id: e.id, patch: { offCalendar: !e.offCalendar } }) }
  /** A quarter of an hour later or earlier, on the quarter; a block so moved is a pin there, as one that was dragged. */
  const nudge = (it: Item | null, dir: 1 | -1): boolean => {
    if (!it || it.kind === 'external') return false
    const at = (dir > 0 ? Math.floor(it.start / QUARTER) + 1 : Math.ceil(it.start / QUARTER) - 1) * QUARTER
    const to = { start: at, end: at + it.end - it.start }
    if (it.kind === 'block') dispatch({ type: 'calendar/pin', blockId: it.block.id, ...to })
    else change(it.event, to)
    return true
  }
  /** A quarter of an hour longer or shorter, as its foot dragged down or up; an event or a pin alone, a quarter hour at least. */
  const stretch = (it: Item | null, dir: 1 | -1) => {
    const end = it && it.end + dir * QUARTER
    if (it?.kind === 'event' && end! - it.start >= QUARTER) change(it.event, { end: end! })
  }
  const goInto = (box: string) => {
    setPanel(false)
    setAdding(false)
    own.current = true
    setInto({ box })
  }

  const { sel, setSel } = useListKeys(ids, ({ action, id }) => {
    if (action === 'list.restore') { void bridge.undo(); return true }
    if (id?.startsWith('more:')) {
      if (action !== 'list.go' && action !== 'list.cues') return false
      showAll(id.slice(5))
      return true
    }
    const [it, e] = [itemAt(id), entryAt(id) ?? (look && nameOf(look).entry)]
    const patch = (p: EntryPatch) => { if (e) dispatch({ type: 'entry/update', id: e.id, patch: p }); return !!e }
    switch (action) {
      case 'list.go': if (e) begin(e); return true
      case 'list.clear': if (e) clear(e, id); return true
      case 'list.delete':
        if (it?.kind === 'event') remove(it.event)
        else if (row) dispatch({ type: 'entry/delete', id: row.entry.id })
        return true
      case 'list.rename':
        if (it?.kind === 'event') edit()
        else if (e) { setPanel(false); setAdding(false); own.current = true; setNaming((n) => n + 1) }
        else return false
        return true
      case 'list.cues':
        if (e) { setPanel(false); setAdding(false); setInside((on) => !on) }
        else if (it?.kind === 'event') edit()
        else return false
        return true
      case 'list.due': if (e) goInto('[aria-label="Due"]'); return !!e
      case 'list.often':
        if (e) goInto('[aria-label="How often it comes back"]')
        else if (it?.kind === 'event') edit(true)
        else return false
        return true
      case 'list.estimate': if (e) goInto('[aria-label="Estimate in minutes"]'); return !!e
      case 'list.rush': return patch({ rush: !e?.rush })
      case 'list.level': return patch({ level: nextLevel(e?.level) })
      case 'list.later': if (e) dispatch({ type: 'entry/batch', ids: [e.id], to: { day: tomorrowIn(Date.now(), tz) } }); return !!e
      case 'list.moveDown': return nudge(it, 1)
      case 'list.moveUp': return nudge(it, -1)
      default: return false
    }
  })
  const write = () => {
    setPanel(false)
    setEditing(false)
    setAdding(true)
  }
  const edit = (often = false) => {
    setPanel(false)
    setAdding(false)
    setEditing(often ? 'often' : 'edit')
  }
  const showAll = (list: string) => {
    setAll((a) => [...a, list])
    const next = lists.find((l) => l.id === list)?.rows
    // On from the last one that showed.
    if (next?.length) setSel(next[next.length - 1].id)
  }

  const picked = itemAt(sel)
  const row = rowAt(sel)
  /** The day the keys are on: where what is picked begins, else the one gone to, else today. */
  const day = (() => {
    if (picked) return days.find((_, i) => picked.start < ends[i]) ?? days[0]
    if (dayOn !== null && days.includes(dayOn)) return dayOn
    return days.includes(today) ? today : days[0]
  })()

  /** A box still being typed in is done with before what it stands in goes: one taken off the page keeps nothing. */
  const settle = () => { const el = document.activeElement; if (el instanceof HTMLElement && el.closest('.cal-side')) el.blur() }
  const pick = (id: string | null) => {
    settle()
    setLook(null)
    if (id !== alone?.id) setAlone(null)
    // A new event half written keeps what was typed (lib/useDraft.ts): n is back in it.
    if (id) setAdding(false)
    setSel(id)
  }
  useEffect(() => {
    setEditing(false)
    setInside(false)
    if (sel) setLook(null)
  }, [sel])
  useEscape(inside, () => setInside(false))
  useEscape(panel, () => setPanel(false))

  // One of a series that all the others follow to another day has another id then: it is the one at that time.
  const like = (e: EventOn) => items.find((i) => i.kind === 'event' && i.event.series && i.start === e.start && i.event.title === e.title)?.id
  // An entry whose block goes because of what was just done to it (pinned, unpinned, taken off the calendar) stays picked
  // where it is now, so the same key takes it back. The plan may be a moment behind, so for that long it is waited for,
  // unless something else was picked meanwhile. For the rest the list's own rule holds: the next in line.
  const last = useRef<{ entry: Id | null; item: boolean; event?: EventOn }>({ entry: null, item: false })
  const waits = useRef<{ entry: Id; until: number; on: string | null } | null>(null)
  const key = ids.join('\u0000')
  useEffect(() => {
    const placeOf = (entry: Id) => ids.find((x) => entryAt(x)?.id === entry)
    if (sel && !ids.includes(sel)) {
      const { entry, item, event } = last.current
      const to = entry ? placeOf(entry) : event && like(event)
      if (to) setSel(to)
      else waits.current = entry && item ? { entry, until: Date.now() + REPLAN_WAIT_MS, on: null } : null
      return
    }
    const w = waits.current
    if (w) {
      w.on ??= sel
      const to = w.on === sel && Date.now() < w.until ? placeOf(w.entry) : null
      if (to || w.on !== sel) waits.current = null
      if (to) return setSel(to)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sel])
  useEffect(() => {
    const it = itemAt(sel)
    if (sel && ids.includes(sel)) last.current = { entry: entryAt(sel)?.id ?? null, item: !!it, ...(it?.kind === 'event' && it.event.series ? { event: it.event } : {}) }
  })

  useEffect(() => {
    if (!into) return
    const el = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`.cal-panel .row-sheet ${into.box}`)
    el?.focus()
    own.current = false
    if (el instanceof HTMLInputElement) el.select()
    setInto(null)
  }, [into])

  useEffect(() => {
    if (!toDay) return
    const i = days.indexOf(toDay.day)
    if (i < 0) return
    const away = (it: Item) => Math.abs(minuteOn(it.start, days[i], ends[i], tz) - toDay.min)
    const there = items.filter((it) => it.end > days[i] && it.start < ends[i]).sort((a, b) => away(a) - away(b))
    setDayOn(toDay.day)
    pick(there[0]?.id ?? null)
    setToDay(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toDay, days])

  /** What is picked in one week is let go of as another shows; a row beside it stays. */
  const letGo = () => {
    setDayOn(null)
    setLook(null)
    setAlone(null)
    if (picked) pick(null)
  }
  const turn = (n: number) => {
    letGo()
    setWeekOffset((w) => w + n)
  }
  const back = () => {
    if (weekOffset) letGo()
    else setLook(null)
    setDayOn(null)
    setWeekOffset(0)
    setJump((n) => n + 1)
  }
  // So many days from the one a held key began at.
  const dayFrom = useRef(day)
  const goDay = (n: number) => {
    const to = addDays(dayFrom.current, n, tz)
    const weeks = Math.floor(Math.round((to - days[0]) / DAY_MS) / 7)
    if (weeks) setWeekOffset((w) => w + weeks)
    setToDay({ day: to, min: wallMinutes(picked?.start ?? now, tz) })
  }
  const askForRoom = () => { if (late.length) askCalendar(`Find room before the due for ${late.map((t) => `"${t.entry.title}"`).join(' and ')}`) }

  // The calendar's own keys. They are heard on the window like every other tab's, by one listener that stays: the page is
  // drawn again between two listeners of one press, and one put there meanwhile would not hear it.
  const onKey = useRef<(e: KeyboardEvent, none: boolean) => void>(() => {})
  onKey.current = (e, none) => {
    if (keymapOpen()) return
    const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')
    const st = current()
    if (typing || e.altKey || e.ctrlKey || e.metaKey || !st) return
    const list = actionFor(e, 'list', st.settings)
    // The first step into the week is to what is on now, or next.
    if ((list === 'list.down' || list === 'list.up') && none) {
      const at = items.find((i) => i.start >= day && (day < today || i.end > now)) ?? items.find((i) => i.end > now)
      if (!at) return
      pick(at.id)
      // And a number is so many from there.
      const held = holding()
      if (held) hold({ ...held, from: ids.indexOf(at.id) })
      return
    }
    // From a row beside the week the first step is onto the day itself.
    const step = list === 'list.left' || list === 'list.right' ? list : null
    if (step && !e.repeat) dayFrom.current = row ? addDays(day, step === 'list.right' ? -1 : 1, tz) : day
    if (walkKey(e, step, { of: 'days', at: step && !e.repeat ? 0 : Math.round((day - dayFrom.current) / DAY_MS), go: goDay, reach: (from, dir, by) => from + (dir === 'right' ? by : -by) })) {
      e.preventDefault()
      return recordUse(list ?? 'list.count')
    }
    const a = actionFor(e, 'cal', st.settings)
    if (a === 'cal.prevWeek') turn(-1)
    else if (a === 'cal.nextWeek') turn(1)
    else if (a === 'cal.today') back()
    else if (a === 'cal.pin') pin(picked)
    else if (a === 'cal.new') write()
    else if (a === 'cal.ask') document.getElementById('cal-ask')?.focus()
    else if (a === 'cal.room') askForRoom()
    else if (a === 'cal.settings') setPanel((p) => !p)
    else if (a === 'cal.off') off(entryAt(sel))
    else if (a === 'cal.longer') stretch(picked, 1)
    else if (a === 'cal.shorter') stretch(picked, -1)
    else if (a === 'cal.later') also('later')
    else if (a === 'cal.all') also('all')
    else if (a === 'cal.dayOff') {
      const h = hoursOn(s, day, tz)
      if (h.scheduled || hasWork(s)) setWorkDay(day, tz, h.scheduled && !h.off)
    } else return
    e.preventDefault()
    recordUse(a)
  }
  const picks = useRef(sel)
  picks.current = sel
  useEffect(() => {
    // Whether anything was picked before the list's own keys heard this press.
    let none = false
    const before = () => { none = picks.current === null }
    const hear = (e: KeyboardEvent) => onKey.current(e, none)
    window.addEventListener('keydown', before, true)
    window.addEventListener('keydown', hear)
    return () => {
      window.removeEventListener('keydown', before, true)
      window.removeEventListener('keydown', hear)
    }
  }, [])

  const shown: Shown | null = look ? { kind: 'worked', worked: look, named: nameOf(look) } : picked ? { kind: 'item', item: picked } : row ? { kind: 'entry', entry: row.entry, says: row.says } : null
  const { horizonDays, mode } = s.settings.calendar
  const reach = horizonDays === 1 ? 'this day' : horizonDays === 2 ? 'a day ahead' : horizonDays === 7 ? 'the week ahead' : horizonDays === 14 ? 'two weeks' : `${horizonDays} days, including today,`
  const form = !panel && (adding || (editing && picked?.kind === 'event'))
  const leaveForm = () => { setAdding(false); setEditing(false) }

  return (
    <div className={`cal ${panel ? 'wide-side' : ''}`}>
      <div className="cal-main">
        <header className="cal-head">
          <button type="button" className="icon-btn" aria-label="Previous week" onClick={() => turn(-1)} {...tip('cal.prevWeek', 'the week before')}><CaretLeft size={16} /></button>
          <h2 className="cal-week">{shortDate(days[0], tz)} to {shortDate(days[6], tz)}</h2>
          <button type="button" className="icon-btn" aria-label="Next week" onClick={() => turn(1)} {...tip('cal.nextWeek', 'the week after')}><CaretRight size={16} /></button>
          <button type="button" className="btn ghost" onClick={back} {...tip('cal.today', weekOffset ? 'back to this week' : 'back to now')}>{weekOffset ? 'Today' : 'Now'}</button>
          <button type="button" className="btn ghost" onClick={write} {...tip('cal.new', 'a new event of your own')}>New event</button>
          <button type="button" className={`icon-btn ${panel ? 'on' : ''}`} aria-label="Plan settings" aria-pressed={panel} title="Plan settings: blocked hours, your hours, sessions" onClick={() => setPanel((p) => !p)} {...tip('cal.settings', "the plan's settings: work, your hours, sessions")}><GearSix size={16} /></button>
          <span className="cal-planned dim">
            {lastDay ? `Planned to ${lastDay}` : 'Not planned yet'}
            {!tz && '  (no zone yet; it is set on the first launch)'}
          </span>
        </header>
        {late.length > 0 && (
          <p className="cal-overflow" role="status">
            <Warning size={14} weight="fill" />
            <span className="cal-overflow-n">{late.length === 1 ? 'One entry needs attention' : `${late.length} entries need attention`}</span>
            <span className="cal-overflow-text">{late.map((t) => `${t.entry.title} (${lengthLabel(t.minutes * MIN)} ${t.kind === 'past-due' ? 'past its due' : 'cannot fit before its due'})`).join(', ')}</span>
            <button type="button" className="btn ghost small" onClick={askForRoom} {...tip('cal.room', 'have the clerk find room for what is late')}><ArtIcon id="icon.clerk" size={12} fallback={<Sparkle size={12} />} /> Ask the clerk</button>
          </p>
        )}
        <CalGrid
          s={s} now={now} days={days} ends={ends} today={today} items={items} worked={worked} nameOf={nameOf} sel={sel} look={look?.id ?? null} day={day} jump={jump} pick={pick}
          lookAt={(w) => { pick(null); setLook(w) }}
          onDay={(d) => { pick(null); setDayOn(d) }}
          moved={change}
        />
      </div>
      <aside className="cal-side">
        {alone && !form && <AloneLine s={s} alone={alone} now={now} also={also} close={() => setAlone(null)} />}
        <div className="cal-panel">
          {panel ? (
            <section className="cal-sel" {...lettered(true, 'plan', PLAN_KEYS)}>
              <div className="cal-settings-head">
                <h3 className="side-title caps">Plan settings</h3>
                <button type="button" className="icon-btn" aria-label="Close plan settings" onClick={() => setPanel(false)} {...tip('cal.settings', "close the plan's settings")}><X size={14} /></button>
              </div>
              <PlanSettings s={s} />
            </section>
          ) : form && adding ? (
            <CalEventForm key="new" at={newEventTimes(day, now, tz, s)} tz={tz} done={leaveForm} />
          ) : form && picked?.kind === 'event' ? (
            <CalEventForm key={`${picked.id}:${editing}`} event={picked.event} at={picked.event} tz={tz} often={editing === 'often'} done={leaveForm} />
          ) : shown ? (
            <CalPanel
              s={s} shown={shown} late={late} tz={tz} naming={naming} named={() => setNaming(0)} inside={inside} enter={() => { if (!own.current) setInside(true); own.current = false }}
              acts={{ start: begin, clear: (e) => clear(e, sel), pin: () => pin(picked), off: () => off(entryAt(sel)), edit: () => edit(), remove: () => { if (picked?.kind === 'event') remove(picked.event) } }}
            />
          ) : (
            <section className="cal-sel">
              <h3 className="side-title caps">The plan</h3>
              <p className="field-help">The clerk keeps {reach} filled with every open entry, {mode === 'rotate' ? 'one ledger after another' : 'earliest due first'}, from now. Your own events are never moved. What lies behind now is what you worked.</p>
              <p className="field-help">j and k walk the week, h and l its days. Enter starts what you are on, Space goes into it, with a letter on each of its fields, p pins it where it is, J and K move it by a quarter hour, and &lt; and &gt; make an event shorter or longer. Or drag it: a block is pinned where you drop it, an event moves, and its bottom edge resizes it. What you move or edit stays put.</p>
              {flow.length === 0 && <p className="dim cal-empty"><CalendarBlank size={16} /> Nothing to plan. Capture an entry and it is placed from now; ~45 gives it a length.</p>}
            </section>
          )}
        </div>
        {/* A form has the room of both, so its Save is on the screen. */}
        {!form && <CalRows s={s} lists={lists} sel={sel} pick={pick} acts={{ start: begin, off }} more={showAll} />}
        <AskClerk />
      </aside>
    </div>
  )
}
