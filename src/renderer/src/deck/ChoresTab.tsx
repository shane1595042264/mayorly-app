import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowCounterClockwise, Check, Minus, PencilSimple, Plus, Repeat, SunHorizon, Trash } from '@phosphor-icons/react'
import {
  askedChore, choreComes, choreDue, choreFinish, choreFor, choreSet, choresAhead, choresDone, choresNow, choresOf, choreTitle, choreToday,
  type Chore, type ChoreRepeat, type Ledger, type MayorlyState,
} from '@core/index'
import { choreLine, choreRefused, choresFrom, dayText, doneText, everyN, everyText, forgetOf, isList, laterOf, lateText, MISSED, missedHelp, movedBack, nextText, REPEAT_KINDS, repeatKind, repeatOf, repeatText, turnDay, WEEKDAYS, type When } from '../../../shared/chores'
import { REST_COLOR } from '../../../shared/impact'
import { isEnter } from '../../../shared/ime'
import { requestSettings } from '../lib/deckTab'
import { field, lettered } from '../lib/letters'
import { reveal, useListKeys } from '../lib/listkeys'
import { useEscape } from '../lib/marks'
import { sfx } from '../lib/sound'
import { NumberBox } from '../lib/NumberBox'
import { tip } from '../lib/tips'
import { useDraft } from '../lib/useDraft'
import { useLeave } from '../lib/useLeave'
import { current, dispatch, useNow } from '../store'

// The chores (core/chores.ts): what there is to do around the house now, which is what the rests pick from, and what
// comes up later. Most are done once and off the list. A routine comes onto it on its day and stays until it is done,
// overdue once that day has gone by, and what missing it comes to is its own setting: once is enough, or each one missed is
// owed (`adds`). The line says how often in plain words ("clean the bathroom every
// Sunday"), or it is picked under it.

interface Note { text: string; undo?: () => void }

const set = (c: Chore, to: Partial<When> & { off?: string | null; adds?: boolean }) => void dispatch({ type: 'chore/update', id: c.id, ...to })
const CHORE_KEYS = ['list.top', 'list.bottom', 'list.new', 'list.restore', 'list.clear', 'list.later', 'list.delete', 'list.rename'] as const

export function ChoresTab({ s }: { s: MayorlyState }) {
  const now = useNow(30_000)
  const today = choreToday(s, now)
  const list = choresNow(s, now)
  const ahead = choresAhead(s, now)
  const done = choresDone(s, now)
  const rests = s.settings.chores
  const asked = askedChore(s)
  // In turn it is known whose turn is next; shuffled, only once the rest is there.
  const nextUp = !asked && rests.on && rests.pick === 'order' ? choreFor(s, now)?.id : undefined
  const [note, setNote] = useState<Note | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [rename, setRename] = useState({ id: '', n: 0 })
  useEscape([...list, ...ahead].some((c) => c.id === open), () => setOpen(null))

  const finish = (c: Chore) => {
    void dispatch({ type: 'chore/done', id: c.id })
    setNote({ text: doneText(choreFinish(c, Date.now(), s.settings.calendar.tz), today), undo: () => void dispatch({ type: 'chore/done', id: c.id, done: false }) })
    if (open === c.id) setOpen(null)
  }
  const move = (c: Chore, m: ReturnType<typeof laterOf>) => {
    sfx.tick()
    set(c, m.to)
    setNote({ text: m.text, undo: () => set(c, m.back) })
  }
  const later = (c: Chore) => move(c, laterOf(c, today))
  const remove = (c: Chore) => {
    void dispatch({ type: 'chore/remove', id: c.id })
    setNote({
      text: `Took ${c.title} off the list.`,
      undo: () => {
        const no = choreRefused(c.title, choresOf(current()!))
        if (!no) void dispatch({ type: 'chore/restore', id: c.id })
        setNote(no ? { text: no } : null)
      },
    })
  }
  const refile = async (c: Chore, ledgerId: string | null) => {
    sfx.place()
    await dispatch({ type: 'chore/toEntry', id: c.id, ledgerId })
    const back = movedBack(s, current()!)
    setNote({ text: `${c.title} is a task now, in ${s.ledgers.find((l) => l.id === ledgerId)?.name ?? 'the tray'}.`, undo: () => back.forEach((a) => void dispatch(a)) })
  }
  const undo = () => {
    if (!note?.undo) return
    sfx.tick()
    setNote(null)
    note.undo()
  }

  const { sel } = useListKeys([...list, ...ahead].map((c) => c.id), ({ action, id }) => {
    if (action === 'list.new') {
      document.getElementById('chore-add')?.focus()
      return true
    }
    if (action === 'list.restore') {
      undo()
      return true
    }
    const c = choresOf(s).find((x) => x.id === id)
    if (!c) return false
    if (action === 'list.go' || action === 'list.clear') finish(c)
    else if (action === 'list.later') later(c)
    else if (action === 'list.delete') remove(c)
    else if (action === 'list.cues') setOpen((o) => (o === c.id ? null : c.id))
    else if (action === 'list.rename') {
      setOpen(c.id)
      setRename((r) => ({ id: c.id, n: r.n + 1 }))
    } else return false
    return true
  })

  const row = (c: Chore) => (
    <ChoreItem
      key={c.id} c={c} today={today} selected={sel === c.id} open={open === c.id} renameTick={rename.id === c.id ? rename.n : 0}
      tag={asked?.chore?.id === c.id && !asked.done ? 'This rest' : nextUp === c.id ? 'Next rest' : null}
      onDone={() => finish(c)} onLater={() => later(c)} onRemove={() => remove(c)} onOpen={() => setOpen((o) => (o === c.id ? null : c.id))} onForget={() => move(c, forgetOf(c, today))} ledgers={s.ledgers} onRefile={(to) => void refile(c, to)} say={(text) => setNote(text ? { text } : null)}
    />
  )
  return (
    <div className="flow chores" style={{ '--ledger': REST_COLOR } as CSSProperties} {...lettered(true, 'chores', CHORE_KEYS)}>
      <section className="flow-main">
        <Composer s={s} today={today} say={(text) => setNote(text ? { text } : null)} />
        <p className="chores-note" role="status">
          {note && <><span>{note.text}</span>{note.undo && <button type="button" className="btn ghost small" onClick={undo} {...tip('list.restore', 'undo the last thing you did here')}><ArrowCounterClockwise size={13} /> Undo</button>}</>}
        </p>
        <h3 className="side-title caps">To do{list.length > 0 && <span className="mono num dim">{list.length}</span>}</h3>
        {list.length === 0 && (
          <div className="empty">
            <p className="empty-title">{ahead.length || done.length ? 'Nothing left to do.' : 'No chores yet.'}</p>
            <p>{ahead.length ? `${ahead[0].title} comes up ${nextText(ahead[0], today)}.` : done.length ? 'Rests ask for nothing until there is something on the list.' : 'Write one above, or paste a list, one a line. Each rest then asks for one of them, and Done takes it off the list.'}</p>
          </div>
        )}
        <ul className="flow-list">
          <AnimatePresence initial={false} mode="popLayout">{list.map(row)}</AnimatePresence>
        </ul>
        {ahead.length > 0 && (
          <>
            <h3 className="side-title caps">Coming up<span className="mono num dim">{ahead.length}</span></h3>
            <ul className="flow-list is-ahead">
              <AnimatePresence initial={false} mode="popLayout">{ahead.map(row)}</AnimatePresence>
            </ul>
          </>
        )}
      </section>

      <aside className="flow-side">
        <h3 className="side-title caps">Done today</h3>
        {done.length === 0 ? <p className="dim small">Nothing yet, and that is fine.</p> : (
          <ol className="cleared">
            {done.map((c) => (
              <li key={c.id}>
                <Check size={14} weight="bold" aria-hidden />
                <span className="cleared-entry">{c.title}</span>
                <button type="button" className="icon-btn" aria-label={`Not done: ${c.title}`} title="Not done after all" onClick={() => { setNote(null); void dispatch({ type: 'chore/done', id: c.id, done: false }) }}><ArrowCounterClockwise size={14} /></button>
              </li>
            ))}
          </ol>
        )}
        <h3 className="side-title caps">Rests</h3>
        <p className="small chores-rests">
          {rests.on ? `When a rest starts, it asks for one of these, ${rests.pick === 'order' ? 'each in turn' : rests.pick === 'random' ? 'at random' : 'and you pick which'}. ${rests.keep ? 'Done with one, it asks for the next, until the rest is over; one you add meanwhile is asked for too.' : 'One a rest.'} No coins.` : 'Rests do not ask for a chore now.'}
        </p>
        <div className="btn-row">
          {!rests.on && <button type="button" className="btn small" onClick={() => void dispatch({ type: 'settings/update', patch: { chores: { ...rests, on: true } } })}>Ask on rests</button>}
          <button type="button" className="btn small" onClick={() => requestSettings('timer')}>Settings</button>
        </div>
      </aside>
    </div>
  )
}

/** The line, and how often it comes up: what the words say, until you pick it yourself. */
function Composer({ s, today, say }: { s: MayorlyState; today: string; say: (text: string | null) => void }) {
  const [draft, setDraft] = useDraft('chore')
  const [picked, setPicked] = useState<When | null>(null)
  const [adds, setAdds] = useState(false)
  const line = choreLine(draft, today)
  const when: When = picked ?? line.when ?? { repeat: null }
  const is = choreSet(when.repeat, when.due, today)
  const add = (text: string) => {
    const r = choresFrom(text, choresOf(s), today)
    for (const x of r.add) void dispatch({ type: 'chore/add', title: x.title, ...(picked ?? x.when ?? {}), adds })
    if (r.add.length) sfx.place()
    say(r.note)
    if (r.add.length > 0 || !choreTitle(text)) {
      setDraft('')
      setPicked(null)
      setAdds(false)
    }
  }
  return (
    <form className="flow-add" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) add(draft) }}>
      <label htmlFor="chore-add" className="field-label caps">New chore</label>
      <div className="flow-add-row">
        <input
          id="chore-add" value={draft} placeholder="clean the bathroom every Sunday" spellCheck={false} autoComplete="off"
          {...tip('list.new', 'write a new chore')}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text')
            if (!isList(text)) return
            e.preventDefault()
            add(text)
          }}
        />
        <button className="btn" disabled={!draft.trim()}><Plus size={16} /> Add</button>
      </div>
      <RepeatPicker value={when.repeat} due={is.due ?? null} today={today} onChange={(w) => setPicked({ ...when, ...w })} />
      <p className="field-help">{line.title && <b>{line.title}. </b>}{when.repeat ? `${repeatText(when.repeat)}, first ${nextText(is, today) || 'today'}. It stays on the list from its day until it is done.` : `One time${is.due ? `, on the list ${nextText(is, today)}` : ''}. Off the list once it is done.`}</p>
      {when.repeat && <Missed adds={adds} onChange={setAdds} />}
    </form>
  )
}

/** One time, or every so often on its days, and the day it is on the list from. The one picker of the composer and of a chore. */
function RepeatPicker({ value: r, due, today, onChange }: { value: ChoreRepeat | null; due: string | null; today: string; onChange: (w: When) => void }) {
  return (
    <div className="repeat">
      <div className="seg" role="radiogroup" aria-label="How often">
        {REPEAT_KINDS.map((k) => <button key={k.id} type="button" role="radio" aria-checked={repeatKind(r) === k.id} className={repeatKind(r) === k.id ? 'on' : ''} onClick={() => repeatKind(r) !== k.id && onChange({ repeat: repeatOf(k.id, today), due: undefined })}>{k.label}</button>)}
      </div>
      {r?.every === 'week' && (
        <div className="weekdays" role="group" aria-label="On these days">
          {WEEKDAYS.map((d, i) => <button key={d} type="button" aria-pressed={r.days.includes(i)} aria-label={d} title={d} className={r.days.includes(i) ? 'on' : ''} onClick={() => onChange({ repeat: turnDay(r, i), due: undefined })}>{d.slice(0, i === 0 || i === 6 || i === 2 || i === 4 ? 2 : 1)}</button>)}
        </div>
      )}
      {r?.every === 'month' && (
        <label className="repeat-day">on day <NumberBox className="mono num" value={r.day} min={1} max={31} step={1} label="Day of the month, 31 is its last one" set={(day) => day && onChange({ repeat: { ...r, day }, due: undefined })} /></label>
      )}
      {r && (
        <span className="stepper repeat-n">
          <button type="button" className="icon-btn" aria-label="Oftener" disabled={r.n <= 1} onClick={() => onChange({ repeat: everyN(r, r.n - 1), due: undefined })}><Minus size={12} /></button>
          <span>every {everyText(r)}</span>
          <button type="button" className="icon-btn" aria-label="Less often" onClick={() => onChange({ repeat: everyN(r, r.n + 1), due: undefined })}><Plus size={12} /></button>
        </span>
      )}
      <label className="repeat-from">from <DayBox value={due && due > today ? due : today} min={today} onChange={(day) => onChange({ repeat: r, due: day })} /></label>
    </div>
  )
}

/** What missing one comes to, with what each choice means under it. */
function Missed({ adds, onChange }: { adds: boolean; onChange: (adds: boolean) => void }) {
  return (
    <div className="chore-missed">
      <span className="field-label caps">If you miss one</span>
      <div className="seg" role="radiogroup" aria-label="If you miss one">
        {MISSED.map((m) => <button key={m.label} type="button" role="radio" aria-checked={m.adds === adds} className={m.adds === adds ? 'on' : ''} onClick={() => m.adds !== adds && onChange(m.adds)}>{m.label}</button>)}
      </div>
      <p className="field-help">{missedHelp(adds)}</p>
    </div>
  )
}

/** A day, today at the earliest. A year is typed digit by digit, so what is in the box counts only once it is such a day. */
function DayBox({ value, min, onChange }: { value: string; min: string; onChange: (day: string) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return <input type="date" min={min} value={v} aria-label="The day it is on the list from" onBlur={() => setV(value)} onChange={(e) => { setV(e.target.value); if (e.target.value >= min) onChange(e.target.value) }} />
}

function ChoreItem({ c, today, selected, open, renameTick, tag, onDone, onLater, onRemove, onOpen, onForget, ledgers, onRefile, say }: {
  c: Chore; today: string; selected: boolean; open: boolean; renameTick: number; tag: string | null
  onDone: () => void; onLater: () => void; onRemove: () => void; onOpen: () => void; onForget: () => void; ledgers: Ledger[]; onRefile: (ledgerId: string | null) => void; say: (text: string | null) => void
}) {
  const ahead = !choreDue(c, today)
  const late = lateText(c, today)
  return (
    <motion.li
      layout="position" className={`row chore-item ${selected ? 'is-selected' : ''} ${open ? 'expanded' : ''}`} data-row={c.id} {...lettered(open && selected)} aria-current={selected ? 'true' : undefined}
      initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 18, transition: { duration: 0.14 } }} transition={{ type: 'spring', stiffness: 480, damping: 34 }}
    >
      <button type="button" className="chore-tick" aria-label={`Done: ${c.title}`} title="Done" onClick={onDone} {...tip('list.clear', 'mark the row you are on done; j and k pick the row')}><Check size={14} weight="bold" /></button>
      <span className="chore-item-main" onDoubleClick={onOpen}>
        <span className="row-title">{c.title}</span>
        {(c.repeat || late) && <span className="chore-item-when">{c.repeat && <><Repeat size={12} aria-hidden /> {repeatText(c.repeat)}{c.adds && ', adds up'}</>}{late && <b className="chore-late">{late}</b>}</span>}
      </span>
      {tag ? <span className="live-tag caps">{tag}</span> : <span className="chore-item-day">{ahead && dayText(choreComes(c)!, today)}</span>}
      <span className="row-actions">
        <button type="button" className="icon-btn" aria-label={ahead ? `Do ${c.title} today` : `Not today: ${c.title}`} title={ahead ? 'Put it on the list now' : 'Not today: back tomorrow'} onClick={onLater} {...tip('list.later', ahead ? 'put the row you are on onto the list now' : 'put the row you are on off until tomorrow')}><SunHorizon size={15} /></button>
        <button type="button" className={`icon-btn ${open ? 'on' : ''}`} aria-label={`Change ${c.title}`} aria-expanded={open} title="Its words and how often" onClick={onOpen} {...tip('list.cues', 'open the row you are on; j and k pick the row')}><PencilSimple size={14} /></button>
        <button type="button" className="icon-btn" aria-label={`Take ${c.title} off the list`} title="Delete" onClick={onRemove} {...tip('list.delete', 'delete the row you are on; j and k pick the row')}><Trash size={14} /></button>
      </span>
      {open && <Editor c={c} today={today} renameTick={renameTick} late={late} onForget={onForget} ledgers={ledgers} onRefile={onRefile} say={say} />}
    </motion.li>
  )
}

/** A chore's words, how often and its day, in its row; each is kept as it is changed. */
function Editor({ c, today, renameTick, late, onForget, ledgers, onRefile, say }: { c: Chore; today: string; renameTick: number; late: string; onForget: () => void; ledgers: Ledger[]; onRefile: (ledgerId: string | null) => void; say: (text: string | null) => void }) {
  const [v, setV] = useState(c.title)
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => setV(c.title), [c.title])
  useEffect(() => { if (renameTick) box.current?.select() }, [renameTick])
  // Opened at the foot of the list, all of it comes into view, also when how often takes another line.
  useEffect(() => reveal(box.current?.closest('[data-row]') ?? null), [c.repeat?.every])
  const keep = () => {
    const title = choreTitle(v)
    if (title === c.title) return
    const no = title ? choreRefused(title, choresOf(current()!), c.id) : null
    if (title && !no) void dispatch({ type: 'chore/update', id: c.id, title })
    else setV(c.title)
    say(no)
  }
  useLeave(keep)
  return (
    <div className="chore-edit">
      <span className="chore-words" {...field('title')}><input ref={box} value={v} aria-label={`The words of ${c.title}`} onChange={(e) => setV(e.target.value)} onBlur={keep} onKeyDown={(e) => isEnter(e) && e.currentTarget.blur()} /></span>
      <RepeatPicker value={c.repeat ?? null} due={choreComes(c)} today={today} onChange={(w) => { sfx.tick(); set(c, w) }} />
      {c.repeat && <Missed adds={!!c.adds} onChange={(adds) => { sfx.tick(); set(c, { adds }) }} />}
      {late && c.repeat && <p className="field-help chore-owed"><b className="chore-late">{late}.</b> <button type="button" className="btn ghost small" title="Count from here on: nothing is owed" onClick={onForget}>Forget the missed ones</button></p>}
      <label className="chore-file">Not a chore? File it as a task{' '}
        <select value="" aria-label={`File ${c.title} as a task in`} onChange={(e) => onRefile(e.target.value === 'tray' ? null : e.target.value)}>
          <option value="" disabled>in a ledger</option>
          {ledgers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          <option value="tray">The tray</option>
        </select>
      </label>
    </div>
  )
}
