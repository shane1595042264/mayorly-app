import { pasted, takenBack, type Pasted } from '../../../shared/import'
import { isEnter } from '../../../shared/ime'
import { isList } from '../../../shared/lines'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { ArrowCounterClockwise, BookmarkSimple, Check, Copy, MagnifyingGlass, Moon, Play, Rocket, Sparkle, SunHorizon, X } from '@phosphor-icons/react'
import {
  agendaOf, choresNow, clockText, dayAt, entrySpentMs, entryTomatoes, formatSuperset, openFlow, readLine, span, startOfDay, VIEW_NAME_MAX, wallClock, whenSaid, type Action, type Entry, type FlowOrder, type FlowView, type Id, type KeptView, type MayorlyState,
} from '@core/index'
import { FIND_HOW, FLOW_ORDERS, FLOW_VIEWS, flowCounts, flowGroups, keptAs, movedBy, nameFor, todaySaid, viewsOf, withoutView, withView, worthKeeping } from '../../../shared/flowview'
import { bridge } from '../bridge'
import { Grip } from '../lib/Grip'
import { hotkeyLabel } from '../lib/keys'
import { ArtIcon, Pixel } from '../lib/Pixel'
import { aiReads, dispatch, useAi, useNow } from '../store'
import { Tomatoes } from './Tomatoes'
import { DayRun, type Run } from './DayRun'
import { EntryHistory } from './EntryHistory'
import { Supersets } from './Supersets'
import { tip } from '../lib/tips'
import { onFlowView, onWholeFlow, requestDeckTab } from '../lib/deckTab'
import { MarkStrip, rowProps, TaskCells, useTaskList, type TaskList } from './TaskList'
import { EXAMPLES } from '../../../shared/words'

/** The view and the order the flow was left in, while the app runs and on this computer after. */
const KEPT = 'mayorly.flowview'
const kept = (): { view: FlowView; order: FlowOrder } => {
  try {
    const was = JSON.parse(localStorage.getItem(KEPT) ?? '{}') as { view?: FlowView; order?: FlowOrder }
    return { view: FLOW_VIEWS.find((v) => v.id === was.view)?.id ?? 'all', order: FLOW_ORDERS.find((o) => o.id === was.order)?.id ?? 'yours' }
  } catch {
    return { view: 'all', order: 'yours' }
  }
}

/**
 * What the desk can run: the flow, top to bottom, and beside it the supersets, which go round ledgers. A superset is
 * deployed from here; making or changing one takes the page (Supersets.tsx), as the history does, and Back brings the flow.
 */
export function FlowTab({ s }: { s: MayorlyState }) {
  const now = useNow(5000)
  const [history, setHistory] = useState<string | null>(null)
  /** The supersets have the page: this one, a new one ('new'), or whichever was open ('last'). */
  const [sets, setSets] = useState<Id | 'new' | 'last' | null>(null)
  /** The day is being planned, or closed: the card has the page. */
  const [run, setRun] = useState<Run | null>(null)
  const [{ view, order }, setLook] = useState(kept)
  const look = (to: Partial<{ view: FlowView; order: FlowOrder }>) => setLook((was) => {
    const next = { ...was, ...to }
    localStorage.setItem(KEPT, JSON.stringify(next))
    return next
  })
  const [words, setWords] = useState('')
  // Somebody is brought to one of them: all of the flow is on the page then.
  useEffect(() => onWholeFlow(() => {
    look({ view: 'all' })
    setWords('')
    setHistory(null)
    setSets(null)
    setRun(null)
  }), [])
  /** The name of the view about to be kept, as it is typed; null while none is. */
  const [naming, setNaming] = useState<string | null>(null)
  const turn = (v: KeptView | null) => {
    look({ view: v?.view ?? 'all', order: v?.order ?? 'yours' })
    setWords(v?.words ?? '')
    setNaming(null)
  }
  const keptViews = s.settings.views
  const latest = useRef({ turn, views: keptViews })
  latest.current = { turn, views: keptViews }
  // One of them asked for by name, from Do anything or its own shortcut.
  useEffect(() => onFlowView((name) => {
    const v = latest.current.views.find((x) => x.name === name)
    if (!v) return
    setHistory(null)
    setSets(null)
    setRun(null)
    latest.current.turn(v)
  }), [])
  const on = keptAs(s, { view, order, words })
  const keep = (name: string) => {
    if (name.trim()) dispatch({ type: 'settings/update', patch: { views: withView(s, { name, view, order, words: words.trim() }) } })
    setNaming(null)
  }
  const box = useRef<HTMLInputElement>(null)
  const flow = openFlow(s)
  const counts = flowCounts(s, now)
  const views = viewsOf(counts, view)
  const groups = useMemo(() => flowGroups(s, view, order, words, now), [s, view, order, words, now])
  /** All of it in your own order: the one list whose rows are dragged. */
  const whole = view === 'all' && order === 'yours' && !words.trim()
  const [ids, setIds] = useState(flow.map((e) => e.id))
  const key = flow.map((e) => e.id).join()
  // Re-sync the local drag order whenever the flow itself changes.
  useEffect(() => setIds(flow.map((e) => e.id)), [key])

  const [draft, setDraft] = useState('')
  const filing = draft.trim() ? readLine(draft, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin) : null
  const filedTo = s.ledgers.find((l) => l.id === filing?.ledgerId)

  const today = startOfDay(now)
  const cleared = s.entries
    .filter((e) => e.doneAt !== null && e.doneAt >= today)
    .sort((a, b) => b.doneAt! - a.doneAt!)
  const byId = new Map(flow.map((e) => [e.id, e]))
  const live = s.desk.block?.entryId
  const ai = useAi()
  const clerkOn = aiReads(ai)
  const trayCount = flow.filter((e) => e.ledgerId === null).length
  const [sorting, setSorting] = useState(false)
  /** The list just pasted, for as long as it can be taken back here. */
  const [came, setCame] = useState<Pasted | null>(null)
  /** From four in the afternoon closing the day is the likelier of the two. */
  const evening = wallClock(now, s.settings.calendar.tz).minutes >= 16 * 60
  const autoClassify = async () => {
    setSorting(true)
    try {
      await bridge.ai.sweepTray()
    } finally {
      setSorting(false)
    }
  }

  // The keyboard: j and k pick a row, the list keys act on it, or on all that is marked (TaskList.tsx).
  const shown = whole ? ids : groups.flatMap((g) => g.tasks.map((e) => e.id))
  const start = () => { if (view === 'today' ? counts.today : flow.length) dispatch({ type: 'desk/deploy', mode: 'blitz', ...(view === 'today' ? { today: true } : {}) }) }
  const move = (id: Id, by: 1 | -1) => {
    const to = movedBy(s, groups, order, id, by)
    if (to !== null) dispatch({ type: 'entry/move', id, toIndex: to })
  }
  const list = useTaskList(s, shown, ({ action, id }) => {
    if (action === 'list.new') document.getElementById('flow-add')?.focus()
    else if (action === 'list.blitz') start()
    else if (action === 'list.trash') look({ view: view === 'today' ? 'all' : 'today' })
    else if (action === 'list.view') {
      // Those there are, then those that were kept, and round again.
      const at = on ? views.length + keptViews.indexOf(on) : views.findIndex((v) => v.id === view)
      const to = (at + 1) % (views.length + keptViews.length)
      if (to < views.length) turn({ name: '', view: views[to].id, order: on ? 'yours' : order, words: on ? '' : words })
      else turn(keptViews[to - views.length])
    } else if (action === 'list.keep') {
      if (on) dispatch({ type: 'settings/update', patch: { views: withoutView(s, on.name) } })
      else if (worthKeeping({ view, order, words })) setNaming(nameFor({ view, order, words }))
      else box.current?.focus()
    }
    else if (action === 'list.order') look({ order: FLOW_ORDERS[(FLOW_ORDERS.findIndex((o) => o.id === order) + 1) % FLOW_ORDERS.length].id })
    else if (action === 'list.search') box.current?.focus()
    else if (action === 'list.plan') setRun('plan')
    else if (action === 'list.close') setRun('close')
    else if (action === 'list.sort') { if (clerkOn && trayCount > 0 && !sorting) void autoClassify() }
    else if (action === 'list.history') setHistory('')
    else if (action === 'list.market') setSets('last')
    else if (id && action === 'list.moveDown') move(id, 1)
    else if (id && action === 'list.moveUp') move(id, -1)
    else return false
    return true
  }, history === null && sets === null && run === null, (tag) => setWords((was) => (was.trim() === `#${tag}` ? '' : `#${tag}`)))

  if (history !== null) return <EntryHistory s={s} initialOpen={history} back={() => setHistory(null)} />
  if (sets !== null) return <Supersets s={s} open={sets} back={() => setSets(null)} />
  if (run !== null) return <DayRun s={s} kind={run} back={() => { setRun(null); look({ view: 'today' }) }} />

  return (
    <div className="flow">
      <section className="flow-main">
        <form
          className="flow-add"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim()) return
            // Written under Today it is for today, unless it says a day itself.
            dispatch({ type: 'entry/capture', text: draft, ...(view === 'today' ? { day: dayAt(Date.now(), s.settings.calendar.tz) } : {}) })
            setDraft('')
          }}
        >
          <label htmlFor="flow-add" className="field-label caps">New entry</label>
          <div className="flow-add-row">
            <input id="flow-add" value={draft} onChange={(e) => (setDraft(e.target.value), setCame(null))} placeholder="work: send the invoice by friday ~30" spellCheck={false} autoComplete="off"
              onPaste={(e) => {
                const words = e.clipboardData.getData('text')
                const found = isList(words) ? pasted(s, words, draft, Date.now(), () => crypto.randomUUID()) : null
                if (!found) return
                e.preventDefault()
                for (const a of found.many) dispatch(a as Action)
                setDraft('')
                setCame(found)
              }}
            />
            <button
              type="button"
              className="btn"
              disabled={!clerkOn || trayCount === 0 || sorting}
              title={!clerkOn ? 'Sign in to an AI on the AI tab for the clerk to sort the tray' : trayCount === 0 ? 'The tray is empty' : 'Send the tray to the clerk now'}
              onClick={() => void autoClassify()}
              {...tip('list.sort', 'send the tray to the clerk')}
            >
              <ArtIcon id="icon.clerk" size={16} fallback={<Sparkle size={16} />} /> {sorting ? 'Sorting' : 'File the tray'}
            </button>
            <button type="button" className="btn" disabled={(view === 'today' ? counts.today : flow.length) === 0} onClick={start} title={view === 'today' ? 'Down today\'s tasks on the pomodoro timer: clear one and the next is on' : 'Works down this list on the pomodoro timer: clear a task and the next one is on'} {...tip('list.blitz', 'start down the list')}>
              <Play size={16} /> {view === 'today' ? 'Start on today' : 'Start the flow'}
            </button>
            <button type="button" className="icon-btn flow-copy" disabled={shown.length === 0} onClick={list.copy} aria-label={list.marks.size ? 'Copy what is marked as text' : 'Copy the list as text'} title="Copy the list as text" {...tip('list.copy', 'copy the list as text')}>{list.copied ? <Check size={16} /> : <Copy size={16} />}</button>
          </div>
          {came && (
            <p className="field-help" role="status">
              Added {came.count} tasks from the list you pasted.{' '}
              <button type="button" className="btn ghost small" onClick={() => { for (const a of [...takenBack({ actions: came.many }, s), ...came.one] as Action[]) dispatch(a); setCame(null) }}>One task with a checklist instead</button>
            </p>
          )}
          {!came && <p className="field-help">
            {filing ? (filing.chore ? 'Goes to the chores' : filing.leisure ? 'Goes to the couch list' : filedTo ? `Files to ${filedTo.code} ${filedTo.name}` : 'Lands in the tray, no ledger named') : `Begin with a ledger (${EXAMPLES.prefix}) or tag one (${EXAMPLES.tag}). Add ~30 for minutes, and a day as you would say it: by friday 5pm, or remind me at 3.`}
            {filing?.estimateMin ? `, est ${filing.estimateMin}m` : ''}
            {filing ? whenSaid(filing, now, s.settings.calendar.tz) || (view === 'today' && !filing.chore && !filing.leisure ? ', for today' : '') : ''}
          </p>}
        </form>

        {(flow.length > 0 || counts.waiting > 0) && (
          <div className="flow-look">
            <div className="seg" role="tablist" aria-label="Which tasks">
              {views.map((v) => (
                <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => look({ view: v.id })} {...(v.id === 'today' ? tip('list.trash', 'see today, or all of it') : tip('list.view', 'see the next view'))}>
                  {v.label} <span className="mono num">{counts[v.id]}</span>
                </button>
              ))}
            </div>
            <label className="flow-search">
              <MagnifyingGlass size={14} aria-hidden />
              <input ref={box} value={words} onChange={(e) => setWords(e.target.value)} placeholder="Find in this list" aria-label="Find in this list" title={FIND_HOW} spellCheck={false}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setWords(''); e.currentTarget.blur() } else if (isEnter(e)) { e.currentTarget.blur(); if (shown[0]) list.pick(shown[0]) } }} />
              {words && <button type="button" className="icon-btn" aria-label="Show them all" onClick={() => setWords('')}><X size={12} /></button>}
            </label>
            <select className="flow-order" value={order} aria-label="In which order" onChange={(e) => { look({ order: e.target.value as FlowOrder }); e.currentTarget.blur() }} {...tip('list.order', 'turn to another order')}>
              {FLOW_ORDERS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            {(keptViews.length > 0 || worthKeeping({ view, order, words })) && (
              <div className="flow-kept">
                {keptViews.map((v) => (
                  <span key={v.name} className={`flow-view ${v === on ? 'on' : ''}`}>
                    <button type="button" aria-pressed={v === on} onClick={() => turn(v === on ? null : v)} {...tip('list.view', 'see the next view')}><BookmarkSimple size={13} weight={v === on ? 'fill' : 'regular'} aria-hidden /> {v.name}</button>
                    {v === on && <button type="button" className="flow-view-off" aria-label={`Take the view ${v.name} away`} onClick={() => dispatch({ type: 'settings/update', patch: { views: withoutView(s, v.name) } })} {...tip('list.keep', 'take it away')}><X size={12} /></button>}
                  </span>
                ))}
                {!on && worthKeeping({ view, order, words }) && (naming === null
                  ? <button type="button" className="btn ghost small" onClick={() => setNaming(nameFor({ view, order, words }))} {...tip('list.keep', 'keep this view')}><BookmarkSimple size={13} aria-hidden /> Keep this view</button>
                  : (
                    <form className="flow-name" onSubmit={(e) => { e.preventDefault(); keep(naming) }}>
                      <input autoFocus value={naming} maxLength={VIEW_NAME_MAX} aria-label="What to call this view" spellCheck={false} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNaming(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }} />
                      <button type="submit" className="btn small primary" disabled={!naming.trim()}>Keep</button>
                    </form>
                  ))}
              </div>
            )}
          </div>
        )}
        {view === 'today' && flow.length > 0 && (
          <div className="flow-day">
            <p role="status">{todaySaid(s, now)}</p>
            <button type="button" className={`btn small ${evening ? '' : 'primary'}`} onClick={() => setRun('plan')} {...tip('list.plan', 'plan the day')}><SunHorizon size={14} aria-hidden /> Plan the day</button>
            <button type="button" className={`btn small ${evening ? 'primary' : ''}`} onClick={() => setRun('close')} {...tip('list.close', 'close the day')}><Moon size={14} aria-hidden /> Close the day</button>
          </div>
        )}
        {flow.length === 0 && view !== 'waiting' ? (
          <div className="empty">
            {/* The founder's idle desk, at the scene's 2x; nothing until it is drawn. */}
            <Pixel id="prop2x2.desk.idle" scale={2} className="empty-art" />
            <p className="empty-title">The flow is empty.</p>
            <p>Capture anything from anywhere{s.settings.hotkeys.capture && ` with ${hotkeyLabel(s.settings.hotkeys.capture)}`}. It lands here in order, and Start the flow works down it.</p>
            <p>{s.settings.hotkeys.plus && `${hotkeyLabel(s.settings.hotkeys.plus)} starts or switches a task, `}{s.settings.hotkeys.deck ? hotkeyLabel(s.settings.hotkeys.deck) : 'A click on the tomato'} opens this deck, and i has Help.</p>
            {s.ledgers.length === 0 && <p>No ledgers yet: a ledger is a part of your life that tasks are filed under. Write one or three on the Shelf (press 3).</p>}
          </div>
        ) : whole ? (
          <Reorder.Group axis="y" values={ids} onReorder={setIds} className="flow-list" as="ol">
            {ids.map((id, i) => {
              const e = byId.get(id)
              return e ? (
                <Row key={id} l={list} e={e} n={i + 1} live={live === id} now={now} of={ids.length} move={(toIndex) => dispatch({ type: 'entry/move', id, toIndex })} />
              ) : null
            })}
          </Reorder.Group>
        ) : groups.length === 0 ? (
          <p className="dim flow-none">{words.trim() ? `Nothing here says "${words.trim()}".` : view === 'today' ? 'Nothing for today yet. Plan the day, or press z on a task elsewhere to give it one.' : view === 'waiting' ? 'Nothing waits. Press W on a task that cannot go on, and it is out of the way until it can.' : view === 'coming' ? 'Nothing comes up. Say a day as you write a task, or press d on one.' : 'Every task has a day.'}</p>
        ) : (
          groups.map((g) => (
            <Fragment key={g.key}>
              {g.title && (
                <h3 className={`side-title caps flow-group ${g.key === 'late' ? 'is-late' : ''}`}>
                  {g.title} <span className="mono num">{g.tasks.length}</span>
                  {g.key === 'late' && <button type="button" className="btn ghost small" onClick={() => dispatch({ type: 'entry/batch', ids: g.tasks.map((e) => e.id), to: { day: dayAt(Date.now(), s.settings.calendar.tz) } })}>Move all to today</button>}
                </h3>
              )}
              <ol className="flow-list" aria-label={g.title ?? 'Tasks'}>
                {g.tasks.map((e) => (
                  <li key={e.id} {...rowProps(list, e, now, live === e.id)} data-plain={g.at ? undefined : ''} data-at={g.at ? '' : undefined}>
                    <TaskCells l={list} e={e} n={shown.indexOf(e.id) + 1} live={live === e.id} now={now}
                      grip={g.at && <span className="row-at mono num" title="When the calendar has it on">{clockText(g.at.get(e.id)!, s.settings.calendar.tz)}</span>} />
                  </li>
                ))}
              </ol>
            </Fragment>
          ))
        )}
        <MarkStrip l={list} />
      </section>

      <aside className="flow-side">
        {view === 'today' && <DayAhead s={s} now={now} />}
        <SupersetList s={s} open={setSets} />
        <div className="history-heading"><h3 className="side-title caps">Cleared today</h3><button type="button" className="btn ghost small" title="Everything cleared, and the trash (H)" onClick={() => setHistory('')} {...tip('list.history', 'open the history')}>History</button></div>
        {cleared.length === 0 ? (
          <p className="dim small">Nothing cleared yet today. That is fine.</p>
        ) : (
          <ol className="cleared">
            {cleared.slice(0, 12).map((e) => (
              <li key={e.id}>
                <span className="mono dim">{s.ledgers.find((l) => l.id === e.ledgerId)?.code ?? 'TRY'}</span>
                <span className="cleared-entry">
                  <button className="history-title" onClick={() => setHistory(e.id)}>{e.title}</button>
                  <span className="row-time mono num">
                    <Tomatoes n={entryTomatoes(s, e.id, now)} showZero />
                    {span(entrySpentMs(s, e.id, now))}
                  </span>
                </span>
                <button className="icon-btn" aria-label={`Reopen ${e.title}`} onClick={() => dispatch({ type: 'entry/reopen', id: e.id })}>
                  <ArrowCounterClockwise size={14} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  )
}

/** Beside today's tasks: what is on the calendar still, and the chores. */
function DayAhead({ s, now }: { s: MayorlyState; now: number }) {
  const tz = s.settings.calendar.tz
  const events = agendaOf(s, now)
  const chores = choresNow(s, now).length
  return (
    <section className="flow-sets day-ahead" aria-label="On the calendar today">
      <div className="history-heading">
        <h3 className="side-title caps">Still on today</h3>
        <button type="button" className="btn ghost small" onClick={() => requestDeckTab('Calendar')} title="The whole week">Calendar</button>
      </div>
      {events.length === 0 ? <p className="dim small">No events.</p> : (
        <ol className="cleared day-events">
          {events.slice(0, 8).map((x) => (
            <li key={x.id}><span className={`mono ${x.start <= now && !x.allDay ? 'is-now' : 'dim'}`}>{x.allDay ? 'All day' : x.start <= now ? 'Now' : clockText(x.start, tz)}</span><span className="cleared-entry">{x.title}</span></li>
          ))}
        </ol>
      )}
      {chores > 0 && <p className="small"><button type="button" className="btn ghost small" onClick={() => requestDeckTab('Chores')}>{chores} {chores === 1 ? 'chore' : 'chores'} for the rests</button></p>}
    </section>
  )
}

/** The supersets beside the flow: one press puts one on the desk, its name opens it. */
function SupersetList({ s, open }: { s: MayorlyState; open: (id: Id | 'new') => void }) {
  const running = s.desk.plan?.mode === 'superset' && s.desk.status !== 'idle' ? s.desk.plan.supersetId : null
  return (
    <section className="flow-sets" aria-label="Supersets">
      <div className="history-heading">
        <h3 className="side-title caps">Supersets</h3>
        <button type="button" className="btn ghost small" disabled={s.ledgers.length === 0} title={s.ledgers.length ? 'Make a superset' : 'A superset goes round ledgers; write one on the Shelf first'} onClick={() => open('new')}>New</button>
      </div>
      {s.supersets.length === 0 ? (
        <p className="dim small">One goes round ledgers by itself: {EXAMPLES.supersetSays}.</p>
      ) : (
        <ul className="flow-sets-list">
          {s.supersets.map((x) => (
            <li key={x.id} className={running === x.id ? 'live' : ''}>
              <button type="button" className="flow-set" title={`Open ${x.name}`} onClick={() => open(x.id)}>
                <span className="flow-set-name">{x.name}{running === x.id && <span className="live-tag caps">Live</span>}</span>
                <span className="mono dim">{formatSuperset(x, s.ledgers, s.entries)}</span>
              </button>
              <button type="button" className="icon-btn" aria-label={`Start ${x.name}`} title={running === x.id ? 'Start it over' : 'Start'} disabled={x.slots.length === 0} onClick={() => dispatch({ type: 'desk/deploy', mode: 'superset', supersetId: x.id })}>
                <Rocket size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Row({ l, e, n, of, live, now, move }: { l: TaskList; e: Entry; n: number; of: number; live: boolean; now: number; move: (to: number) => void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item value={e.id} dragListener={false} dragControls={controls} onDragEnd={() => move(n - 1)} {...rowProps(l, e, now, live)}>
      <TaskCells
        l={l} e={e} n={n} now={now} live={live}
        grip={<Grip what={e.title} at={n - 1} of={of} move={move} grab={(ev) => controls.start(ev)} />}
      />
    </Reorder.Item>
  )
}
