import { tasksMarkdown } from '../../../shared/export'
import { pasted, takenBack, type Pasted } from '../../../shared/import'
import { isList } from '../../../shared/lines'
import { useEffect, useState } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { ArrowCounterClockwise, Check, Copy, DotsSixVertical, Play, Rocket, Sparkle } from '@phosphor-icons/react'
import {
  entrySpentMs, entryTomatoes, formatSuperset, openFlow, readLine, span, startOfDay, whenSaid, type Action, type Entry, type Id, type MayorlyState,
} from '@core/index'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'
import { ArtIcon, Pixel } from '../lib/Pixel'
import { aiReads, dispatch, useAi, useNow } from '../store'
import { Tomatoes } from './Tomatoes'
import { EntryHistory } from './EntryHistory'
import { Supersets } from './Supersets'
import { tip } from '../lib/tips'
import { MarkStrip, rowProps, TaskCells, useTaskList, type TaskList } from './TaskList'

/**
 * What the desk can run: the flow, top to bottom, and beside it the supersets, which go round ledgers. A superset is
 * deployed from here; making or changing one takes the page (Supersets.tsx), as the history does, and Back brings the flow.
 */
export function FlowTab({ s }: { s: MayorlyState }) {
  const now = useNow(5000)
  const [history, setHistory] = useState<string | null>(null)
  /** The supersets have the page: this one, a new one ('new'), or whichever was open ('last'). */
  const [sets, setSets] = useState<Id | 'new' | 'last' | null>(null)
  const flow = openFlow(s)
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
  const [copied, setCopied] = useState(false)
  const copy = () => void navigator.clipboard.writeText(tasksMarkdown(s, { only: flow.map((e) => e.id), days: false })).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))
  const autoClassify = async () => {
    setSorting(true)
    try {
      await bridge.ai.sweepTray()
    } finally {
      setSorting(false)
    }
  }

  // The keyboard: j and k pick a row, the list keys act on it, or on all that is marked (TaskList.tsx).
  const list = useTaskList(s, ids, ({ action, id, index }) => {
    if (action === 'list.new') document.getElementById('flow-add')?.focus()
    else if (action === 'list.blitz') { if (flow.length) dispatch({ type: 'desk/deploy', mode: 'blitz' }) }
    else if (action === 'list.sort') { if (clerkOn && trayCount > 0 && !sorting) void autoClassify() }
    else if (action === 'list.history') setHistory('')
    else if (action === 'list.market') setSets('last')
    else if (id && action === 'list.moveDown') { if (index < ids.length - 1) dispatch({ type: 'entry/move', id, toIndex: index + 1 }) }
    else if (id && action === 'list.moveUp') { if (index > 0) dispatch({ type: 'entry/move', id, toIndex: index - 1 }) }
    else return false
    return true
  }, history === null && sets === null)

  if (history !== null) return <EntryHistory s={s} initialOpen={history} back={() => setHistory(null)} />
  if (sets !== null) return <Supersets s={s} open={sets} back={() => setSets(null)} />

  return (
    <div className="flow">
      <section className="flow-main">
        <form
          className="flow-add"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim()) return
            dispatch({ type: 'entry/capture', text: draft })
            setDraft('')
          }}
        >
          <label htmlFor="flow-add" className="field-label caps">New entry</label>
          <div className="flow-add-row">
            <input id="flow-add" value={draft} onChange={(e) => (setDraft(e.target.value), setCame(null))} placeholder="career: tailor resume for the posting ~45" spellCheck={false} autoComplete="off"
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
              <ArtIcon id="icon.clerk" size={16} fallback={<Sparkle size={16} />} /> {sorting ? 'Sorting' : 'Auto-classify'}
            </button>
            <button type="button" className="btn" disabled={flow.length === 0} onClick={() => dispatch({ type: 'desk/deploy', mode: 'blitz' })} title="Works down this list on the pomodoro timer: clear a task and the next one is on" {...tip('list.blitz', 'start the flow')}>
              <Play size={16} /> Start the flow
            </button>
            <button type="button" className="icon-btn flow-copy" disabled={flow.length === 0} onClick={copy} aria-label="Copy the list as text" title="Copy the list as text">{copied ? <Check size={16} /> : <Copy size={16} />}</button>
          </div>
          {came && (
            <p className="field-help" role="status">
              Added {came.count} tasks from the list you pasted.{' '}
              <button type="button" className="btn ghost small" onClick={() => { for (const a of [...takenBack({ actions: came.many }, s), ...came.one] as Action[]) dispatch(a); setCame(null) }}>One task with a checklist instead</button>
            </p>
          )}
          {!came && <p className="field-help">
            {filing ? (filing.chore ? 'Goes to the chores' : filing.leisure ? 'Goes to the couch list' : filedTo ? `Files to ${filedTo.code} ${filedTo.name}` : 'Lands in the tray, no ledger named') : 'Prefix a ledger (legal:) or tag one (#dnc). Add ~30 for minutes, and a day as you would say it: by friday 5pm, or remind me at 3.'}
            {filing?.estimateMin ? `, est ${filing.estimateMin}m` : ''}
            {filing ? whenSaid(filing, now, s.settings.calendar.tz) : ''}
          </p>}
        </form>

        {flow.length === 0 ? (
          <div className="empty">
            {/* The founder's idle desk, at the scene's 2x; nothing until it is drawn. */}
            <Pixel id="prop2x2.desk.idle" scale={2} className="empty-art" />
            <p className="empty-title">The flow is empty.</p>
            <p>Capture anything from anywhere with {hotkeyLabel(s.settings.hotkeys.capture)}. It lands here in order, and Start the flow works down it.</p>
            <p>{hotkeyLabel(s.settings.hotkeys.plus)} deploys the desk, {hotkeyLabel(s.settings.hotkeys.deck)} opens this deck, and ? lists every key.</p>
            {s.ledgers.length === 0 && <p>No ledgers yet: write one or three on the Shelf (press 3) so the clerk has somewhere to file.</p>}
          </div>
        ) : (
          <Reorder.Group axis="y" values={ids} onReorder={setIds} className="flow-list" as="ol">
            {ids.map((id, i) => {
              const e = byId.get(id)
              return e ? (
<Row key={id} l={list} e={e} n={i + 1} live={live === id} now={now} onDrop={() => dispatch({ type: 'entry/move', id, toIndex: ids.indexOf(id) })} />
              ) : null
            })}
          </Reorder.Group>
        )}
        <MarkStrip l={list} />
      </section>

      <aside className="flow-side">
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
        <p className="dim small">One goes round ledgers by itself: legal, then dance, a rest between.</p>
      ) : (
        <ul className="flow-sets-list">
          {s.supersets.map((x) => (
            <li key={x.id} className={running === x.id ? 'live' : ''}>
              <button type="button" className="flow-set" title={`Open ${x.name}`} onClick={() => open(x.id)}>
                <span className="flow-set-name">{x.name}{running === x.id && <span className="live-tag caps">Live</span>}</span>
                <span className="mono dim">{formatSuperset(x, s.ledgers, s.entries)}</span>
              </button>
              <button type="button" className="icon-btn" aria-label={`Deploy ${x.name}`} title={running === x.id ? 'Start it over' : 'Deploy'} disabled={x.slots.length === 0} onClick={() => dispatch({ type: 'desk/deploy', mode: 'superset', supersetId: x.id })}>
                <Rocket size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Row({ l, e, n, live, now, onDrop }: { l: TaskList; e: Entry; n: number; live: boolean; now: number; onDrop: () => void }) {
  const controls = useDragControls()
  return (
    <Reorder.Item value={e.id} dragListener={false} dragControls={controls} onDragEnd={onDrop} {...rowProps(l, e, now, live)}>
      <TaskCells
        l={l} e={e} n={n} now={now} live={live}
        grip={<span className="grip" role="button" onPointerDown={(ev) => controls.start(ev)} aria-label="Drag to reorder"><DotsSixVertical size={16} /></span>}
      />
    </Reorder.Item>
  )
}
