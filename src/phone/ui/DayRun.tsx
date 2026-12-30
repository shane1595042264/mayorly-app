import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform, type PanInfo } from 'motion/react'
import { ArrowCounterClockwise, ArrowLeft, ArrowRight, CalendarBlank, Check, Moon, Play, Trash } from '@phosphor-icons/react'
import { entryTomatoes, toClose, todayOf, tomatoLabel, tomorrowIn, toPlan, type Entry, type MayorlyState } from '@core/index'
import { answered, cardFacts, closed, planned, whyAsked, type Answer, type Run } from '../../shared/dayrun'
import { backFrom, changedIn } from '../../shared/changed'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { closeDay, useDay } from '../dayrun'
import { onFeel, tap } from '../feel'
import { act, actAll, current, deviceId, useMayorly, useNow } from '../store'
import { Sheet, Tomato } from './parts'

// The two minutes that make a day, with a thumb: one card at a time, thrown to the right for today and to the left for
// tomorrow, or a button for the rest. In the evening what is left goes to another day, and the day is over. Each answer
// can be taken back, and nothing here counts, praises or scolds.

/** So far, or so fast, and the card is thrown. */
const FAR = 90
const FAST = 500

export function DayHost() {
  const open = useDay()
  useEffect(() => onFeel((f) => { if (f === 'start') closeDay() }), [])
  return <AnimatePresence>{open && <DaySheet key={`day-${open.n}`} kind={open.kind} />}</AnimatePresence>
}

function DaySheet({ kind }: { kind: Run }) {
  const s = useMayorly()
  const now = useNow(10_000)
  const plan = kind === 'plan'
  const [ids] = useState(() => (plan ? toPlan : toClose)(current(), Date.now()).map((e) => e.id))
  const [at, setAt] = useState(0)
  const [went, setWent] = useState<Answer>('today')
  const open = (id: string) => s.entries.find((e) => e.id === id && e.doneAt === null)
  // One that is done or gone meanwhile, here or elsewhere, is not asked about.
  let i = at
  while (i < ids.length && !open(ids[i])) i++
  const e = i < ids.length ? open(ids[i])! : null
  const left = ids.slice(i).filter(open)
  const [taken, setTaken] = useState<{ i: number; was: MayorlyState | null; is: MayorlyState | null }[]>([])

  const did = (run: () => boolean, a: Answer, to: number) => {
    const was = current()
    const acted = run()
    setTaken((t) => [...t, { i, was: acted ? was : null, is: acted ? current() : null }])
    setWent(a)
    setAt(to)
    if (!acted) tap()
  }
  const answer = (a: Answer) => {
    if (!e) return
    did(() => { const x = answered(current(), e.id, a, Date.now()); if (x) act(x); return !!x }, a, i + 1)
  }
  const all = () => did(() => { act({ type: 'entry/batch', ids: left, to: { day: tomorrowIn(Date.now(), s.settings.calendar.tz) } }); return true }, 'tomorrow', ids.length)
  const back = () => {
    const last = taken.at(-1)
    if (!last) return
    // Only what that answer changed, and only where it still is as it was left.
    const changed = last.was && last.is ? changedIn(last.was, last.is, Date.now()) : null
    if (changed) actAll(backFrom(changed, current(), { now: Date.now(), newId: () => crypto.randomUUID(), random: Math.random, device: deviceId() }, true).actions)
    else tap()
    setTaken((t) => t.slice(0, -1))
    setAt(last.i)
  }
  const today = todayOf(s, now)
  const finish = () => {
    if (plan) act({ type: 'desk/deploy', mode: 'blitz', today: true })
    else if (current().desk.status !== 'idle') act({ type: 'desk/standDown' })
    closeDay()
  }
  const says = (a: Answer, icon: ReactNode, label: string, main = false) => <button type="button" className={`btn ${main ? 'white' : ''}`} onClick={() => answer(a)}>{icon}{label}</button>

  return (
    <Sheet title={plan ? 'Plan the day' : 'Close the day'} className="day-sheet" short onClose={closeDay} action={taken.length > 0 ? <button type="button" className="btn icon-btn" aria-label="The one before, as it was" onClick={back}><ArrowCounterClockwise size={18} /></button> : undefined}>
      <div className="day-bar" aria-hidden><i style={{ transform: `scaleX(${ids.length ? Math.min(1, i / ids.length) : 1})` }} /></div>
      <div className="day-stage" aria-live="polite">
        <AnimatePresence mode="popLayout" custom={went} initial={false}>
          {e
            ? <Card key={e.id} s={s} e={e} now={now} count={left.length} went={went} plan={plan} answer={answer} />
            : <motion.article key="end" className="day-card" initial={{ opacity: 0.3, y: 22 }} animate={{ opacity: 1, y: 0 }}>{plan ? <Planned s={s} now={now} /> : <Closed s={s} now={now} />}</motion.article>}
        </AnimatePresence>
      </div>
      {e ? (
        <>
          <div className="day-says" role="group" aria-label={`${e.title}: when`}>
            {plan ? says('tomorrow', <ArrowLeft size={18} />, 'Tomorrow') : says('leave', <ArrowLeft size={18} />, 'Leave it')}
            {plan ? says('today', <ArrowRight size={18} />, 'Today', true) : says('tomorrow', <ArrowRight size={18} />, 'Tomorrow', true)}
            {says('week', <CalendarBlank size={18} />, 'Next week')}
            {plan ? says('leave', <CalendarBlank size={18} />, 'Not now') : says('done', <Check size={18} />, 'Done already')}
            {plan && says('done', <Check size={18} />, 'Done already')}
            {says('delete', <Trash size={18} />, 'Delete')}
          </div>
          {!plan && left.length > 1 && <button type="button" className="btn day-all" onClick={all}>All {left.length} to tomorrow</button>}
        </>
      ) : (
        <div className="day-says is-end">
          {plan
            ? today.late.length + today.today.length > 0 && <button type="button" data-field="go" className="btn white" onClick={finish}><Play size={18} weight="fill" />Start on today</button>
            : <button type="button" data-field="go" className="btn white" onClick={finish}><Moon size={18} />{s.desk.status === 'idle' ? 'Done for today' : 'Stand down, done for today'}</button>}
        </div>
      )}
    </Sheet>
  )
}

const SIDE: Record<Answer, number> = { today: 1, tomorrow: -1, week: 0, leave: 0, done: 0, delete: 0 }

function Card({ s, e, now, count, went, plan, answer }: { s: MayorlyState; e: Entry; now: number; count: number; went: Answer; plan: boolean; answer: (a: Answer) => void }) {
  const reduce = useReducedMotion()
  const l = s.ledgers.find((x) => x.id === e.ledgerId)
  const why = whyAsked(s, e, now)
  const has = cardFacts(s, e, now)
  const crop = entryTomatoes(s, e.id, now)
  const [right, leftward]: [Answer, Answer] = plan ? ['today', 'tomorrow'] : ['tomorrow', 'leave']
  const x = useMotionValue(0)
  const onRight = useTransform(x, [20, FAR], [0, 1])
  const onLeft = useTransform(x, [-FAR, -20], [1, 0])
  const thrown = useRef(false)
  const end = (_: unknown, p: PanInfo) => {
    const to = p.offset.x > FAR || p.velocity.x > FAST ? right : p.offset.x < -FAR || p.velocity.x < -FAST ? leftward : null
    if (!to || thrown.current) return
    thrown.current = true
    answer(to)
  }
  const WORDS: Partial<Record<Answer, string>> = { today: 'Today', tomorrow: 'Tomorrow', leave: 'Leave it' }
  return (
    <motion.article
      className="day-card is-thrown" style={{ x, ...({ '--rest': THEME_COLORS[l?.theme ?? 'amber'] } as CSSProperties) }}
      drag="x" dragDirectionLock dragSnapToOrigin dragElastic={0.9} dragConstraints={{ left: 0, right: 0 }} onDragEnd={end}
      onPointerDown={(ev) => ev.stopPropagation()}
      custom={went}
      variants={{
        from: reduce ? { opacity: 0 } : { opacity: 0, y: 26 },
        here: { opacity: 1, y: 0 },
        // Off to the side it was thrown to; from a button, to the side that answer is on.
        gone: (a: Answer) => (reduce ? { opacity: 0 } : { opacity: 0, x: SIDE[a] * (plan ? 1 : -1) * 340, y: SIDE[a] ? 0 : -40, transition: { duration: 0.2 } }),
      }}
      initial="from" animate="here" exit="gone" transition={{ type: 'spring', stiffness: 560, damping: 38 }}
    >
      <motion.b className="day-to is-right" style={{ opacity: onRight }} aria-hidden>{WORDS[right]}</motion.b>
      <motion.b className="day-to is-left" style={{ opacity: onLeft }} aria-hidden>{WORDS[leftward]}</motion.b>
      <p className="day-top"><i className="dot" aria-hidden />{l?.name ?? 'Tray'}<span className="num">{count} to go</span></p>
      <h3>{e.title}</h3>
      <p className={`day-why ${why.late ? 'is-late' : ''}`}>{why.text}</p>
      <p className="day-facts num">{has.estimate}{has.spent && `, ${has.spent} in`}{crop >= 0.1 && <span className="day-crop"><Tomato />{tomatoLabel(crop)}<span className="sr-only"> tomatoes</span></span>}{has.steps && `, ${has.steps}`}</p>
      {!!e.notes?.trim() && <p className="day-notes">{e.notes.slice(0, 240)}</p>}
    </motion.article>
  )
}

function Planned({ s, now }: { s: MayorlyState; now: number }) {
  const { title, why, tasks, events } = planned(s, now)
  return (
    <>
      <h3>{title}</h3>
      <p className="day-why">{why}</p>
      <ol className="day-list">
        {tasks.slice(0, 7).map((e) => <li key={e.id}><i className="dot" style={{ background: THEME_COLORS[s.ledgers.find((l) => l.id === e.ledgerId)?.theme ?? 'amber'] }} aria-hidden />{e.title}</li>)}
        {tasks.length > 7 && <li>and {tasks.length - 7} more</li>}
      </ol>
      {events.length > 0 && <p className="day-facts">{events.join(' · ')}</p>}
    </>
  )
}

function Closed({ s, now }: { s: MayorlyState; now: number }) {
  const { title, worked, done, tomorrow } = closed(s, now)
  return (
    <>
      <h3>{title}</h3>
      {worked && <p className="day-why">{worked}</p>}
      <ol className="day-list">
        {done.slice(0, 6).map((e) => <li key={e.id}><Check size={15} weight="bold" aria-hidden />{e.title}</li>)}
        {done.length > 6 && <li>and {done.length - 6} more</li>}
      </ol>
      <p className="day-facts">{tomorrow}</p>
    </>
  )
}
