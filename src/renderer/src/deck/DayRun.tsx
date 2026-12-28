import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowCounterClockwise, ArrowDown, ArrowLeft, ArrowRight, CalendarBlank, Check, Moon, Play, SunHorizon, Trash } from '@phosphor-icons/react'
import { cut, entryTomatoes, levelText, placeInShelf, toClose, tomorrowIn, toPlan, todayOf, type Entry, type Id, type MayorlyState } from '@core/index'
import { answered, cardFacts, closed, planned, whyAsked, type Answer, type Run } from '../../../shared/dayrun'
import { todaySaid } from '../../../shared/flowview'
import { bridge } from '../bridge'
import { actionFor, keyLabel, keymapOpen, keysFor, recordUse } from '../lib/keymap'
import { Linked } from '../lib/Linked'
import { sfx } from '../lib/sfx'
import { ledgerVars } from '../lib/themes'
import { dispatch, useNow } from '../store'
import { Tomatoes } from './Tomatoes'

// The two minutes that make a day: in the morning one task at a time, for today or not; in the evening what is left goes
// to another day, and the day is over. Every answer is a key, each can be taken back, and nothing here counts, praises or
// scolds: a task that is put off again is only put off.

export type { Run }
const GOES: Record<Answer, { x: number; y: number }> = { today: { x: 0, y: 70 }, tomorrow: { x: 120, y: 0 }, week: { x: 120, y: -46 }, leave: { x: 0, y: -34 }, done: { x: 0, y: -60 }, delete: { x: -90, y: 24 } }

export function DayRun({ s, kind, back }: { s: MayorlyState; kind: Run; back: () => void }) {
  const now = useNow(5000)
  const tz = s.settings.calendar.tz
  // Whom it asks about is settled as it begins: what is put off meanwhile does not come round again.
  const [ids] = useState(() => (kind === 'plan' ? toPlan : toClose)(s, Date.now()).map((e) => e.id))
  const [at, setAt] = useState(0)
  const [went, setWent] = useState<Answer>('today')
  const byId = useMemo(() => new Map(s.entries.map((e) => [e.id, e])), [s.entries])
  // One that is done or gone meanwhile, here or elsewhere, is not asked about.
  let i = at
  while (i < ids.length && !(byId.get(ids[i])?.doneAt === null)) i++
  const e = i < ids.length ? byId.get(ids[i])! : null
  const answers = useRef<{ i: number; acted: boolean }[]>([])
  const state = useRef({ s, i, e })
  state.current = { s, i, e }

  const answer = (a: Answer, id: Id | undefined = state.current.e?.id) => {
    if (!id) return
    const act = answered(state.current.s, id, a, Date.now())
    if (act) dispatch(act)
    answers.current.push({ i: state.current.i, acted: !!act })
    setWent(a)
    setAt(state.current.i + 1)
    if (a !== 'done') sfx.tick()
  }
  const undo = () => {
    const last = answers.current.pop()
    if (!last) return
    if (last.acted) void bridge.undo()
    setAt(last.i)
    sfx.tick()
  }
  const rest = () => {
    const left = ids.slice(state.current.i).filter((id) => byId.get(id)?.doneAt === null)
    if (!left.length) return
    dispatch({ type: 'entry/batch', ids: left, to: { day: tomorrowIn(Date.now(), tz) } })
    answers.current.push({ i: state.current.i, acted: true })
    setWent('tomorrow')
    setAt(ids.length)
    sfx.tick()
  }
  const finish = () => {
    if (kind === 'plan') {
      const t = todayOf(state.current.s, Date.now())
      if (t.late.length + t.today.length) dispatch({ type: 'desk/deploy', mode: 'blitz', today: true })
    } else if (state.current.s.desk.status !== 'idle') dispatch({ type: 'desk/standDown' })
    back()
  }

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (keymapOpen() || ev.altKey || ev.ctrlKey || ev.metaKey) return
      if ((ev.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return
      const a = actionFor(ev, 'day', state.current.s.settings)
      if (!a) return
      ev.preventDefault()
      ev.stopPropagation()
      recordUse(a)
      const on = state.current.e
      if (a === 'day.back') back()
      else if (a === 'day.undo') undo()
      else if (a === 'day.yes') on ? answer(kind === 'plan' ? 'today' : 'tomorrow') : finish()
      else if (!on) return
      else if (a === 'day.today') answer('today')
      else if (a === 'day.tomorrow') answer('tomorrow')
      else if (a === 'day.week') answer('week')
      else if (a === 'day.leave') answer('leave')
      else if (a === 'day.done') answer('done')
      else if (a === 'day.delete') answer('delete')
      else if (a === 'day.rest' && kind === 'close') rest()
    }
    // Before the deck and the list under it hear the key.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const k = (id: string) => <kbd>{keyLabel(keysFor(id, s.settings)[0] ?? '')}</kbd>
  const say = (id: string, a: Answer, icon: ReactNode, label: string, main = false) => (
    <button type="button" className={`btn day-say ${main ? 'primary' : ''}`} onClick={() => answer(a)}>{icon} {label} {main ? <kbd>{keyLabel('Enter')}</kbd> : k(id)}</button>
  )
  const reduce = useReducedMotion()
  const plan = kind === 'plan'
  const count = ids.filter((id, n) => n >= i && byId.get(id)?.doneAt === null).length

  return (
    <section className="day-run" aria-label={plan ? 'Plan the day' : 'Close the day'}>
      <header className="day-run-head">
        <span>
          <button type="button" className="btn ghost" onClick={back}><ArrowLeft size={16} /> The list</button>
          {answers.current.length > 0 && <button type="button" className="btn ghost day-undo" title="The one before, as it was" onClick={undo}><ArrowCounterClockwise size={14} aria-hidden /> Back one {k('day.undo')}</button>}
        </span>
        <h2 className="caps">{plan ? <SunHorizon size={18} aria-hidden /> : <Moon size={18} aria-hidden />} {plan ? 'Plan the day' : 'Close the day'}</h2>
        <p className="day-run-sum" role="status">{plan || e ? todaySaid(s, now) : ''}</p>
      </header>
      <div className="day-run-bar" aria-hidden><span style={{ transform: `scaleX(${ids.length ? Math.min(1, i / ids.length) : 1})` }} /></div>

      <div className="day-stage">
        <AnimatePresence mode="popLayout" custom={went} initial={false}>
          {e ? (
            <motion.article
              key={e.id}
              className="day-card"
              style={ledgerVars(s.ledgers.find((l) => l.id === e.ledgerId))}
              custom={went}
              variants={{
                from: reduce ? { opacity: 0 } : { opacity: 0, y: 22, scale: 0.97 },
                here: { opacity: 1, x: 0, y: 0, scale: 1 },
                gone: (a: Answer) => (reduce ? { opacity: 0 } : { opacity: 0, x: GOES[a].x, y: GOES[a].y }),
              }}
              initial="from" animate="here" exit="gone"
              transition={{ type: 'spring', stiffness: 620, damping: 38, mass: 0.7 }}
            >
              <Card s={s} e={e} now={now} count={count} />
            </motion.article>
          ) : (
            <motion.article key="end" className="day-card is-end" initial={reduce ? { opacity: 0 } : { opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 34 }}>
              {plan ? <Planned s={s} now={now} /> : <Closed s={s} now={now} />}
            </motion.article>
          )}
        </AnimatePresence>
      </div>

      {e ? (
        <div className="day-says" role="group" aria-label={`${e.title}: when`}>
          {plan ? say('day.today', 'today', <ArrowDown size={16} aria-hidden />, 'Today', true) : say('day.tomorrow', 'tomorrow', <ArrowRight size={16} aria-hidden />, 'Tomorrow', true)}
          {plan ? say('day.tomorrow', 'tomorrow', <ArrowRight size={16} aria-hidden />, 'Tomorrow') : say('day.leave', 'leave', <CalendarBlank size={16} aria-hidden />, 'Leave it')}
          {say('day.week', 'week', <CalendarBlank size={16} aria-hidden />, 'Next week')}
          {plan && say('day.leave', 'leave', <CalendarBlank size={16} aria-hidden />, 'Not now')}
          {say('day.done', 'done', <Check size={16} aria-hidden />, 'Done already')}
          {say('day.delete', 'delete', <Trash size={16} aria-hidden />, 'Delete')}
          {!plan && count > 1 && <button type="button" className="btn day-say" onClick={rest}><ArrowRight size={16} aria-hidden /> All {count} to tomorrow {k('day.rest')}</button>}
        </div>
      ) : (
        <div className="day-says">
          {plan
            ? todayOf(s, now).late.length + todayOf(s, now).today.length > 0 && <button type="button" className="btn primary day-say" onClick={finish}><Play size={16} aria-hidden /> Start on today <kbd>{keyLabel('Enter')}</kbd></button>
            : <button type="button" className="btn primary day-say" onClick={finish}><Moon size={16} aria-hidden /> {s.desk.status === 'idle' ? 'Done for today' : 'Stand down, done for today'} <kbd>{keyLabel('Enter')}</kbd></button>}
          <button type="button" className="btn day-say" onClick={back}>{plan ? 'Not yet' : 'Back to the list'} {k('day.back')}</button>
        </div>
      )}
    </section>
  )
}

function Card({ s, e, now, count }: { s: MayorlyState; e: Entry; now: number; count: number }) {
  const l = s.ledgers.find((x) => x.id === e.ledgerId)
  const why = whyAsked(s, e, now)
  const has = cardFacts(s, e, now)
  return (
    <>
      <p className="day-card-top"><span className="mono">{l?.code ?? 'TRY'}</span> {placeInShelf(s, e, 'The tray')}<span className="day-card-left mono num">{count} to go</span></p>
      <h3><Linked text={e.title} /></h3>
      <p className={`day-card-why ${why.late ? 'is-late' : ''}`}>{why.text}</p>
      <p className="day-card-facts mono num">
        {e.level ? `${levelText(e.level)}, ` : ''}{has.estimate}
        {has.spent && <span>, {has.spent} in <Tomatoes n={entryTomatoes(s, e.id, now)} /></span>}
        {has.steps && <span>, {has.steps}</span>}
      </p>
      {e.notes && <p className="day-card-notes"><Linked text={cut(e.notes, 280)} /></p>}
    </>
  )
}

function Planned({ s, now }: { s: MayorlyState; now: number }) {
  const { title, why, tasks, events } = planned(s, now)
  return (
    <>
      <h3>{title}</h3>
      <p className="day-card-why">{why}</p>
      <ol className="day-card-list">
        {tasks.slice(0, 9).map((e) => <li key={e.id}><span className="mono dim">{s.ledgers.find((l) => l.id === e.ledgerId)?.code ?? 'TRY'}</span> {e.title}</li>)}
        {tasks.length > 9 && <li className="dim">and {tasks.length - 9} more</li>}
      </ol>
      {events.length > 0 && <p className="day-card-facts">{events.join(' · ')}</p>}
    </>
  )
}

function Closed({ s, now }: { s: MayorlyState; now: number }) {
  const { title, worked, done, tomorrow } = closed(s, now)
  return (
    <>
      <h3>{title}</h3>
      {worked && <p className="day-card-why">{worked}</p>}
      <ol className="day-card-list">
        {done.slice(0, 7).map((e) => <li key={e.id}><Check size={13} aria-hidden /> {e.title}</li>)}
        {done.length > 7 && <li className="dim">and {done.length - 7} more</li>}
      </ol>
      <p className="day-card-facts">{tomorrow}</p>
    </>
  )
}
