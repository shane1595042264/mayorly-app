import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowCounterClockwise, Cake, Lock, PushPin, Repeat, Sparkle, Warning, X } from '@phosphor-icons/react'
import { birthdayIndex, birthdaysOn, span, type CalBlock, type Entry, type ExternalEvent, type Ledger, type MayorlyState } from '@core/index'
import { comesText, type EventOn } from '@core/calevents'
import { dayAt } from '@core/when'
import {
  dateOf, DAY, DAY_MIN, hourLabel, hoursOn, layoutDay, MIN, minuteOn, openingMinute, rangeLabel, shortDate, timeLabel, timeOn, wallMinutes, weekdayShort, workedMs, type Placed, type Worked,
} from '../../../shared/daylayout'
import { dayKey } from '../../../shared/windows'
import { ArtIcon } from '../lib/Pixel'
import { ledgerVars } from '../lib/themes'
import { tip } from '../lib/tips'
import { dispatch } from '../store'

// The week's grid: all 24 hours of seven days, opened where the day's things are, its heads staying as it scrolls. What
// overlaps stands side by side by the phone's own rule (layoutDay in shared/daylayout.ts), and everything sits by the
// wall clock of the calendar's zone, so the lines, the things on them and the line for now agree on the days the clocks
// change too. A block dragged to another time becomes a pin there; an event drags whole, or by its foot to resize it.
// Under them, quiet, lies what was really worked, up to now.

const SNAP_MIN = 15
/** A press that moves less than this is a click. */
const DRAG_PX = 4
/** Tall enough that a half-hour block holds a readable line. */
const HOUR_PX = 60
const px = (minutes: number) => (minutes / 60) * HOUR_PX
/** A short block shows its title on one line; below this it is a bar with the title on hover. */
const ONE_LINE_PX = 38
const BAR_PX = 13
/** Under this its icon stands beside its title, not below it. */
const TWO_LINES_PX = 50
/** A stretch of work this tall has room for its name. */
const NAMED_PX = 16
/** A thing carried this near the top or the foot of what shows takes the view along. */
const EDGE_PX = 26
/** Birthdays a day's head names; more than this shows one fewer and how many more. */
const BIRTHDAYS_SHOWN = 3

export type Item =
  | { kind: 'block'; id: string; start: number; end: number; block: CalBlock; entry: Entry }
  | { kind: 'event'; id: string; start: number; end: number; event: EventOn; entry: Entry | null }
  | { kind: 'external'; id: string; start: number; end: number; external: ExternalEvent }

/** What a stretch of work was on, as it is called now. */
export interface Named { title: string; ledger: Ledger | null; entry: Entry | null; gone: boolean }

interface Drag {
  item: Item
  mode: 'move' | 'resize'
  /** Minutes from its start to where it is held. */
  grab: number
  x0: number
  y0: number
  x: number
  y: number
  moved: boolean
  /** Where it would land now. The pointer may let go before a render has caught up with its last move. */
  to: { start: number; end: number } | null
}

export function CalGrid({ s, now, days, ends, today, items, worked, nameOf, sel, look, day, jump, pick, lookAt, onDay, moved }: {
  s: MayorlyState
  now: number
  /** The seven midnights, and the one after each: a day the clocks change has 23 hours, or 25. */
  days: number[]
  ends: number[]
  today: number
  items: Item[]
  worked: Worked[][]
  nameOf: (w: Worked) => Named
  sel: string | null
  /** The stretch of work picked. */
  look: string | null
  /** The day the keys are on. */
  day: number
  /** Another number brings the view back to where it opens. */
  jump: number
  pick: (id: string) => void
  lookAt: (w: Worked) => void
  onDay: (day: number) => void
  /** An event was dragged there. */
  moved: (e: EventOn, to: { start: number; end: number }) => void
}) {
  const cal = s.calendar
  const tz = s.settings.calendar.tz
  const box = useRef<HTMLDivElement>(null)
  const corner = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const placed = useMemo(() => days.map((d, i) => layoutDay(items.filter((it) => it.end > d && it.start < ends[i]), d, ends[i], tz)), [items, days, ends, tz])
  const hours = days.map((d) => hoursOn(s, d, tz))
  const ribbon = cal.external.filter((x) => x.allDay && x.end > days[0] && x.start < ends[6])
  // Birthdays from Contacts on a Mac or an iPhone (core/birthdays.ts), every device's, each person once.
  const births = useMemo(() => birthdayIndex(s.birthdays), [s.birthdays])

  // Opened at now, or on another week where the most of its things show at once.
  useLayoutEffect(() => {
    const el = box.current
    if (!el || !corner.current) return
    const room = ((el.clientHeight - corner.current.offsetHeight) / HOUR_PX) * 60
    // A little before the hour, so its label is whole.
    el.scrollTop = -10 + px(openingMinute(placed.flat(), hours.flatMap((h) => [...h.yours, ...h.work]), days.includes(today) ? wallMinutes(now, tz) : null, Math.max(60, room)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0], jump])

  // The keys bring what they pick into view under the heads, which are as tall as their birthdays.
  useLayoutEffect(() => {
    const [el, head] = [box.current, corner.current]
    if (!el || !head) return
    const fit = () => { el.style.scrollPaddingTop = `${head.offsetHeight}px` }
    fit()
    const seen = new ResizeObserver(fit)
    seen.observe(head)
    return () => seen.disconnect()
  }, [])

  // Dragging. The pointer is captured by the item; the grid reads the moves. The column under the pointer and the
  // minute within it, snapped to the quarter hour, give the new times. The columns are measured at each move, since the
  // view scrolls under a thing carried to its edge.
  const dragRef = useRef<Drag | null>(null)
  const [drag, setDrag] = useState<{ id: string; kind: 'block' | 'event'; start: number; end: number } | null>(null)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const under = (x: number, y: number): { i: number; min: number } | null => {
    const cols = Array.from(grid.current?.querySelectorAll<HTMLElement>('.cal-day') ?? [], (el) => el.getBoundingClientRect())
    if (!cols.length) return null
    const at = cols.findIndex((r) => x >= r.left && x < r.right)
    const i = at >= 0 ? at : x < cols[0].left ? 0 : cols.length - 1
    return { i, min: ((y - cols[i].top) / cols[i].height) * DAY_MIN }
  }
  const snap = (min: number) => Math.round(min / SNAP_MIN) * SNAP_MIN
  const carry = (d: Drag) => {
    const at = under(d.x, d.y)
    if (!at) return
    const { item } = d
    let { start, end } = item
    if (d.mode === 'move') {
      start = timeOn(days[at.i], snap(at.min - d.grab), tz, item.start)
      end = start + (item.end - item.start)
    } else end = Math.max(start + SNAP_MIN * MIN, timeOn(days[at.i], snap(at.min), tz, item.end))
    d.to = { start, end }
    setDrag({ id: item.id, kind: item.kind as 'block' | 'event', start, end })
  }
  /** While something is carried at the edge, the day goes on under it. */
  const follow = () => {
    const [d, el] = [dragRef.current, box.current]
    if (!d?.moved || !el || !corner.current) return
    const top = corner.current.getBoundingClientRect().bottom + EDGE_PX
    const foot = el.getBoundingClientRect().bottom - EDGE_PX
    const by = d.y < top ? d.y - top : d.y > foot ? d.y - foot : 0
    if (by) {
      el.scrollTop += Math.max(-14, Math.min(14, by / 3))
      carry(d)
    }
    frame.current = requestAnimationFrame(follow)
  }
  const grabItem = (e: ReactPointerEvent, it: Item, mode: 'move' | 'resize') => {
    if (e.button !== 0) return
    pick(it.id)
    if (it.kind === 'external') return
    const at = under(e.clientX, e.clientY)
    // From where it begins, which may be the evening before.
    const top = at && (it.start < days[at.i] ? wallMinutes(it.start, tz) - DAY_MIN : wallMinutes(it.start, tz))
    dragRef.current = { item: it, mode, grab: at === null || top === null ? 0 : at.min - top, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, moved: false, to: null }
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // A pointer the browser no longer tracks: the grid still reads the moves that bubble.
    }
    e.stopPropagation()
  }
  const onMove = (e: ReactPointerEvent) => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_PX) return
    if (!d.moved) frame.current = requestAnimationFrame(follow)
    Object.assign(d, { x: e.clientX, y: e.clientY, moved: true })
    carry(d)
  }
  const onUp = () => {
    const d = dragRef.current
    dragRef.current = null
    cancelAnimationFrame(frame.current)
    if (!d) return
    const { item, to } = d
    if (to && (to.start !== item.start || to.end !== item.end)) {
      if (item.kind === 'block') dispatch({ type: 'calendar/pin', blockId: item.block.id, ...to })
      else if (item.kind === 'event') moved(item.event, to)
    }
    setDrag(null)
  }

  return (
    <div className="cal-scroll" ref={box}>
      <div className={`cal-grid ${drag ? 'is-dragging' : ''}`} ref={grid} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ ['--hour' as string]: `${HOUR_PX}px` }}>
        <div className="cal-corner" ref={corner} />
        {days.map((d, i) => {
          const { y, m, d: date } = dateOf(d, tz)
          const names = birthdaysOn(births, y, m, date)
          const shown = names.length > BIRTHDAYS_SHOWN ? names.slice(0, BIRTHDAYS_SHOWN - 1) : names
          const more = names.slice(shown.length)
          const done = workedMs(worked[i], d, ends[i])
          return (
            <div key={d} className={`cal-dayhead ${d === today ? 'today' : ''} ${d < today ? 'past' : ''} ${d === day ? 'is-on' : ''}`} onClick={() => onDay(d)}>
              <span className="caps">{weekdayShort(d, tz)}</span>
              <span className="mono num">{shortDate(d, tz)}</span>
              {done >= MIN && <span className="cal-done mono num" title={`${span(done)} of focus this day`}>{span(done)}</span>}
              {shown.map((n) => (
                <span key={n} className="cal-allday cal-birthday" title={`${n}'s birthday`}><Cake size={10} weight="fill" aria-hidden /><span>{n}</span></span>
              ))}
              {more.length > 0 && <span className="cal-allday cal-birthday" title={`Birthdays: ${more.join(', ')}`}><Cake size={10} weight="fill" aria-hidden /><span>{more.length} more</span></span>}
              {ribbon.filter((x) => x.end > d && x.start < ends[i]).map((x) => (
                <span key={x.id} className="cal-allday" title={x.title}>{x.title}</span>
              ))}
              {hours[i].scheduled && hours[i].off && (
                <button type="button" className="cal-workoff" title="Put work back on this day" onClick={() => setWorkDay(d, tz, false)} {...tip('cal.dayOff', 'work back on the day you are on; h and l pick the day')}>
                  <ArrowCounterClockwise size={10} /> {hours[i].holiday ?? 'No work'}
                </button>
              )}
            </div>
          )
        })}
        <div className="cal-hours">
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="cal-hour mono num" style={{ top: h * HOUR_PX }}>{hourLabel(h)}</span>
          ))}
        </div>
        {days.map((d, i) => (
          <div key={d} className={`cal-day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`}>
            {hours[i].yours.map((h, n) => <div key={n} className="cal-window" style={{ top: px(h.start), height: px(h.end - h.start) }} />)}
            {hours[i].work.map((h, n) => (
              <div key={`w${n}`} className="cal-work" style={{ top: px(h.start), height: px(h.end - h.start) }}>
                {n === 0 && (
                  <button type="button" className="cal-work-tag caps" title="Work. Click for no work this day; only work entries are planned here." onClick={() => setWorkDay(d, tz, true)} {...tip('cal.dayOff', 'no work on the day you are on; h and l pick the day')}>
                    Work <X size={9} />
                  </button>
                )}
              </div>
            ))}
            {layoutDay(worked[i], d, ends[i], tz, 3).map((p) => <WorkedView key={p.item.id} p={p} named={nameOf(p.item)} tz={tz} on={look === p.item.id} pick={() => lookAt(p.item)} />)}
            {drag && drag.end > d && drag.start < ends[i] && (() => {
              const [p] = layoutDay([drag], d, ends[i], tz)
              return (
                <div className={`cal-item cal-ghost ${drag.kind === 'block' ? 'cal-block' : 'cal-event'}`} style={placeOf(p)}>
                  <span className="cal-item-t mono num">{rangeLabel(drag.start, drag.end, tz)}</span>
                  <span className="cal-item-title">{drag.kind === 'block' ? 'Pin here' : 'Move here'}</span>
                </div>
              )
            })()}
            {placed[i].map((p) => <ItemView key={p.item.id} s={s} p={p} tz={tz} on={p.item.id === sel} lifted={drag?.id === p.item.id} grab={grabItem} />)}
            {d === today && <div className="cal-now" style={{ top: px(minuteOn(now, d, ends[i], tz)) }} />}
          </div>
        ))}
      </div>
    </div>
  )
}

export const setWorkDay = (day: number, tz: string, off: boolean) => dispatch({ type: 'calendar/work-day', day: dayKey(day + DAY / 2, tz), off })

/** Where a thing stands on its day. Its true height less a hairline, so neighbours never touch; a floor only so that one of a few minutes can be seen and held. */
const heightOf = (p: Placed<unknown>) => Math.max(4, px(p.bottom - p.top) - 2)
const placeOf = (p: Placed<unknown>): CSSProperties => ({ top: px(p.top), height: heightOf(p), ['--col' as string]: p.col, ['--cols' as string]: p.cols })

function ItemView({ s, p, tz, on, lifted, grab }: { s: MayorlyState; p: Placed<Item>; tz: string; on: boolean; lifted: boolean; grab: (e: ReactPointerEvent, it: Item, mode: 'move' | 'resize') => void }) {
  const it = p.item
  const height = heightOf(p)
  const size = height < BAR_PX ? 'bar' : height < ONE_LINE_PX ? 'compact' : height < TWO_LINES_PX ? 'short' : ''
  const when = rangeLabel(it.start, it.end, tz)
  // Half a day's width has no room for AM and PM, which its line says.
  const at = p.cols > 1 ? timeLabel(it.start, tz).replace(/\s*[ap]\.?m\.?/i, '') : timeLabel(it.start, tz)
  const common = { style: placeOf(p), 'data-row': it.id, onPointerDown: (e: ReactPointerEvent) => grab(e, it, 'move') }
  const look = `${size} ${on ? 'is-selected' : ''} ${lifted ? 'lifted' : ''}`
  if (it.kind === 'block') {
    const { block, entry: e } = it
    const l = s.ledgers.find((x) => x.id === e.ledgerId)
    const live = s.desk.block?.entryId === e.id && s.desk.status !== 'idle'
    return (
      <div {...common} className={`cal-item cal-block ${look} ${block.late ? 'late' : ''} ${live ? 'live' : ''} ${block.assumed ? 'assumed' : ''}`} style={{ ...common.style, ...ledgerVars(l) }} title={`${e.title}, ${when}.${block.assumed ? ' No estimate yet; placed at the default length.' : ''} Drag to pin it elsewhere.`}>
        <span className="cal-item-t mono num">{at}{block.assumed ? ' ~' : ''}</span>
        <span className="cal-item-title">{block.assumed && <span className="cal-assumed-mark">~ </span>}{l && <b className="mono">{l.code} </b>}{e.title}</span>
        {block.of > 1 && <span className="cal-item-n mono num">{block.chunk}/{block.of}</span>}
        {block.late && <Warning size={12} weight="fill" className="cal-item-icon" />}
      </div>
    )
  }
  if (it.kind === 'event') {
    return (
      <div {...common} className={`cal-item cal-event ${look} ${it.event.entryId ? 'pinned' : ''}`} title={`${it.event.title}, ${when}${it.event.series ? `, ${comesText(it.event, dayAt(it.start, tz))}. Drag to move this one` : '. Drag to move it'}, the bottom edge to resize it.`}>
        <span className="cal-item-t mono num">{at}</span>
        <span className="cal-item-title">{it.event.title}</span>
        {it.event.origin === 'clerk' ? <ArtIcon id="icon.clerk" size={12} className="cal-item-icon" fallback={<Sparkle size={12} className="cal-item-icon" />} /> : it.event.entryId ? <PushPin size={12} className="cal-item-icon" /> : it.event.series ? <Repeat size={12} className="cal-item-icon" /> : <Lock size={12} className="cal-item-icon" />}
        <span className="cal-resize" aria-hidden onPointerDown={(e) => grab(e, it, 'resize')} />
      </div>
    )
  }
  const color = s.calendar.feeds.find((f) => f.id === it.external.feedId)?.color
  return (
    <div {...common} style={{ ...common.style, ...(color ? { boxShadow: `inset 3px 0 0 ${color}` } : {}) }} className={`cal-item cal-external ${look} ${it.external.free ? 'free' : ''}`} title={`${it.external.title}, ${when}`}>
      <span className="cal-item-t mono num">{at}</span>
      <span className="cal-item-title">{it.external.title}</span>
    </div>
  )
}

/** A stretch that was worked: its ledger's colour down the day's edge, where an event over it leaves it to be seen. */
function WorkedView({ p, named, tz, on, pick }: { p: Placed<Worked>; named: Named; tz: string; on: boolean; pick: () => void }) {
  const height = Math.max(2, px(p.bottom - p.top) - 1)
  return (
    <div className={`cal-worked ${on ? 'is-on' : ''}`} style={{ ...ledgerVars(named.ledger), top: px(p.top), height }} title={`Worked: ${named.title}, ${rangeLabel(p.item.start, p.item.end, tz)}`} onClick={pick}>
      {height >= NAMED_PX && <span>{named.title}</span>}
    </div>
  )
}
