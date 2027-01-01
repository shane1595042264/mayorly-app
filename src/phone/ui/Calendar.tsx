import { web } from '../platform'
import { android } from '../android'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion, type PanInfo, type Variants } from 'motion/react'
import { ArrowCounterClockwise, Cake, NotePencil, PencilSimple, Play, Plus, PushPin, PushPinSlash, Repeat, SlidersHorizontal, Sparkle, SunHorizon, Trash, Warning, X } from '@phosphor-icons/react'
import { birthdayIndex, openFlow, span, usualTimesSaid, type BirthdayIndex, type Entry, type HoursWindow, type Ledger, type LedgerTheme, type MayorlyState, type PlanMode, type WeekBegins, type WorkSchedule } from '@core/index'
import { comesBack, comesText, eventAt, type EventOn, type Reach } from '@core/calevents'
import { dayAt } from '@core/when'
import { sameValue } from '@core/same'
import { boxesOf, eventPatch, eventsUndo, oftenBoxes, oftenPicks, oftenSays, readEvent, REACHES, type Ends } from '../../shared/eventform'
import { dayKey, startOfDayIn } from '../../shared/windows'
import { isEnter } from '../../shared/ime'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { ArtIcon } from '../../renderer/src/lib/Pixel'
import { act, current, useMayorly, useNow } from '../store'
import { textScale, useTextSize } from '../textsize'
import { announce, tap } from '../feel'
import { showToast } from '../toast'
import { visitPage } from '../pages'
import { openTask, putOff } from '../taskacts'
import { isPutOff } from '../tasks'
import { sfx } from '../../renderer/src/lib/sfx'
import { calendarShown } from '../dates'
import { Seg, nudge, pulse, reduced, SettingRow, Sheet, Stepper, Toggle, useArm, useLast, useWhileUp } from './parts'
import {
  addDays, allDayOn, atMinutes, birthdaysFor, BLOCKED_HELP, blockedWords, bothAt, dateOf, DAY, DAY_MIN, dayTimeLabel, eventKind, eventProblem, fromFields, hasWork, hhmm, hourLabel, hoursOn,
  itemsOn, layoutDay, lengthLabel, longDate, midDate, MIN, minuteOn, minutesOf, monthDay, monthTitle, nearDay, newEventTimes, openingMinute, rangeLabel, runningOn, shortDate,
  startEntry, timeLabel, toFields, troubles, wallMinutes, weekdayLetter, weekdayName, wallTimeLabel, weekdayNames, firstWeekday, weekDays, weekStart, whenLabel, workedDay, workedMs, workedOn, WORK_TASKS, WORK_TASKS_HELP, zoneAt, zoneName,
  type CalItem, type Placed, type Trouble, type Worked,
} from '../calendar'
import '../series.css'
import '../worked.css'

// The calendar, one day at a time under a strip of its week: the plan's blocks in their ledgers'
// colours, your events, the outside calendars' busy time, and the day's birthdays and all-day
// events at its head. Swipe the day or the week; tap a block to start it or pin it, an event to
// change it, an empty hour to add one there. The plan is the computers' own: the phone makes the
// same one from the same settings (engine.ts replans every minute), so what shows here is what
// the Mac and the PC show.

/** Pixels in an hour of the timeline: a half-hour session holds its title and its times, a quarter hour its title. */
const HOUR = 90
/** An hour and a minute as they are drawn: taller where somebody made the words bigger, so they hold as much. */
const hourPx = () => HOUR * textScale()
const minutePx = () => hourPx() / 60
/** A swipe this far, or this fast, turns the day or the week. */
const SWIPE_PX = 56
const SWIPE_V = 420
/** A tap this soon after a swipe ended is the swipe's own release, not a tap. */
const AFTER_SWIPE_MS = 400
const HOURS = Array.from({ length: 24 }, (_, h) => h)
/** Birthdays the day's head names; past this, one fewer and how many more. */
const BIRTHDAYS_SHOWN = 3
const BIRTHDAY = 'var(--bday)'
/** Room at the foot of the hours a toast takes: what a save brings into view is shown above it. */
const TOAST_ROOM = 100
/** A name in a toast is cut to this, so what happened to it always shows. */
const clip = (t: string, n = 30) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

// Each sheet opened is a new one (n), so one opened while the last is still sliding away never
// takes over that one's state: its edits, its Undo, a title typed and thrown away. An 'entry' is
// one of the plan's troubles, opened by its entry (it may have no block).
type Open = { kind: CalItem['kind'] | 'allday' | 'entry'; id: string; n: number } | null
type Draft = { event: EventOn | null; start: number; end: number; n: number }
type Troubles = { late: Trouble[]; waiting: Trouble[] }

// The day picked is kept while the app runs, so leaving the tab and coming back keeps it; a new
// day (the night passed) starts on today again.
let kept: { day: number; today: number } | null = null

/** Opens the calendar at the day `t` falls on, in the calendar's zone: a row elsewhere that names an event takes you to its day. */
export function showDayOf(t: number, tz: string) {
  kept = { day: startOfDayIn(t, tz), today: startOfDayIn(Date.now(), tz) }
}

const ledgerOf = (s: MayorlyState, id: string | null): Ledger | null => (id ? s.ledgers.find((l) => l.id === id) ?? null : null)
const colorOf = (l: Ledger | null) => THEME_COLORS[l?.theme ?? 'amber'] ?? THEME_COLORS.amber

/**
 * The day's page slides in from the side it was asked for and pushes the last one out the other
 * side, on one spring, as a phone's calendar turns a day: the two move as one strip and never
 * cover each other.
 */
const TURN = { type: 'spring', stiffness: 380, damping: 40 } as const
// A page turns by the width of the screen, so the one leaving is past the edge before it is taken
// away, never left standing in the margin beside the one arriving.
interface Turn { d: number; w: number }
const PAGE: Variants = {
  enter: ({ d, w }: Turn) => ({ x: d * w }),
  center: { x: 0, transition: TURN },
  leave: ({ d, w }: Turn) => ({ x: -d * w, transition: TURN }),
}

export function Calendar({ home = 0 }: { home?: number }) {
  const s = useMayorly()
  const now = useNow(30_000)
  // The iPhone's own size may change behind it, and the hours are as tall as the words in them.
  useTextSize()
  const tz = s.settings.calendar.tz
  const today = startOfDayIn(now, tz)
  const [picked, setPicked] = useState(() => (kept && kept.today === today ? kept.day : today))
  // Normalised to this zone's midnight, so a zone set since (the first replan) cannot shift the day.
  const day = startOfDayIn(picked + DAY / 2, tz)
  const next = addDays(day, 1, tz)
  const dayRef = useRef(day)
  dayRef.current = day
  const [dir, setDir] = useState(1)
  // Reads the day shown now, not the one this render saw: an Undo pressed later (a moved event put
  // back) calls it from an older render.
  const go = (d: number) => {
    const at = dayRef.current
    if (d === at) return
    setDir(d > at ? 1 : -1)
    kept = { day: d, today: startOfDayIn(Date.now(), tz) }
    setPicked(d)
  }

  // The first time, iOS is asked for the calendars this iPhone has itself.
  useEffect(calendarShown, [])

  // Left open on today past midnight, it moves on to the new today.
  const lastToday = useRef(today)
  useEffect(() => {
    const was = lastToday.current
    lastToday.current = today
    if (today !== was && day === was) go(today)
  }, [today]) // eslint-disable-line react-hooks/exhaustive-deps

  const [open, setOpen] = useState<Open>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const opened = useRef(0)
  const show = (o: Omit<NonNullable<Open>, 'n'>) => setOpen({ ...o, n: ++opened.current })
  const edit = (d: Omit<Draft, 'n'>) => setDraft({ ...d, n: ++opened.current })
  const [planOpen, setPlanOpen] = useState(false)
  const [troublesOpen, setTroublesOpen] = useState(false)

  const items = useMemo(() => itemsOn(s, day, next, now), [s, day, next, now])
  const placed = useMemo(() => layoutDay(items, day, next, tz), [items, day, next, tz])
  // What was really worked, on the days gone by and today up to now, beside what was planned.
  const worked = useMemo(() => (day > now ? [] : layoutDay(workedDay(s, day, next, now), day, next, tz, 3)), [s.segments, day, next, tz, now]) // eslint-disable-line react-hooks/exhaustive-deps
  // A day gone by opens where its time went as well.
  const things = [...placed, ...worked]
  const sunday = weekStart(day, tz, firstWeekday())
  const week = useMemo(() => weekDays(sunday, tz), [sunday, tz])
  const births = useMemo(() => birthdayIndex(s.birthdays), [s.birthdays])
  const trouble = useMemo(() => troubles(s, now), [s, now])

  // The hours scroll under the week and the day's head, and open on the part of the day that matters.
  const scroller = useRef<HTMLDivElement>(null)
  const scrollToMinute = (minute: number, smooth: boolean) => {
    const sc = scroller.current
    const page = sc?.querySelector<HTMLElement>(`.cal-page[data-day="${dayRef.current}"]`)
    const tl = page?.querySelector<HTMLElement>('.cal-timeline')
    if (!sc || !tl) return
    const head = page?.querySelector<HTMLElement>('.cal-dayhead')?.offsetHeight ?? 0
    const y = tl.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop + minute * minutePx() - head - 12
    sc.scrollTo({ top: Math.max(0, y), behavior: smooth && !reduced() ? 'smooth' : 'auto' })
  }
  useLayoutEffect(() => {
    const view = inView()
    scrollToMinute(openingMinute(things, hoursOn(s, day, tz).yours, day === today ? wallMinutes(Date.now(), tz) : null, view ? view[1] - view[0] : 0), false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** The minutes of the day the hours show now, under the day's head; null before they are drawn. */
  const inView = (): [number, number] | null => {
    const sc = scroller.current
    const page = sc?.querySelector<HTMLElement>(`.cal-page[data-day="${dayRef.current}"]`)
    const tl = page?.querySelector<HTMLElement>('.cal-timeline')
    if (!sc || !tl) return null
    const head = page?.querySelector<HTMLElement>('.cal-dayhead')?.offsetHeight ?? 0
    const at = tl.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop
    return [(sc.scrollTop + head - at) / minutePx(), (sc.scrollTop + sc.clientHeight - at) / minutePx()]
  }
  /**
   * Scrolls the hours to a span of time on the day shown, unless its start and its first hour show
   * already above the toast the save brings.
   */
  const bring = (start: number, end: number) => {
    const view = inView()
    const d = dayRef.current
    const n = addDays(d, 1, tz)
    const a = minuteOn(start, d, n, tz)
    const b = Math.min(minuteOn(end, d, n, tz), a + 60)
    if (!view || (a >= view[0] && b <= view[1] - TOAST_ROOM / minutePx())) return
    scrollToMinute(Math.max(0, a - 30), true)
  }
  // A time to bring into view once its day's page is up: an event just added or moved there.
  const revealing = useRef<{ start: number; end: number } | null>(null)
  /** Shows where a saved event went: its day, then its hours. */
  const reveal = (start: number, end: number) => {
    const d = startOfDayIn(start, tz)
    if (d !== dayRef.current) {
      revealing.current = { start, end }
      go(d)
    } else requestAnimationFrame(() => bring(start, end))
  }
  // A new day opens where its things are: when none of them (or now, today) shows at the hours the
  // last day was left at, the hours go to the first of them. A day with nothing keeps its place.
  const lastDay = useRef(day)
  useLayoutEffect(() => {
    if (lastDay.current === day) return
    lastDay.current = day
    const want = revealing.current
    revealing.current = null
    if (want) return bring(want.start, want.end)
    const view = inView()
    const nowMin = day === today ? wallMinutes(Date.now(), tz) : null
    if (!view || (things.length === 0 && nowMin === null)) return
    // What ran on from the night before counts only on a day with nothing of its own.
    const own = things.filter((p) => !p.carried)
    const seen = (own.length ? own : things).some((p) => p.bottom > view[0] && p.top < view[1]) || (nowMin !== null && nowMin >= view[0] && nowMin <= view[1])
    if (!seen) scrollToMinute(openingMinute(things, hoursOn(s, day, tz).yours, nowMin, view[1] - view[0]), true)
  }, [day]) // eslint-disable-line react-hooks/exhaustive-deps

  // Today, from the button or the Calendar tab tapped while on it: today's page, at now.
  const firstHome = useRef(home)
  const toToday = () => {
    go(today)
    requestAnimationFrame(() => scrollToMinute(Math.max(0, wallMinutes(Date.now(), tz) - 60), true))
  }
  useEffect(() => { if (home !== firstHome.current) toToday() }, [home]) // eslint-disable-line react-hooks/exhaustive-deps

  // A swipe turns the day (or the week, on the strip) only when it went sideways; a page scrolled
  // up or down that drifted sideways turns nothing. A tap that ends a swipe opens nothing. The
  // axis is forgotten at the touch, not at the drag's start: Motion locks the axis in the same
  // move that starts the drag and tells onDragStart a frame later.
  const swipe = useRef({ on: false, axis: null as 'x' | 'y' | null, endedAt: 0 })
  const swiping = () => swipe.current.on || performance.now() - swipe.current.endedAt < AFTER_SWIPE_MS
  const swipes = (step: (n: number) => void) => ({
    drag: 'x' as const,
    dragDirectionLock: true,
    dragConstraints: { left: 0, right: 0 },
    dragElastic: 0.24,
    dragMomentum: false,
    onPointerDownCapture: () => { swipe.current.axis = null },
    onDirectionLock: (axis: 'x' | 'y') => { swipe.current.axis = axis },
    onDragStart: () => { swipe.current.on = true },
    onDragEnd: (_: unknown, info: PanInfo) => {
      const sideways = swipe.current.axis === 'x'
      swipe.current = { on: false, axis: null, endedAt: performance.now() }
      if (!sideways) return
      if (info.offset.x < -SWIPE_PX || info.velocity.x < -SWIPE_V) step(1)
      else if (info.offset.x > SWIPE_PX || info.velocity.x > SWIPE_V) step(-1)
    },
  })
  const stepDay = (n: number) => { tap(); go(addDays(day, n, tz)) }
  const stepWeek = (n: number) => { tap(); go(addDays(day, 7 * n, tz)) }

  const openNew = (minute?: number) => edit({ event: null, ...newEventTimes(day, Date.now(), tz, s, minute) })
  // As far as the page is wide, which is half the screen where two show.
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = page.current
    if (!web || !el) return
    const turn = (e: Event) => go((e as CustomEvent<number>).detail)
    el.addEventListener('turn-day', turn)
    return () => el.removeEventListener('turn-day', turn)
  })
  const turn: Turn = { d: dir, w: page.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 430) }

  return (
    <div className="cal" ref={page} data-current={day}>
      <div className="cal-top">
        <header className="top">
          <h1 className="title">{monthTitle(day, today, tz)}</h1>
          <AnimatePresence initial={false}>
            {day !== today && (
              <motion.button key="today" type="button" className="btn" onClick={toToday} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}>Today</motion.button>
            )}
          </AnimatePresence>
          <button type="button" className="btn icon-btn" aria-label="How the plan is made" onClick={() => setPlanOpen(true)}><SlidersHorizontal size={20} /></button>
          <button type="button" className="btn icon-btn" aria-label="New event" onClick={() => openNew()}><Plus size={20} /></button>
        </header>
        <div className="cal-strip-wrap">
          <AnimatePresence initial={false} custom={turn} mode="popLayout">
            <motion.div key={sunday} className="cal-strip" custom={turn} variants={PAGE} initial="enter" animate="center" exit="leave" {...swipes(stepWeek)}>
              {week.map((d) => <StripDay key={d} s={s} d={d} day={day} today={today} now={now} tz={tz} births={births} onPick={() => { if (!swiping()) go(d) }} />)}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <div ref={scroller} className="cal-scroll">
        <div className="cal-pager">
          <AnimatePresence initial={false} custom={turn} mode="popLayout">
            <motion.div key={day} data-day={day} className="cal-page" custom={turn} variants={PAGE} initial="enter" animate="center" exit="leave" {...swipes(stepDay)}>
              <DayHead s={s} day={day} next={next} today={today} tz={tz} births={births} empty={items.length === 0 && worked.length === 0} worked={worked} trouble={trouble}
                onAllDay={(id) => show({ kind: 'allday', id })} onTroubles={() => setTroublesOpen(true)} onPlan={() => setPlanOpen(true)} />
              <Timeline s={s} day={day} today={today} now={now} tz={tz} placed={placed} worked={worked}
                onWorked={(w) => { if (!swiping()) openWorked(s, w) }}
                onOpen={(it) => { if (!swiping()) show({ kind: it.kind, id: it.id }) }}
                onEmpty={(minute) => { if (!swiping()) { tap(); sfx.chip(0); openNew(minute) } }} />
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {planOpen && <PlanSheet key="plan" onClose={() => setPlanOpen(false)} />}
        {troublesOpen && <TroublesSheet key="troubles" trouble={trouble} tz={tz} horizonEnd={s.calendar.horizonEnd} onClose={() => setTroublesOpen(false)}
          onOpen={(entryId) => show({ kind: 'entry', id: entryId })} onPlan={() => { setTroublesOpen(false); setPlanOpen(true) }} />}
        {open?.kind === 'block' && <BlockSheet key={`block${open.n}`} id={open.id} tz={tz} onClose={() => setOpen(null)} />}
        {open?.kind === 'entry' && <BlockSheet key={`entry${open.n}`} entryId={open.id} tz={tz} onClose={() => setOpen(null)} />}
        {open?.kind === 'event' && <EventSheet key={`event${open.n}`} id={open.id} tz={tz} onClose={() => setOpen(null)} onEdit={(e) => { setOpen(null); edit({ event: e, start: e.start, end: e.end }) }} />}
        {(open?.kind === 'outside' || open?.kind === 'allday') && <OutsideSheet key={`outside${open.n}`} id={open.id} tz={tz} onClose={() => setOpen(null)} />}
        {draft && <EventForm key={`form${draft.n}`} draft={draft} tz={tz} onClose={() => setDraft(null)} onSaved={reveal} />}
      </AnimatePresence>
    </div>
  )
}

// ------------------------------------------------------------------ the week strip

/** One day of the strip: its letter, its date, and a dot for each kind of thing on it. */
function StripDay({ s, d, day, today, now, tz, births, onPick }: { s: MayorlyState; d: number; day: number; today: number; now: number; tz: string; births: BirthdayIndex; onPick: () => void }) {
  const n = addDays(d, 1, tz)
  const its = itemsOn(s, d, n, now)
  const themes = [...new Set(its.flatMap((i) => (i.kind === 'block' ? [(ledgerOf(s, i.entry.ledgerId)?.theme ?? 'amber') as LedgerTheme] : [])))].slice(0, 3)
  const other = its.some((i) => i.kind !== 'block') || allDayOn(s, d, n).length > 0
  const birthday = birthdaysFor(births, d, tz).length > 0
  const on = d === day
  // What the dots show, said: planned sessions, other things, a birthday.
  const planned = its.filter((i) => i.kind === 'block').length
  const holds = [planned ? `${planned} planned ${planned === 1 ? 'session' : 'sessions'}` : '', other ? 'events' : '', birthday ? 'a birthday' : ''].filter(Boolean).join(', ')
  return (
    <button type="button" className={`cal-strip-day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`} aria-pressed={on} aria-label={`${longDate(d, tz)}${d === today ? ', today' : ''}${holds ? `: ${holds}` : ''}`} onClick={onPick}>
      <span className="cal-strip-letter" aria-hidden>{weekdayLetter(d, tz)}</span>
      <span className="cal-strip-num num" aria-hidden>
        {on && <motion.i layoutId="cal-sel" className="cal-strip-sel" transition={{ type: 'spring', stiffness: 520, damping: 36 }} />}
        <span>{dateOf(d, tz).d}</span>
      </span>
      <span className="cal-strip-dots" aria-hidden>
        {themes.map((t) => <i key={t} style={{ background: THEME_COLORS[t] }} />)}
        {other && <i />}
        {birthday && <i style={{ background: BIRTHDAY }} />}
      </span>
    </button>
  )
}

// ------------------------------------------------------------------ the day's head

/** Stays at the top while the hours scroll: the day, its birthdays, all-day events and work, and what needs a look. */
function DayHead({ s, day, next, today, tz, births, empty, worked, trouble, onAllDay, onTroubles, onPlan }: {
  s: MayorlyState; day: number; next: number; today: number; tz: string; births: BirthdayIndex; empty: boolean; worked: Placed<Worked>[]
  trouble: Troubles; onAllDay: (id: string) => void; onTroubles: () => void; onPlan: () => void
}) {
  const near = nearDay(day, today, tz)
  const done = workedMs(worked.map((w) => w.item), day, next)
  const names = birthdaysFor(births, day, tz)
  const [allNames, setAllNames] = useState(false)
  const shownNames = allNames || names.length <= BIRTHDAYS_SHOWN ? names : names.slice(0, BIRTHDAYS_SHOWN - 1)
  const allDay = allDayOn(s, day, next)
  const wk = hoursOn(s, day, tz)
  const work = hasWork(s) && wk.scheduled
  const blocked = blockedWords(s)
  const window = s.settings.calendar.work.hours[dateOf(day, tz).weekday]?.[0]
  const key = dayKey(day + DAY / 2, tz)
  const setWorkDay = (off: boolean) => {
    act({ type: 'calendar/work-day', day: key, off })
    showToast((off ? blocked.freed : blocked.back)(shortDate(day, tz)), {
      undo: () => act({ type: 'calendar/work-day', day: key, off: !off }),
      still: () => hoursOn(current(), day, tz).off === off,
    })
  }
  const horizonEnd = s.calendar.horizonEnd
  // The plan reaches to the end of its last day; a day past it has nothing planned yet.
  const unplanned = horizonEnd !== null && day >= horizonEnd
  const isToday = day === today
  const chips = names.length > 0 || allDay.length > 0 || work || unplanned || (isToday && (trouble.late.length > 0 || trouble.waiting.length > 0))
  // Said only of a day with nothing at all: a past day with a birthday or an all-day event had something on it.
  const quiet = !empty ? '' : day >= today ? 'Nothing planned. Tap an hour to add an event.' : names.length || allDay.length ? '' : 'Nothing was on this day.'
  return (
    <div className="cal-dayhead">
      <div className="cal-dayline">
        <h2 className="cal-dayname">{near ?? weekdayName(day, tz)}</h2>
        <span className="cal-daydate">{!near ? monthDay(day, tz) : done >= MIN ? midDate(day, tz) : longDate(day, tz)}</span>
        {done >= MIN && <span className="cal-done num">{span(done)} worked</span>}
      </div>
      {chips && (
        <div className="cal-chips">
          {isToday && trouble.late.length > 0 && (
            <button type="button" className="cal-chip late" onClick={onTroubles}>
              <Warning size={16} weight="fill" aria-hidden /><span>{trouble.late.length === 1 ? `${trouble.late[0].entry.title}: late` : `${trouble.late.length} late`}</span>
            </button>
          )}
          {isToday && trouble.waiting.length > 0 && (
            <button type="button" className="cal-chip quiet" onClick={onTroubles}><span>{trouble.waiting.length} waiting past the plan</span></button>
          )}
          {shownNames.map((name) => (
            <span key={name} className="cal-chip birthday"><Cake size={16} weight="fill" aria-hidden /><span>{name}</span><span className="sr-only">, birthday</span></span>
          ))}
          {!allNames && names.length > shownNames.length && (
            <button type="button" className="cal-chip quiet" onClick={() => setAllNames(true)} aria-label={`${names.length - shownNames.length} more birthdays: ${names.slice(shownNames.length).join(', ')}`}>
              {names.length - shownNames.length} more
            </button>
          )}
          {allDay.map((x) => (
            <button key={x.id} type="button" className={`cal-chip allday ${x.free ? 'free' : ''}`} onClick={() => onAllDay(x.id)}><span>{x.title}</span></button>
          ))}
          {work && (wk.off ? (
            <button type="button" className="cal-chip work off" onClick={() => setWorkDay(false)} aria-label={`${blocked.free} on ${weekdayName(day, tz)}${wk.holiday ? `, ${wk.holiday}` : ''}. Block it again`}>
              <span>{wk.holiday ? `${blocked.free}: ${wk.holiday}` : blocked.free}</span><ArrowCounterClockwise size={14} aria-hidden />
            </button>
          ) : (
            <button type="button" className="cal-chip work" onClick={() => setWorkDay(true)} aria-label={`${blocked.tag} ${window ? `from ${timeLabel(atMinutes(day, window.start, tz), tz)} to ${timeLabel(atMinutes(day, window.end, tz), tz)}` : ''}. Free ${weekdayName(day, tz)}`}>
              <span>{blocked.tag}{window ? ` ${timeLabel(atMinutes(day, window.start, tz), tz)} to ${timeLabel(atMinutes(day, window.end, tz), tz)}` : ''}</span><X size={14} aria-hidden />
            </button>
          ))}
          {unplanned && (
            <button type="button" className="cal-chip quiet" onClick={onPlan}><span>Past the plan, which ends {shortDate(addDays(horizonEnd!, -1, tz), tz)}</span></button>
          )}
        </div>
      )}
      {quiet && !unplanned && <p className="cal-quiet">{quiet}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ the timeline

function Timeline({ s, day, today, now, tz, placed, worked, onOpen, onWorked, onEmpty }: {
  s: MayorlyState; day: number; today: number; now: number; tz: string; placed: Placed<CalItem>[]; worked: Placed<Worked>[]; onWorked: (w: Worked) => void; onOpen: (it: CalItem) => void; onEmpty: (minute: number) => void
}) {
  const nowMin = day === today ? wallMinutes(now, tz) : null
  const next = addDays(day, 1, tz)
  const wk = hoursOn(s, day, tz)
  const band = (w: HoursWindow): CSSProperties => ({ top: w.start * minutePx(), height: Math.max(0, w.end - w.start) * minutePx() })
  // An empty hour tapped is a new event there; the hours' own labels are not.
  const empty = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.cal-item, .cal-worked')) return
    const r = e.currentTarget.getBoundingClientRect()
    if (e.clientX - r.left < 44 * textScale()) return
    onEmpty((e.clientY - r.top) / minutePx())
  }
  return (
    <div className={`cal-timeline ${worked.length ? 'has-worked' : ''}`} onClick={empty} style={{ height: 24 * hourPx() }}>
      {HOURS.map((h) => (
        // Not read out: each thing on the hours says its own times, and the first would come after 24 of these.
        <div key={h} className="cal-hour" style={{ top: h * hourPx() }} aria-hidden>
          <span className={nowMin !== null && Math.abs(nowMin - h * 60) < 12 ? 'hide' : ''}>{hourLabel(h)}</span>
        </div>
      ))}
      {HOURS.map((h) => <div key={`h${h}`} className="cal-half" style={{ top: (h + 0.5) * hourPx() }} />)}
      {wk.yours.map((w, i) => <div key={`y${i}`} className="cal-band yours" style={band(w)} />)}
      {wk.work.map((w, i) => <div key={`w${i}`} className="cal-band work" style={band(w)}><span>{blockedWords(s).tag}</span></div>)}
      {worked.map((p) => <WorkedItem key={p.item.id} p={p} s={s} tz={tz} under={placed} onOpen={() => onWorked(p.item)} />)}
      {placed.map((p) => <Item key={p.item.id} p={p} s={s} tz={tz} day={day} next={next} onOpen={onOpen} />)}
      {nowMin !== null && <div className="cal-now" style={{ top: nowMin * minutePx() }} aria-hidden><span className="num">{timeLabel(now, tz)}</span></div>}
    </div>
  )
}

/** Its task's sheet, or its ledger's page where the time was on no task. */
function openWorked(s: MayorlyState, w: Worked) {
  const { opens } = workedOn(s, w)
  if (!opens) return
  tap()
  if (opens === 'task') openTask(w.entryId!)
  else visitPage({ kind: 'ledger', id: w.ledgerId })
}

/** A stretch that was worked: its name shows where it has room for it and nothing planned stands over its beginning. */
function WorkedItem({ p, s, tz, under, onOpen }: { p: Placed<Worked>; s: MayorlyState; tz: string; under: Placed<CalItem>[]; onOpen: () => void }) {
  const { title, opens } = workedOn(s, p.item)
  const height = Math.max(2, (p.bottom - p.top) * minutePx() - 1)
  const line = 16 * textScale()
  const named = height >= line && !under.some((u) => u.top * minutePx() < p.top * minutePx() + line && u.bottom > p.top)
  return (
    <button type="button" className="cal-worked" disabled={!opens} onClick={onOpen} aria-label={`Worked on ${title}, ${rangeLabel(p.item.start, p.item.end, tz)}`}
      style={{ top: p.top * minutePx(), height, '--c': colorOf(ledgerOf(s, p.item.ledgerId)) } as CSSProperties}>
      <span aria-hidden>{named ? title : ''}</span><i aria-hidden />
    </button>
  )
}

function Item({ p, s, tz, day, next, onOpen }: { p: Placed<CalItem>; s: MayorlyState; tz: string; day: number; next: number; onOpen: (it: CalItem) => void }) {
  const it = p.item
  // As long as it is (the layout gave a short one what room there was), less a hairline between neighbours.
  const height = Math.max(3, (p.bottom - p.top) * minutePx() - 2)
  // A sliver has no room for words: its colour shows where it is, a tap opens it, and it is read aloud whole.
  const room = height / textScale()
  const size = room >= 40 ? 'tall' : room >= 20 ? 'line' : room >= 12 ? 'bar' : 'sliver'
  // A run of one entry's sessions is one item with a line where each part ends.
  const parts = it.kind === 'block' ? it.parts : []
  const partAt = (k: number) => (minuteOn(parts[k].start, day, next, tz) - p.top) * minutePx()
  const range = rangeLabel(it.start, it.end, tz)
  let cls: string
  let color: string | null = null
  let title: string
  let when = size === 'tall' ? range : timeLabel(it.start, tz)
  let mark: ReactNode = null
  let label: string
  if (it.kind === 'block') {
    const ledger = ledgerOf(s, it.entry.ledgerId)
    color = colorOf(ledger)
    const live = runningOn(s, it.entry.id)
    cls = `block${it.block.assumed ? ' assumed' : ''}${it.block.late ? ' late' : ''}${live ? ' live' : ''}`
    title = it.entry.title
    const runs = it.parts.length > 1 ? `${it.parts.length} sessions` : ''
    when = `${it.block.assumed ? '~' : ''}${when}${runs && size === 'tall' ? `, ${runs}` : ''}${ledger ? `  ${ledger.code}` : ''}`
    if (it.block.late) mark = <Warning size={13} weight="fill" />
    label = `${title}, planned ${range}${runs ? `, ${runs} back to back` : it.block.of > 1 ? `, part ${it.block.chunk} of ${it.block.of}` : ''}${it.block.assumed ? ', no estimate yet' : ''}${it.block.late ? ', finishes past its due' : ''}${live ? ', on the desk now' : ''}`
  } else if (it.kind === 'event') {
    const kind = eventKind(it.event)
    const held = it.event.entryId !== null
    cls = `event ${kind}${held ? ' held' : ''}`
    if (held) color = colorOf(ledgerOf(s, it.entry?.ledgerId ?? null))
    title = it.event.title
    if (kind === 'pin') mark = <PushPin size={13} weight="fill" />
    else if (it.event.series) mark = <Repeat size={13} weight="bold" />
    else if (kind === 'clerk') mark = <ArtIcon id="icon.clerk" size={16} fallback={<Sparkle size={13} weight="fill" />} />
    label = `${title}, ${range}, ${kind === 'pin' ? 'pinned' : kind === 'clerk' ? 'placed by the clerk' : 'your event'}${it.event.series ? `, comes back ${comesText(it.event, dayAt(it.start, tz))}` : ''}${it.entry && runningOn(s, it.entry.id) ? ', on the desk now' : ''}`
  } else {
    color = s.calendar.feeds.find((f) => f.id === it.outside.feedId)?.color ?? null
    cls = `outside${it.outside.free ? ' free' : ''}`
    title = it.outside.title
    label = `${title}, ${range}, from an outside calendar${it.outside.free ? ', free' : ''}`
  }
  const style = {
    top: p.top * minutePx() + 1,
    height,
    left: `calc(var(--gut) + (100% - var(--gut) - var(--side, 0px)) * ${p.col / p.cols} + 2px)`,
    width: `calc((100% - var(--gut) - var(--side, 0px)) / ${p.cols} - 4px)`,
    ...(color ? { '--c': color } : {}),
  } as CSSProperties
  // A run opens the part under the finger; from the keyboard, its first.
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (parts.length < 2 || e.detail === 0) return onOpen(it)
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top
    let k = 0
    while (k + 1 < parts.length && partAt(k + 1) <= y) k++
    onOpen({ ...it, id: parts[k].id })
  }
  return (
    <button type="button" className={`cal-item ${cls} ${size}`} style={style} onClick={open} aria-label={label}>
      {color && <i className="cal-stripe" data-color style={{ background: color }} aria-hidden />}
      {parts.slice(1).map((b, k) => <i key={b.id} className="cal-part" style={{ top: partAt(k + 1) - 2 }} aria-hidden />)}
      {size !== 'sliver' && <span className="cal-item-title">{mark && <span className="cal-item-mark" aria-hidden>{mark}</span>}<span>{title}</span></span>}
      {/* A sliver has no room for its name: it wears it as a tag at its end, no taller than its neighbours' edges. */}
      {size === 'sliver' && <span className="cal-item-tag" aria-hidden>{title}</span>}
      {/* Beside something else the title takes the row; a tall one keeps its times under it. */}
      {(size === 'tall' || (size === 'line' && p.cols === 1)) && <span className="cal-item-when num">{when}</span>}
    </button>
  )
}

// ------------------------------------------------------------------ sheets

/** Start now, from a block or a pin: as a pick anywhere else, and the timer comes to the front. */
function startFromCalendar(entryId: string) {
  const a = startEntry(current(), entryId)
  if (!a) return
  act(a)
  // A resume or the end of a rest is not a pick, so it says start itself: the timer comes forward.
  if (a.type === 'desk/resume' || a.type === 'desk/skipRest') announce('start')
}

/** What would make room for an entry the plan cannot place, naming only what it has: a later due for one late, a shorter estimate, a longer plan. */
function roomFor(entry: { due?: number | null; estimateMin: number | null }, late: boolean): string {
  const ways = [late && entry.due != null ? 'a later due' : null, entry.estimateMin ? 'a shorter estimate' : null, 'a longer plan'].filter((w): w is string => w !== null)
  const said = ways.length > 1 ? `${ways.slice(0, -1).join(', ')} or ${ways[ways.length - 1]}` : ways[0]
  return `${said[0].toUpperCase()}${said.slice(1)} makes room for it.`
}

/**
 * A planned block, or (from the plan's troubles) an entry: the first of its blocks that ends late,
 * else its first, else the entry alone, so its due and its estimate can be moved from there too.
 */
function BlockSheet({ id, entryId, tz, onClose }: { id?: string; entryId?: string; tz: string; onClose: () => void }) {
  const s = useWhileUp(useMayorly())
  const mine = id !== undefined ? [] : s.calendar.blocks.filter((b) => b.entryId === entryId).sort((a, b) => a.start - b.start)
  const live = (id !== undefined ? s.calendar.blocks.find((b) => b.id === id) : mine.find((b) => b.late) ?? mine[0]) ?? null
  // Opened from the plan's troubles: what is wrong with it now, so moving its due shows the answer.
  const tr = entryId !== undefined ? troubles(s, Date.now()) : null
  const lateNow = tr?.late.find((t) => t.entryId === entryId)
  const waitNow = tr?.waiting.find((t) => t.entryId === entryId)
  const why = lateNow ? troubleWords(lateNow, true, tz) : waitNow ? troubleWords(waitNow, false, tz) : null
  const b = useLast(live)
  const entry = s.entries.find((e) => e.id === (id !== undefined ? b?.entryId : entryId)) ?? null
  // A late session opened from the day says how late in the plan sheet's own words.
  const lateHere = !tr && live?.late && entry ? troubles(s, Date.now()).late.find((t) => t.entryId === entry.id) ?? null : null
  // What this sheet changed, each field as it was before its first change here, which Undo puts
  // back: a change a sync brought in meanwhile is not the sheet's to undo.
  const changed = useRef<{ estimateMin?: number | null; due?: number | null }>({})
  // The estimate box shows the entry's (a sync can change it under the sheet) until you type in it;
  // only what you typed is saved, so a box left alone never writes an old estimate back.
  const [typed, setTyped] = useState<string | null>(null)
  if (!entry) return <Sheet title="Planned" short onClose={onClose}><p className="empty">{id !== undefined ? 'This block is gone from the plan.' : 'This entry is gone.'}</p></Sheet>
  const estimate = typed ?? (entry.estimateMin ? String(entry.estimateMin) : '')
  const ledger = ledgerOf(s, entry.ledgerId)
  const open = entry.doneAt === null
  const running = runningOn(s, entry.id)
  // Leaving, the box keeps what was typed: the sheet slides away showing it, not the estimate from
  // before (the sheet shows the state it had while it was up).
  const saveEstimate = (leaving = false) => {
    if (typed === null) return
    if (!leaving) setTyped(null)
    const n = typed.trim() ? Math.round(Number(typed)) : null
    // As the reducer keeps an estimate: none for nothing or 0, a day at most.
    const want = n === null || !Number.isFinite(n) || n <= 0 ? null : Math.min(DAY_MIN, n)
    const now = current().entries.find((e) => e.id === entry.id)
    if (!now || want === now.estimateMin) return
    if (!('estimateMin' in changed.current)) changed.current.estimateMin = now.estimateMin
    act({ type: 'entry/update', id: entry.id, patch: { estimateMin: want } })
  }
  /** What the sheet changed on the entry, in words, the act that puts it back, and whether that is still so; null when nothing changed. */
  const edits = (): { words: string; undo: () => void; still: () => boolean } | null => {
    const c = changed.current
    const e = current().entries.find((x) => x.id === entry.id)
    if (!e) return null
    const words: string[] = []
    const back: { estimateMin?: number | null; due?: number | null } = {}
    if ('estimateMin' in c && e.estimateMin !== c.estimateMin) {
      words.push(e.estimateMin ? `estimate ${span(e.estimateMin * MIN)}` : 'no estimate')
      back.estimateMin = c.estimateMin
    }
    if ('due' in c && (e.due ?? null) !== c.due) {
      words.push(e.due != null ? `due ${dayTimeLabel(e.due, tz)}` : 'no due')
      back.due = c.due
    }
    const after = { estimateMin: e.estimateMin, due: e.due ?? null }
    const still = () => {
      const x = current().entries.find((y) => y.id === e.id)
      return !!x && (!('estimateMin' in back) || x.estimateMin === after.estimateMin) && (!('due' in back) || (x.due ?? null) === after.due)
    }
    return words.length ? { words: words.join(', '), undo: () => act({ type: 'entry/update', id: e.id, patch: back }), still } : null
  }
  const name = clip(entry.title, 60)
  const close = () => {
    saveEstimate(true)
    const ch = edits()
    onClose()
    if (ch) showToast(`${name}: ${ch.words}`, { undo: ch.undo, still: ch.still, name })
  }
  const start = () => {
    saveEstimate(true)
    const ch = edits()
    onClose()
    startFromCalendar(entry.id)
    if (ch) showToast(`${name}: ${ch.words}`, { undo: ch.undo, still: ch.still, name })
  }
  const later = () => {
    saveEstimate(true)
    onClose()
    putOff(entry.id)
  }
  // The task's own sheet takes this one's place; what changed here is said once both have gone.
  const whole = () => {
    close()
    openTask(entry.id)
  }
  const pin = () => {
    if (!b) return
    saveEstimate(true)
    const ch = edits()
    const before = current().calendar.events.length
    act({ type: 'calendar/pin', blockId: b.id })
    const events = current().calendar.events
    const made = events.length > before ? events[events.length - 1] : null
    onClose()
    if (made) {
      showToast(`Pinned ${name}, ${rangeLabel(made.start, made.end, tz)}`, {
        undo: () => { act({ type: 'calendar/event-delete', id: made.id }); ch?.undo() },
        still: () => current().calendar.events.some((x) => x.id === made.id),
        name,
      })
    }
    else showToast('The plan has moved that block. Open it again.')
  }
  const due = entry.due != null ? toFields(entry.due, tz) : null
  const setDue = (value: string) => {
    const [date, time] = value.split('T')
    const at = value ? fromFields(date ?? '', time ?? '', tz, entry.due ?? undefined) : null
    if (value && at === null) return
    const was = current().entries.find((e) => e.id === entry.id)?.due ?? null
    if (at === was) return
    if (!('due' in changed.current)) changed.current.due = was
    act({ type: 'entry/update', id: entry.id, patch: { due: at } })
  }
  const offCalendar = () => {
    saveEstimate(true)
    const ch = edits()
    act({ type: 'entry/update', id: entry.id, patch: { offCalendar: true } })
    onClose()
    showToast(`${name} is off the calendar`, {
      undo: () => { act({ type: 'entry/update', id: entry.id, patch: { offCalendar: false } }); ch?.undo() },
      // Put back in the plan sheet since, it has nothing left to undo.
      still: () => current().entries.find((x) => x.id === entry.id)?.offCalendar === true,
      name,
    })
  }
  return (
    <Sheet title={entry.title} label="Planned" short onClose={close}>
      <p className="cal-sheet-when">{b ? whenLabel(b.start, b.end, tz) : 'Not on the plan'}</p>
      <p className="ledger-line cal-sheet-line">
        <i className="dot" style={{ background: colorOf(ledger) }} aria-hidden />
        {ledger ? <><span className="code">{ledger.code}</span>{ledger.name}</> : 'Tray'}
        {b && b.of > 1 && <span className="cal-sheet-part">Part {b.chunk} of {b.of}</span>}
      </p>
      {tr && open && (why
        ? <p className={`cal-sheet-note ${lateNow ? 'danger' : ''}`}>{why}.{live ? '' : ` ${roomFor(entry, !!lateNow)}`}</p>
        : <p className="cal-sheet-note">It fits the plan now.</p>)}
      {!tr && b && !live && <p className="cal-sheet-note danger">The plan no longer has this block: it has moved or the entry needs no more time.</p>}
      {!tr && b && live && b.late && <p className="cal-sheet-note danger">{lateHere ? troubleWords(lateHere, true, tz) : `Finishes past its due${entry.due != null ? `, ${dayTimeLabel(entry.due, tz)}` : ''}`}.</p>}
      {b && live && b.assumed && <p className="cal-sheet-note">No estimate yet, so it got the shortest session. Give it one below.</p>}
      <div className="menu cal-sheet-menu">
        {running ? (
          <button type="button" disabled><Play size={20} />On the desk now</button>
        ) : (
          <button type="button" data-field="go" disabled={!open} onClick={start}><Play size={20} weight="fill" />Start now</button>
        )}
        {b && <button type="button" disabled={!live || !open} onClick={pin}><PushPin size={20} />Pin it here</button>}
        <button type="button" data-field="later" disabled={!open || running} onClick={later}><SunHorizon size={20} />{isPutOff(entry, Date.now()) ? 'Let it start today' : 'Put it off until tomorrow'}</button>
        <button type="button" onClick={whole}><NotePencil size={20} />Notes, checklist and the rest</button>
        <button type="button" data-field="off" disabled={!open || entry.offCalendar} onClick={offCalendar}><X size={20} />{entry.offCalendar ? 'Off the calendar' : 'Keep it off the calendar'}</button>
      </div>
      {b && <p className="help">A pin keeps this time for it; the plan moves the rest around the pin.</p>}
      <label className="label" htmlFor="cal-est">Estimate, minutes</label>
      <input id="cal-est" data-field="takes" className="field num" inputMode="numeric" value={estimate} onChange={(e) => setTyped(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))} onBlur={() => saveEstimate()} placeholder="None" enterKeyHint="done" onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      <label className="label" htmlFor="cal-due">Due</label>
      <div className="cal-due">
        <input id="cal-due" data-field="due" className="field num" type="datetime-local" value={due ? `${due.date}T${due.time}` : ''} onChange={(e) => setDue(e.target.value)} />
        {due && <button type="button" className="btn" onClick={() => setDue('')}>Clear</button>}
      </div>
    </Sheet>
  )
}

function EventSheet({ id, tz, onClose, onEdit }: { id: string; tz: string; onClose: () => void; onEdit: (e: EventOn) => void }) {
  const s = useWhileUp(useMayorly())
  const live = eventAt(s, id)
  const e = useLast(live)
  const [confirm, yes] = useArm()
  if (!e) return <Sheet title="Event" short onClose={onClose}><p className="empty">This event is gone.</p></Sheet>
  const kind = eventKind(e)
  const entry = e.entryId ? s.entries.find((x) => x.id === e.entryId && x.doneAt === null) ?? null : null
  const running = entry ? runningOn(s, entry.id) : false
  const remove = () => {
    if (!yes()) return
    act({ type: 'calendar/event-delete', id: e.id })
    onClose()
    const name = clip(e.title, 60)
    // Time kept for an entry goes back to the plan, which places it at once: the toast says where,
    // as a move does.
    const at = Date.now()
    const next = e.entryId ? current().calendar.blocks.filter((b) => b.entryId === e.entryId && b.end > at).sort((a, b) => a.start - b.start)[0] : undefined
    const where = next ? `, planned ${dayTimeLabel(Math.max(next.start, at), tz)}` : ''
    const words = kind === 'pin' ? `Unpinned ${name}${where}` : `Deleted ${name}${where}`
    // Time kept for an entry cannot be made again once it has ended (the calendar refuses those in the past), so it offers no Undo.
    if (e.entryId && e.end <= Date.now()) showToast(words, { name })
    else {
      showToast(words, {
        undo: () => act({ type: 'calendar/event-add', title: e.title, start: e.start, end: e.end, note: e.note, entryId: e.entryId, origin: e.origin }),
        still: () => !current().calendar.events.some((x) => x.id === e.id),
        name,
      })
    }
  }
  // Of one that comes back: it alone, it and the later ones, or all of them. Undo puts back the lot as it was.
  const removeSeries = (scope: Reach) => {
    const was = current().calendar.events
    act({ type: 'calendar/event-delete', id: e.id, scope })
    onClose()
    const name = clip(e.title, 60)
    const which = scope === 'one' ? `, ${dayTimeLabel(e.start, tz)}` : scope === 'later' ? `, ${dayTimeLabel(e.start, tz)} and later` : ', all of them'
    showToast(`Deleted ${name}${which}`, { ...undoOf(eventsUndo(was, current().calendar.events)), name })
  }
  // One of a series that is no longer as the others are, which it can be again.
  const alone = !!live?.series && s.calendar.events.some((x) => x.id === id)
  const likeOthers = () => {
    const was = current().calendar.events
    act({ type: 'calendar/event-delete', id: e.id, bare: true })
    onClose()
    const name = clip(eventAt(current(), e.id)?.title ?? e.title, 60)
    showToast(`${name} is like the others again`, { ...undoOf(eventsUndo(was, current().calendar.events)), name })
  }
  const about = kind === 'pin'
    ? `Time kept for ${entry?.title ?? 'an entry'}. It counts toward the entry, and the plan goes around it.`
    : kind === 'clerk'
      ? `The clerk placed this${entry ? ` for ${entry.title}` : ''}. Change it and it is yours.`
      : 'Your event. The plan goes around it.'
  return (
    <Sheet title={e.title} label="Event" short onClose={onClose}>
      <p className="cal-sheet-when">{whenLabel(e.start, e.end, tz)}</p>
      {e.series && <p className="cal-sheet-when cal-comes"><Repeat size={16} aria-hidden />Comes back {comesText(e, dayAt(Date.now(), tz))}{alone && '. This one was changed by itself'}</p>}
      {live ? <p className="cal-sheet-note">{about}</p> : <p className="cal-sheet-note danger">Deleted on another device.</p>}
      {e.note && <p className="cal-sheet-text">{e.note}</p>}
      <div className="menu cal-sheet-menu">
        {entry && (running ? (
          <button type="button" disabled><Play size={20} />On the desk now</button>
        ) : (
          <button type="button" data-field="go" disabled={!live} onClick={() => { onClose(); startFromCalendar(entry.id) }}><Play size={20} weight="fill" />Start now</button>
        ))}
        <button type="button" data-field={!entry ? 'go' : undefined} disabled={!live} onClick={() => onEdit(e)}><PencilSimple size={20} />Edit</button>
        {alone && <button type="button" onClick={likeOthers}><Repeat size={20} />Make it like the others</button>}
        {/* Unpinning gives the time back to the plan and deletes nothing, so it is not dressed as a deletion. */}
        {e.series ? REACHES.map(([scope]) => <DeleteReach key={scope} scope={scope} disabled={!live} onDelete={removeSeries} />) : kind === 'pin' ? (
          <button type="button" disabled={!live} onClick={remove} data-armed={confirm || undefined}><PushPinSlash size={20} />{confirm ? 'Tap again to unpin' : 'Unpin'}</button>
        ) : (
          <button type="button" className="danger" disabled={!live} onClick={remove} data-armed={confirm || undefined}><Trash size={20} />{confirm ? 'Tap again to delete' : 'Delete'}</button>
        )}
      </div>
    </Sheet>
  )
}

/** A toast's Undo of what was done to an event that comes back, whatever else has changed meanwhile. */
const undoOf = (did: ReturnType<typeof eventsUndo>, then?: () => void) => ({
  undo: () => { did.back(current().calendar.events).forEach((a) => act(a)); then?.() },
  still: () => did.still(current().calendar.events),
})

const DELETES: Record<Reach, string> = { one: 'Delete this one', later: 'Delete this and later', all: 'Delete all of them' }
/** One of the three ways to delete an event that comes back, each with its own second tap. */
function DeleteReach({ scope, disabled, onDelete }: { scope: Reach; disabled: boolean; onDelete: (scope: Reach) => void }) {
  const [confirm, yes] = useArm()
  return <button type="button" className="danger" disabled={disabled} onClick={() => yes() && onDelete(scope)} data-armed={confirm || undefined}><Trash size={20} />{confirm ? 'Tap again to delete' : DELETES[scope]}</button>
}

function OutsideSheet({ id, tz, onClose }: { id: string; tz: string; onClose: () => void }) {
  const s = useWhileUp(useMayorly())
  const x = useLast(s.calendar.external.find((v) => v.id === id) ?? null)
  if (!x) return <Sheet title="Outside" short onClose={onClose}><p className="empty">This event is gone from its calendar.</p></Sheet>
  const feed = s.calendar.feeds.find((f) => f.id === x.feedId)
  let when: string
  if (x.allDay) {
    const first = startOfDayIn(x.start, tz)
    const last = startOfDayIn(x.end - 1, tz)
    when = first === last ? `All day, ${longDate(first, tz)}` : `All day, ${shortDate(first, tz)} to ${shortDate(last, tz)}`
  } else when = whenLabel(x.start, x.end, tz)
  return (
    <Sheet title={x.title} label="Outside event" short onClose={onClose}>
      <p className="cal-sheet-when">{when}</p>
      <p className="cal-sheet-note">From {feed ? feed.label : 'an outside calendar'}. {x.allDay || x.free ? 'Free time: the plan may use it.' : 'Busy: the plan goes around it.'}</p>
      {feed?.error && <p className="cal-sheet-note danger">The last read of this calendar failed: {feed.error}</p>}
      <p className="help">{android || web ? 'Choose which calendars to show in Mayorly on a computer.' : 'Which calendars show here is set in Settings, Calendars on this iPhone, and on a computer.'} Change this event where it was made.</p>
    </Sheet>
  )
}

function EventForm({ draft, tz, onClose, onSaved }: { draft: Draft; tz: string; onClose: () => void; onSaved: (start: number, end: number) => void }) {
  const s = useMayorly()
  const editing = draft.event
  // Deleted on another device while it was open: Save puts it back.
  const gone = editing !== null && !eventAt(s, editing.id)
  const [title, setTitle] = useState(editing?.title ?? '')
  // Each field keeps the instant it was last filled from, so a time the clocks show twice (the
  // night they go back) reads back as that same one.
  const [from, setFrom] = useState(() => ({ ...toFields(draft.start, tz), near: draft.start }))
  const [to, setTo] = useState(() => ({ ...toFields(draft.end, tz), near: draft.end }))
  const [note, setNote] = useState(editing?.note ?? '')
  // How often it comes, in words, and until when. Of one that comes back: which of them this is for.
  const [boxes] = useState(() => oftenBoxes(editing))
  const [often, setOften] = useState(boxes.often)
  const [until, setUntil] = useState<Ends>(boxes.ends)
  const [reach, setReach] = useState<Reach>('one')
  const [tried, setTried] = useState(false)
  const titleField = useRef<HTMLInputElement>(null)
  const oftenField = useRef<HTMLInputElement>(null)
  const ends = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const now = Date.now()
  const start = fromFields(from.date, from.time, tz, from.near)
  const end = fromFields(to.date, to.time, tz, to.near, start ?? undefined)
  const which = editing?.series ? reach : undefined
  // One of them alone comes no more often, and time kept for an entry comes once: the entry is what comes back.
  const comes = which !== 'one' && !editing?.entryId
  const read = readEvent({ title, start, end, often: comes ? often : '', ends: until }, now, tz, !editing)
  // Written in its title, "Standup every weekday at 9:30": its day, its time and how often go into their fields.
  const line = read.title !== title
  const oftenProblem = comes ? read.oftenProblem : null
  const settle = () => {
    if (read.start === null || read.end === null || read.oftenProblem) return
    const f = boxesOf(read)
    setTitle(f.title)
    setOften(f.often)
    setUntil(f.ends)
    setFrom({ ...toFields(read.start, tz), near: read.start })
    setTo({ ...toFields(read.end, tz), near: read.end })
  }
  const pinPast = gone && editing?.entryId != null && end !== null && end <= Date.now()
  // Each problem is said under the field it is about: a time that cannot work at once, a missing
  // title only once Add or Save was tried, and both at once when both are wrong.
  const titleProblem = read.title.trim() ? null : eventProblem(read.title, start, end)
  const timeProblem = eventProblem('-', start, end) ?? (pinPast ? 'Time kept for an entry has to end later than now' : null)
  const problem = titleProblem ?? timeProblem ?? oftenProblem
  const changed = title.trim() !== (editing?.title ?? '') || note.trim() !== (editing?.note ?? '') || start !== draft.start || end !== draft.end
    || (comes && (often.trim() !== boxes.often || !sameValue(until, boxes.ends)))
  // A time the clocks skip that night (spring forward) is the moment after the gap: said, not hidden.
  const skipped = (at: number | null, typed: string) => (at !== null && toFields(at, tz).time !== typed ? timeLabel(at, tz) : null)
  const startsAt = skipped(start, from.time)
  const endsAt = skipped(end, to.time)
  // A start the clocks show twice (the night they go back) is one of two moments: the help says
  // which, by its zone, and offers the other, the end coming along so the length stays.
  const twice = start !== null ? bothAt(start, tz) : null
  const other = twice && start !== null ? (start === twice[0] ? twice[1] : twice[0]) : null
  // An end the clocks show twice names its zone too, so the length it makes is never a guess.
  const twiceEnd = end !== null ? bothAt(end, tz) : null
  const useOther = () => {
    if (other === null || start === null || end === null) return
    const by = other - start
    setFrom({ ...from, near: other })
    setTo({ ...toFields(end + by, tz), near: end + by })
  }
  // Moving the start carries the end along, so the event keeps its length.
  const moveStart = (f: { date: string; time: string }) => {
    const ns = fromFields(f.date, f.time, tz, from.near)
    if (ns !== null && start !== null && end !== null && end > start) setTo({ ...toFields(ns + (end - start), tz), near: ns + (end - start) })
    setFrom({ ...f, near: ns ?? from.near })
  }
  /** Says no at the field that is wrong, and puts the cursor in the title when that is what is missing and Add was pressed. */
  const refuseAt = (focus = true) => {
    if (titleProblem) {
      nudge(titleField.current)
      if (focus) titleField.current?.focus()
    } else if (timeProblem) nudge(ends.current)
    else {
      nudge(oftenField.current)
      if (focus) oftenField.current?.focus()
    }
  }
  const save = () => {
    setTried(true)
    // As it was read: a day and a time written in the title are what it begins on.
    const { start, end } = read
    if (problem || start === null || end === null) return refuseAt()
    const t = read.title.trim()
    const n = note.trim()
    const repeats = read.repeat ? { repeat: read.repeat, until: read.until, ...(read.times ? { times: read.times } : {}) } : {}
    if (editing && !gone && (editing.series || read.repeat)) {
      const patch = eventPatch(editing, read, note, editing.remindMin, which)
      const was = current().calendar.events
      if (Object.keys(patch).length) act({ type: 'calendar/event-update', id: editing.id, ...(which ? { scope: which } : {}), patch })
      const did = eventsUndo(was, current().calendar.events)
      onClose()
      onSaved(start, end)
      const name = clip(t, 60)
      const says = which === 'one' ? `, ${dayTimeLabel(start, tz)}` : which === 'later' ? `, ${dayTimeLabel(start, tz)} and later` : editing.series ? ', all of them' : `, comes back ${comesText({ repeat: read.repeat }, '')}`
      showToast(`Saved ${name}${says}`, {
        ...undoOf(did, () => onSaved(editing.start, editing.end)), name,
      })
      return
    }
    if (editing && !gone) {
      const was = editing
      act({ type: 'calendar/event-update', id: was.id, patch: { title: t, start, end, note: n } })
      onClose()
      onSaved(start, end)
      // Says where it went when it moved, and Undo takes you back to where it was.
      const moved = startOfDayIn(start, tz) !== startOfDayIn(was.start, tz)
      const name = clip(t, 60)
      const words = moved ? `Moved ${name} to ${dayTimeLabel(start, tz)}` : start !== was.start || end !== was.end ? `Saved ${name}, ${rangeLabel(start, end, tz)}` : `Saved ${name}`
      showToast(words, {
        undo: () => {
          act({ type: 'calendar/event-update', id: was.id, patch: { title: was.title, start: was.start, end: was.end, note: was.note ?? '' } })
          onSaved(was.start, was.end)
        },
        still: () => current().calendar.events.some((x) => x.id === was.id && x.start === start && x.end === end && x.title === t),
        name,
      })
      return
    }
    // A new event, or one deleted elsewhere while it was open, made again as it is now.
    const before = current().calendar.events.length
    act({ type: 'calendar/event-add', title: t, start, end, note: n || undefined, entryId: editing?.entryId ?? null, ...repeats })
    const events = current().calendar.events
    const made = events.length > before ? events[events.length - 1] : null
    if (!made) return refuseAt()
    onClose()
    onSaved(start, end)
    const name = clip(t, 60)
    showToast(`${editing ? 'Saved' : 'Added'} ${name}, ${comesBack(made) ? `${comesText(made, dayAt(now, tz))}, first ` : ''}${dayTimeLabel(made.start, tz)}`, {
      undo: () => act({ type: 'calendar/event-delete', id: made.id }),
      still: () => current().calendar.events.some((x) => x.id === made.id),
      name,
    })
  }
  // Cancel throws the changes away. A swipe down, a tap outside or Escape keeps them, as the ledger
  // form does: saved when they can be, and when they cannot the form stays up, says why at the
  // field, and points at Cancel, so nothing typed is ever lost without a word.
  const dismiss = () => {
    if (!changed) return onClose()
    if (!problem) return save()
    setTried(true)
    refuseAt(false)
    pulse(cancel.current)
  }
  return (
    <Sheet title={editing ? 'Edit event' : 'New event'} short done="Cancel" doneRef={cancel} onDone={onClose} onClose={dismiss}>
      {gone && <p className="cal-sheet-note danger cal-first">Deleted on another device. Save puts it back.</p>}
      {editing?.series && !gone && (
        <>
          <Seg label="Which of them this is for" value={reach} options={REACHES} onChange={setReach} />
          <p className="help">It comes {comesText(editing, dayAt(now, tz))}. {reach === 'one' ? 'What you change here is for this one alone.' : reach === 'later' ? 'The ones before it stay as they were.' : 'A new time is for all of them, on their own days.'}</p>
        </>
      )}
      <label className="label" htmlFor="cal-title">Title</label>
      <input ref={titleField} id="cal-title" data-field="title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => line && settle()} placeholder={editing ? 'Coffee with Sam' : 'Coffee, or standup every weekday at 9:30'} maxLength={160} enterKeyHint="done" autoFocus={!editing}
        aria-invalid={tried && !!titleProblem} aria-describedby={tried && titleProblem ? 'cal-title-problem' : undefined} onKeyDown={(e) => isEnter(e) && save()} />
      {tried && titleProblem && <p id="cal-title-problem" className="error" role="alert">{titleProblem}</p>}
      {line && <p className="help" role="status">{read.title}. {oftenSays(read, now, tz)}.</p>}
      <span className="label">Starts</span>
      <div className="cal-when-fields">
        <input className="field num" type="date" aria-label="Start date" data-field="from" value={from.date} onChange={(e) => moveStart({ ...from, date: e.target.value })} />
        <input className="field num" type="time" aria-label="Start time" value={from.time} onChange={(e) => moveStart({ ...from, time: e.target.value })} />
      </div>
      {startsAt && <p className="help">The clocks skip that time that night: it starts at {startsAt}.</p>}
      <span className="label">Ends</span>
      <div ref={ends} className="cal-when-fields">
        <input className="field num" type="date" aria-label="End date" data-field="due" aria-invalid={!!timeProblem} value={to.date} onChange={(e) => setTo({ ...to, date: e.target.value })} />
        <input className="field num" type="time" aria-label="End time" aria-invalid={!!timeProblem} value={to.time} onChange={(e) => setTo({ ...to, time: e.target.value })} />
      </div>
      {timeProblem
        ? <p className="error" role="alert">{timeProblem}</p>
        : start !== null && end !== null && (
          <p className="help">
            {endsAt ? `The clocks skip that time that night: it ends at ${endsAt}. ` : ''}{span(end - start)}{tz ? `, ${zoneName(tz)} time` : ''}
            {twice && other !== null ? `. ${wallTimeLabel(start, tz)} comes twice that night: this is the ${start === twice[0] ? 'first' : 'second'}, ${zoneAt(start, tz)}` : ''}
            {twiceEnd ? `. It ends at the ${end === twiceEnd[0] ? 'first' : 'second'} ${wallTimeLabel(end, tz)}, ${zoneAt(end, tz)}` : ''}
            {(twice && other !== null) || twiceEnd ? '. ' : ''}
            {twice && other !== null && <button type="button" className="cal-link" onClick={useOther}>Use the {start === twice[0] ? 'second' : 'first'}, {zoneAt(other, tz)}</button>}
          </p>
        )}
      {comes && (
        <>
          <label className="label" htmlFor="cal-often">Comes back</label>
          <div className="cal-chips" role="group" aria-label="How often it comes back">
            {['Once', ...oftenPicks(read.start ?? now, tz)].map((x) => <button key={x} type="button" className="cal-chip pick" aria-pressed={x === 'Once' ? !often.trim() : often.trim().toLowerCase() === x.toLowerCase()} onClick={() => { tap(); setOften(x === 'Once' ? '' : x) }}>{x[0].toUpperCase() + x.slice(1)}</button>)}
          </div>
          <input ref={oftenField} id="cal-often" data-field="often" className="field cal-often" value={often} onChange={(e) => setOften(e.target.value)} onBlur={settle} placeholder="Or say it: every 2 weeks on tue" enterKeyHint="done" autoCapitalize="none" autoComplete="off" aria-invalid={!!oftenProblem} onKeyDown={(e) => isEnter(e) && (e.target as HTMLInputElement).blur()} />
          {oftenProblem ? <p className={tried ? 'error' : 'help'} role="status">{oftenProblem}</p> : read.repeat && !line && <p className="help" role="status">{oftenSays(read, now, tz)}.</p>}
          {read.repeat && !line && (
            <>
              <span className="label">Until</span>
              <Seg label="Until when it comes" value={until.kind} options={[['never', 'No end'], ['day', 'A day'], ['times', 'So many']]} onChange={(kind) => setUntil({ ...until, kind })} />
              {until.kind === 'day' && <input className="field num cal-until" type="date" aria-label="The last day it may come" value={until.day} onChange={(e) => setUntil({ ...until, day: e.target.value })} />}
              {until.kind === 'times' && <input className="field num cal-until" inputMode="numeric" aria-label="How many times it comes" placeholder="10 times" value={until.times} onChange={(e) => setUntil({ ...until, times: e.target.value.replace(/\D/g, '').slice(0, 3) })} />}
            </>
          )}
        </>
      )}
      <label className="label" htmlFor="cal-note">Note</label>
      <textarea id="cal-note" data-field="note" className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={400} rows={2} />
      <div className="btn-row cal-form-actions">
        <button type="button" className="btn white" data-field="go" onClick={save}>{editing && !gone ? 'Save' : editing ? 'Save it again' : 'Add event'}</button>
      </div>
    </Sheet>
  )
}

/** What one of the plan's troubles is, in words: how late it finishes, or how much is still to place. */
function troubleWords(t: Trouble, late: boolean, tz: string): string {
  const due = t.entry.due != null ? `, ${dayTimeLabel(t.entry.due, tz)}` : ''
  const length = lengthLabel(t.minutes * MIN)
  if (t.noWork) return late ? `No blocked hours before its due${due}: ${length} still to place` : `No blocked hours before the plan ends: ${length} still to place`
  if (!late) return `${length} still to place`
  return t.kind === 'past-due' ? `Finishes ${length} past its due${due}` : `No room before its due${due}: ${length} still to place`
}

function TroublesSheet({ trouble, tz, horizonEnd, onClose, onOpen, onPlan }: {
  trouble: Troubles; tz: string; horizonEnd: number | null; onClose: () => void; onOpen: (entryId: string) => void; onPlan: () => void
}) {
  const s = useWhileUp(useMayorly())
  trouble = useWhileUp(trouble)
  // A row opens its entry (its due, its estimate, its blocks); Start puts it on the desk.
  const row = (t: Trouble, late: boolean) => (
    <div key={t.entryId} className="row">
      <button type="button" className="row-main cal-row-open" onClick={() => onOpen(t.entryId)}>
        <span className="row-title">{t.entry.title}</span>
        <span className="row-sub wrap">{troubleWords(t, late, tz)}</span>
      </button>
      {runningOn(s, t.entryId)
        ? <span className="row-end">On the desk</span>
        : <button type="button" className="btn cal-row-btn" onClick={() => { onClose(); startFromCalendar(t.entryId) }}><Play size={14} weight="fill" />Start</button>}
    </div>
  )
  return (
    <Sheet title="The plan" short onClose={onClose}>
      {trouble.late.length > 0 && (
        <>
          <h3 className="section-title cal-first">Late</h3>
          <div className="list">
            {trouble.late.map((t) => row(t, true))}
          </div>
        </>
      )}
      {trouble.waiting.length > 0 && (
        <>
          <h3 className={`section-title ${trouble.late.length ? '' : 'cal-first'}`}>Waiting past the plan{horizonEnd ? `, which ends ${shortDate(addDays(horizonEnd, -1, tz), tz)}` : ''}</h3>
          <div className="list">{trouble.waiting.map((t) => row(t, false))}</div>
        </>
      )}
      {trouble.late.length === 0 && trouble.waiting.length === 0
        ? <p className="empty">Everything fits the plan.</p>
        : <p className="help">Tap one to move its due or change its estimate. Or plan further ahead, or start one now.</p>}
      {[...trouble.late, ...trouble.waiting].some((t) => t.noWork) && <p className="help">Tasks for work go only in your blocked hours. Set them, or block a day again, in How the plan is made.</p>}
      <div className="btn-row"><button type="button" className="btn" onClick={onPlan}><SlidersHorizontal size={16} />How the plan is made</button></div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ how the plan is made

const RANGES: [number, string][] = [[1, 'Today'], [2, '2 days'], [7, 'A week'], [14, '2 weeks']]
const MODES: [PlanMode, string][] = [['done', 'Get it done'], ['rotate', 'Rotate']]
const WEEK_BEGINS: [WeekBegins, string][] = [['system', 'Region'], ['sunday', 'Sun'], ['monday', 'Mon'], ['saturday', 'Sat']]

/** One window a day, as the desktop's grid edits it; extra windows a clerk's request added are kept. */
function HoursList({ name, hours, fresh, onChange }: { name: string; hours: HoursWindow[][]; fresh: HoursWindow; onChange: (h: HoursWindow[][]) => void }) {
  const names = weekdayNames()
  const setDay = (d: number, w: HoursWindow | null) => onChange(hours.map((list, i) => (i === d ? (w ? [w, ...list.slice(1)] : []) : list)))
  return (
    <div className="list">
      {names.map((_, i) => {
        const d = (firstWeekday() + i) % 7
        const day = names[d]
        const w = hours[d]?.[0]
        return (
          <div key={day} className="row cal-hours">
            <span className="cal-hours-day">{day}</span>
            {w ? (
              <span className="cal-hours-times">
                <input type="time" className="cal-time num" aria-label={`${name}, ${day}, from`} value={hhmm(w.start)} onChange={(e) => { const m = minutesOf(e.target.value); if (Number.isFinite(m)) setDay(d, { start: m, end: Math.max(m + 15, w.end) }) }} />
                <span className="cal-hours-to">to</span>
                <input type="time" className="cal-time num" aria-label={`${name}, ${day}, to`} value={hhmm(w.end)} onChange={(e) => { const m = minutesOf(e.target.value); if (Number.isFinite(m) && m >= 15) setDay(d, { start: Math.min(w.start, m - 15), end: m }) }} />
              </span>
            ) : (
              <span className="cal-hours-times off">Off</span>
            )}
            <Toggle label={`${name} on ${day}`} on={!!w} onChange={(on) => setDay(d, on ? fresh : null)} />
          </div>
        )
      })}
    </div>
  )
}

function PlanSheet({ onClose }: { onClose: () => void }) {
  const s = useMayorly()
  const c = s.settings.calendar
  // Each change goes on top of the settings as they are now, so two quick ones never undo each other.
  const set = (patch: Partial<typeof c>) => act({ type: 'settings/update', patch: { calendar: { ...current().settings.calendar, ...patch } } })
  const setWork = (patch: Partial<WorkSchedule>) => {
    const was = current().settings.calendar
    const work = { ...was.work, ...patch }
    // The first day blocked: the ledgers for paid work are the likely work ledgers, as on the desktop.
    if (patch.hours && work.ledgerIds.length === 0 && !was.work.hours.some((d) => d.length)) work.ledgerIds = current().ledgers.filter((l) => l.pays === false).map((l) => l.id)
    set({ work })
  }
  const toggleLedger = (id: string) => {
    const ids = current().settings.calendar.work.ledgerIds
    setWork({ ledgerIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] })
  }
  const work = hasWork(s)
  // What Keep it off the calendar took out of the plan, to put back. One put back stays in the
  // list while the sheet is open, saying where the plan put it, with Undo there: a toast would sit
  // under this sheet, and a row that vanished would move the rest.
  const [back, setBack] = useState<string[]>([])
  const off = openFlow(s).filter((e) => e.offCalendar || back.includes(e.id))
  const putBack = (e: Entry) => {
    tap()
    act({ type: 'entry/update', id: e.id, patch: { offCalendar: false } })
    setBack((b) => [...b, e.id])
  }
  const keepOff = (e: Entry) => {
    tap()
    act({ type: 'entry/update', id: e.id, patch: { offCalendar: true } })
    setBack((b) => b.filter((id) => id !== e.id))
  }
  /** Where the plan put an entry back, once it has (a replan follows a quarter of a second later). */
  const placedAt = (e: Entry) => {
    const first = s.calendar.blocks.filter((b) => b.entryId === e.id).sort((a, b) => a.start - b.start)[0]
    return first ? `Back on the calendar, ${dayTimeLabel(first.start, c.tz)}` : 'Back on the calendar'
  }
  return (
    <Sheet title="How the plan is made" onClose={onClose}>
      <p className="help cal-first">Mayorly lays your open entries out on the calendar from these. They are the same on your computers{c.tz ? `, in ${zoneName(c.tz)} time` : ''}.</p>
      <h3 className="section-title">Plan ahead</h3>
      <Seg label="How far ahead the plan reaches" options={RANGES} value={c.horizonDays} onChange={(horizonDays) => set({ horizonDays })} />
      <p className="help">{RANGES.some(([d]) => d === c.horizonDays) ? 'What does not fit waits for the days after.' : `${c.horizonDays} days, today included.`}</p>
      <h3 className="section-title">A week begins on</h3>
      <Seg label="The day a week begins on" options={WEEK_BEGINS} value={c.weekBegins} onChange={(weekBegins) => set({ weekBegins })} />
      <h3 className="section-title">Order</h3>
      <Seg label="Planning order" options={MODES} value={c.mode} onChange={(mode) => set({ mode })} />
      <p className="help">{c.mode === 'rotate' ? 'One entry from each ledger in turn, then the rest. Up next goes first. A turn can delay a due.' : "Earliest due first, up next ahead of all, then the flow's order."}</p>
      <h3 className="section-title">Sessions</h3>
      <div className="list">
        <SettingRow title="Shortest"><Stepper label="shortest session" value={c.sessionMin} min={5} max={480} step={5} unit="min" onChange={(n) => set({ sessionMin: n, sessionMax: Math.max(n, current().settings.calendar.sessionMax) })} /></SettingRow>
        <SettingRow title="Longest"><Stepper label="longest session" value={c.sessionMax} min={5} max={480} step={5} unit="min" onChange={(n) => set({ sessionMax: n, sessionMin: Math.min(n, current().settings.calendar.sessionMin) })} /></SettingRow>
        <SettingRow title="Keep placing past a due" sub="Marked late. Off, what cannot fit before its due waits."><Toggle label="Keep placing past a due" on={c.spill} onChange={(spill) => set({ spill })} /></SettingRow>
        <SettingRow title="Plan by how long things really take" sub={usualTimesSaid(s)}><Toggle label="Plan by how long things really take" on={c.asTaken} onChange={(asTaken) => set({ asTaken })} /></SettingRow>
      </div>
      <p className="help">Planned time comes in sessions, back to back. An entry without an estimate gets the shortest.</p>
      <h3 className="section-title">Your hours</h3>
      <HoursList name="Your hours" hours={c.hours} fresh={{ start: 9 * 60, end: 17 * 60 }} onChange={(hours) => set({ hours })} />
      <p className="help">When your own entries may be planned{work ? ', outside the blocked hours' : ''}.</p>
      <h3 className="section-title">Blocked hours</h3>
      <HoursList name="Blocked" hours={c.work.hours} fresh={{ start: 9 * 60, end: 17 * 60 }} onChange={(hours) => setWork({ hours })} />
      <p className="help">{BLOCKED_HELP} To free a single day, tap its Blocked chip at the top of that day.</p>
      {work && (
        <>
          <span className="label cal-label">Planning tasks from work ledgers</span>
          <Seg label="Where tasks for work are planned" options={WORK_TASKS} value={c.work.tasks} onChange={(tasks) => setWork({ tasks })} />
          <p className="help">{WORK_TASKS_HELP[c.work.tasks]}</p>
          {c.work.tasks !== 'around' && <div className="cal-work-ledgers" role="group" aria-label="Work ledgers">
            {s.ledgers.map((l) => (
              <button key={l.id} type="button" className="cal-chip pick" aria-pressed={c.work.ledgerIds.includes(l.id)} onClick={() => toggleLedger(l.id)}>
                <i className="dot" style={{ background: colorOf(l) }} aria-hidden /><span>{l.name}</span>
              </button>
            ))}
          </div>}
          {c.work.tasks !== 'around' && c.work.ledgerIds.length === 0 && <p className="help">{c.work.tasks === 'inside' ? 'No ledger chosen: the blocked hours stay empty on the plan.' : 'No ledger chosen: everything is planned.'}</p>}
          <div className="list cal-gap">
            <SettingRow title="Nothing blocked on US federal holidays"><Toggle label="Nothing blocked on US federal holidays" on={c.work.usHolidays} onChange={(usHolidays) => setWork({ usHolidays })} /></SettingRow>
          </div>
        </>
      )}
      {off.length > 0 && (
        <>
          <h3 className="section-title">Off the calendar</h3>
          <div className="list">
            {off.map((e) => (
              <div key={e.id} className="row">
                <span className="row-main">
                  <span className="row-title">{e.title}</span>
                  {!e.offCalendar && <span className="row-sub wrap" role="status">{placedAt(e)}</span>}
                </span>
                {e.offCalendar
                  ? <button type="button" className="btn cal-row-btn" onClick={() => putBack(e)}>Put back</button>
                  : <button type="button" className="btn cal-row-btn" onClick={() => keepOff(e)}>Undo</button>}
              </div>
            ))}
          </div>
          <p className="help">The plan never places these. Put one back and it gets time again.</p>
        </>
      )}
    </Sheet>
  )
}
