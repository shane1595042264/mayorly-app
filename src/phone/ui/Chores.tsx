import { useEffect, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowCounterClockwise, CaretRight, Check, Plus, Repeat, SunHorizon, Trash } from '@phosphor-icons/react'
import {
  addDays, askedChore, choreDue, choreFinish, choreFor, choreSet, choresAhead, choresDone, choresNow, choresOf, choreTitle, choreToday,
  type Chore, type ChoreRepeat,
} from '@core/index'
import { choreLine, choreRefused, choresFrom, dayText, doneText, everyN, everyText, isList, nextText, REPEAT_KINDS, repeatKind, repeatOf, repeatText, turnDay, WEEKDAYS, type When } from '../../shared/chores'
import { REST_COLOR } from '../../shared/impact'
import { isEnter } from '../../shared/ime'
import { useLeave } from '../../renderer/src/lib/useLeave'
import { captured, tap } from '../feel'
import { act, actAll, current, useMayorly, useNow } from '../store'
import { showToast } from '../toast'
import { spring } from './motion'
import { Seg, Sheet, Stepper, useOpen } from './parts'

// The chores, the Ledgers tab's other side: what there is to do around the house now, which the rests pick from, and
// what comes up later. The same list as the deck's Chores tab, and the same reader of "clean the bathroom every Sunday".
// A tap on the circle is done, one on the words opens the chore.

const finish = (c: Chore) => {
  const s = current()
  const [at, tz] = [Date.now(), s.settings.calendar.tz]
  act({ type: 'chore/done', id: c.id })
  const done = current().chores.find((x) => x.id === c.id)?.doneAt
  showToast(doneText(choreFinish(c, at, tz), choreToday(s, at)), {
    name: c.title, undo: () => act({ type: 'chore/done', id: c.id, done: false }), still: () => current().chores.some((x) => x.id === c.id && x.doneAt === done && x.removedAt === null),
  })
}
const later = (c: Chore) => {
  const today = choreToday(current(), Date.now())
  const [was, on] = [c.due ?? null, choreDue(c, today)]
  const due = on ? addDays(today, 1) : today
  tap()
  act({ type: 'chore/update', id: c.id, due })
  showToast(on ? `Not today: ${c.title}. Back tomorrow.` : `On the list now: ${c.title}.`, {
    name: c.title, undo: () => act({ type: 'chore/update', id: c.id, due: was }), still: () => choresOf(current()).some((x) => x.id === c.id),
  })
}
const remove = (c: Chore) => {
  tap()
  act({ type: 'chore/remove', id: c.id })
  showToast(`Took ${c.title} off the list.`, {
    name: c.title,
    undo: () => {
      const no = choreRefused(c.title, choresOf(current()))
      if (no) showToast(no)
      else act({ type: 'chore/restore', id: c.id })
    },
    still: () => current().chores.some((x) => x.id === c.id && x.removedAt !== null),
  })
}

export function Chores() {
  const s = useMayorly()
  const now = useNow(30_000)
  const today = choreToday(s, now)
  const [list, ahead, done] = [choresNow(s, now), choresAhead(s, now), choresDone(s, now)]
  const [open, show, close] = useOpen<string>()
  const chore = open && choresOf(s).find((c) => c.id === open.it)
  const { on, pick } = s.settings.chores
  const asked = askedChore(s)
  const nextUp = !asked && on && pick === 'order' ? choreFor(s, now)?.id : undefined
  const row = (c: Chore) => {
    const tag = asked?.chore?.id === c.id && !asked.done ? 'This rest' : nextUp === c.id ? 'Next rest' : null
    return (
      <motion.div key={c.id} layout="position" className={`row chore-line ${choreDue(c, today) ? '' : 'is-ahead'}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.16 } }} transition={spring}>
        <button type="button" className="chore-tick" aria-label={`Done: ${c.title}`} onClick={() => finish(c)}><i><Check size={15} weight="bold" /></i></button>
        <button type="button" className="chore-open" onClick={() => { tap(); show(c.id) }}>
          <span className="row-main">
            <span className="row-title">{c.title}</span>
            {c.repeat && <span className="row-sub"><Repeat size={12} aria-hidden /> {repeatText(c.repeat)}</span>}
          </span>
          <span className="row-end">{tag ? <b>{tag}</b> : !choreDue(c, today) && dayText(c.due!, today)}<CaretRight size={16} /></span>
        </button>
      </motion.div>
    )
  }
  return (
    <div className="chores" style={{ '--rest': REST_COLOR } as CSSProperties}>
      <Composer today={today} />
      <h2 className="section-title">To do</h2>
      <div className="list">
        <AnimatePresence initial={false} mode="popLayout">{list.map(row)}</AnimatePresence>
        {list.length === 0 && <p className="empty">{ahead.length ? `Nothing left to do. ${ahead[0].title} comes up ${nextText(ahead[0], today)}.` : done.length ? 'Nothing left to do.' : 'No chores yet. Write one, or paste a list, one a line.'}</p>}
      </div>
      {ahead.length > 0 && (
        <>
          <h2 className="section-title">Coming up</h2>
          <div className="list"><AnimatePresence initial={false} mode="popLayout">{ahead.map(row)}</AnimatePresence></div>
        </>
      )}
      {done.length > 0 && (
        <>
          <h2 className="section-title">Done today</h2>
          <div className="list">
            {done.map((c) => (
              <div key={c.id} className="row chore-line is-done">
                <span className="chore-tick"><i><Check size={15} weight="bold" /></i></span>
                <span className="row-main"><span className="row-title">{c.title}</span></span>
                <button type="button" className="btn" aria-label={`Not done: ${c.title}`} onClick={() => act({ type: 'chore/done', id: c.id, done: false })}><ArrowCounterClockwise size={16} /></button>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="help" style={{ paddingTop: 14 }}>{on ? `When a rest starts it asks for one of these, ${pick === 'order' ? 'each in turn' : pick === 'random' ? 'at random' : 'and you pick which'}. ` : 'Rests do not ask for a chore now; Settings turns that on. '}One time is off the list once it is done. One that repeats comes back on its day and stays until it is done.</p>
      <AnimatePresence>{open && chore && <ChoreSheet key={`chore-${open.n}`} c={chore} today={today} onClose={close} />}</AnimatePresence>
    </div>
  )
}

/** The line, and how often it comes up under it as soon as there is one: what the words say, until you pick it yourself. */
function Composer({ today }: { today: string }) {
  const [draft, setDraft] = useState('')
  const [picked, setPicked] = useState<When | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const line = choreLine(draft, today)
  const when: When = picked ?? line.when ?? { repeat: null }
  const is = choreSet(when.repeat, when.due, today)
  const add = (text: string) => {
    const r = choresFrom(text, choresOf(current()), today)
    actAll(r.add.map((x) => ({ type: 'chore/add', title: x.title, ...(picked ?? x.when ?? {}) })))
    if (r.add.length) captured()
    setNote(r.note)
    if (r.add.length > 0 || !choreTitle(text)) {
      setDraft('')
      setPicked(null)
    }
  }
  return (
    <div className="chore-new">
      <input
        className="field" value={draft} placeholder="Clean the bathroom every Sunday" aria-label="A new chore" enterKeyHint="done" autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => isEnter(e) && draft.trim() && add(draft)}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text')
          if (!isList(text)) return
          e.preventDefault()
          add(text)
        }}
      />
      {draft.trim() !== '' && (
        <motion.div className="chore-how" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <RepeatPicker value={when.repeat} due={is.due ?? null} today={today} onChange={(w) => setPicked({ ...when, ...w })} />
          <p className="help">{when.repeat ? `${repeatText(when.repeat)}, first ${nextText(is, today) || 'today'}.` : `One time${is.due ? `, on the list ${nextText(is, today)}` : ''}.`}</p>
          <button type="button" className="btn" onClick={() => add(draft)}><Plus size={16} />Add</button>
        </motion.div>
      )}
      {note && <p className="help" role="status">{note}</p>}
    </div>
  )
}

/** One time, or every so often on its days, and the day it is on the list from. */
function RepeatPicker({ value: r, due, today, onChange }: { value: ChoreRepeat | null; due: string | null; today: string; onChange: (w: When) => void }) {
  const day = due && due > today ? due : today
  // A year may be typed digit by digit: what is in the box counts only once it is such a day.
  const [v, setV] = useState(day)
  useEffect(() => setV(day), [day])
  return (
    <div className="repeat">
      <Seg label="How often" value={repeatKind(r)} options={REPEAT_KINDS.map((k) => [k.id, k.label])} onChange={(k) => { if (k === repeatKind(r)) return; tap(); onChange({ repeat: repeatOf(k, today), due: undefined }) }} />
      {r?.every === 'week' && (
        <div className="weekdays" role="group" aria-label="On these days">
          {WEEKDAYS.map((d, i) => <button key={d} type="button" aria-pressed={r.days.includes(i)} aria-label={d} onClick={() => { tap(); onChange({ repeat: turnDay(r, i), due: undefined }) }}>{d.slice(0, 2)}</button>)}
        </div>
      )}
      <div className="list">
        {r?.every === 'month' && <div className="row"><span className="row-main"><span className="row-title">{r.day === 31 ? 'On the last day' : 'On day'}</span></span><Stepper label="day of the month" value={r.day} min={1} max={31} onChange={(n) => onChange({ repeat: { ...r, day: n }, due: undefined })} /></div>}
        {r && <div className="row"><span className="row-main"><span className="row-title">Every {everyText(r)}</span></span><Stepper label={`${r.every}s between`} value={r.n} min={1} max={r.every === 'day' ? 90 : r.every === 'week' ? 12 : 24} onChange={(n) => onChange({ repeat: everyN(r, n), due: undefined })} /></div>}
        <label className="row"><span className="row-main"><span className="row-title">On the list from</span></span>
          <input className="chore-date num" type="date" min={today} value={v} onBlur={() => setV(day)} onChange={(e) => { setV(e.target.value); if (e.target.value >= today) onChange({ repeat: r, due: e.target.value }) }} />
        </label>
      </div>
    </div>
  )
}

function ChoreSheet({ c, today, onClose }: { c: Chore; today: string; onClose: () => void }) {
  const [v, setV] = useState(c.title)
  const [no, setNo] = useState<string | null>(null)
  useEffect(() => setV(c.title), [c.title])
  const keep = () => {
    const title = choreTitle(v)
    if (title === c.title) return
    const refused = title ? choreRefused(title, choresOf(current()), c.id) : null
    if (title && !refused) act({ type: 'chore/update', id: c.id, title })
    else setV(c.title)
    setNo(refused)
  }
  useLeave(keep)
  const on = choreDue(c, today)
  const go = (what: (c: Chore) => void) => { onClose(); what(c) }
  return (
    // Its head's button only closes it: Done here is the chore's.
    <Sheet title={c.title} done="Close" onClose={onClose}>
      <div style={{ '--rest': REST_COLOR } as CSSProperties}>
      <div className="menu">
        <button type="button" onClick={() => go(finish)}><Check size={20} />Done</button>
        <button type="button" onClick={() => go(later)}><SunHorizon size={20} />{on ? 'Not today' : 'Put it on the list now'}</button>
      </div>
      <span className="label">What it is</span>
      <input className="field" value={v} aria-label="What the chore is" enterKeyHint="done" autoComplete="off" onChange={(e) => setV(e.target.value)} onBlur={keep} onKeyDown={(e) => isEnter(e) && e.currentTarget.blur()} />
      {no && <p className="error" role="status">{no}</p>}
      <span className="label">How often</span>
      <RepeatPicker value={c.repeat ?? null} due={c.due ?? null} today={today} onChange={(w) => act({ type: 'chore/update', id: c.id, ...w })} />
      <div className="menu" style={{ marginTop: 14 }}>
        <button type="button" className="danger" onClick={() => go(remove)}><Trash size={20} />Take it off the list</button>
      </div>
      </div>
    </Sheet>
  )
}
