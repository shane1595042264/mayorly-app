import { useEffect, useState } from 'react'
import { Reorder, useDragControls } from 'motion/react'
import { ArrowCounterClockwise, Check, DotsSixVertical, Play, Rocket, Sparkle, Trash } from '@phosphor-icons/react'
import {
  entrySpentMs, entryTomatoes, formatSuperset, openFlow, prefixClerk, span, startOfDay, type Entry, type Id, type MayorlyState,
} from '@core/index'
import { bridge } from '../bridge'
import { hotkeyLabel } from '../lib/keys'
import { cycleLedger, useListKeys } from '../lib/listkeys'
import { noteOrigin } from '../lib/origin'
import { ArtIcon, Pixel } from '../lib/Pixel'
import { aiReads, dispatch, useAi, useNow } from '../store'
import { ledgerVars } from '../lib/themes'
import { Tomatoes } from './Tomatoes'
import { EntryHistory } from './EntryHistory'
import { CueCount, CueToggle, Cues } from './Cues'
import { LedgerSelect } from './LedgerSelect'
import { Supersets } from './Supersets'
import { tip } from '../lib/tips'
import { isEnter } from '../../../shared/ime'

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
  const filing = draft.trim() ? prefixClerk.file(draft, s.ledgers) : null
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
  const autoClassify = async () => {
    setSorting(true)
    try {
      await bridge.ai.sweepTray()
    } finally {
      setSorting(false)
    }
  }

  // The keyboard: j and k pick a row, the list keys act on it.
  const [rename, setRename] = useState({ id: '', n: 0 })
  const [open, setOpen] = useState<string | null>(null)
  const { sel } = useListKeys(ids, ({ action, id, index }) => {
    if (action === 'list.new') {
      document.getElementById('flow-add')?.focus()
      return true
    }
    if (action === 'list.blitz') {
      if (flow.length) dispatch({ type: 'desk/deploy', mode: 'blitz' })
      return true
    }
    if (action === 'list.sort') {
      if (clerkOn && trayCount > 0 && !sorting) void autoClassify()
      return true
    }
    if (action === 'list.history') {
      setHistory('')
      return true
    }
    if (action === 'list.market') {
      setSets('last')
      return true
    }
    const e = id ? byId.get(id) : undefined
    if (!e) return false
    if (action === 'list.go') dispatch({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })
    else if (action === 'list.clear') {
      noteOrigin(document.querySelector(`[data-row="${CSS.escape(e.id)}"] [aria-label^="Clear"]`))
      dispatch({ type: 'entry/complete', id: e.id })
    }
    else if (action === 'list.delete') dispatch({ type: 'entry/delete', id: e.id })
    else if (action === 'list.rename') setRename((r) => ({ id: e.id, n: r.n + 1 }))
    else if (action === 'list.cues') setOpen((o) => (o === e.id ? null : e.id))
    else if (action === 'list.ledgerNext' || action === 'list.ledgerPrev') {
      dispatch({ type: 'entry/update', id: e.id, patch: { ledgerId: cycleLedger(s, e.ledgerId, action === 'list.ledgerNext' ? 1 : -1) } })
    } else if (action === 'list.moveDown') {
      if (index < ids.length - 1) dispatch({ type: 'entry/move', id: e.id, toIndex: index + 1 })
    } else if (action === 'list.moveUp') {
      if (index > 0) dispatch({ type: 'entry/move', id: e.id, toIndex: index - 1 })
    } else return false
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
            <input id="flow-add" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="career: tailor resume for the posting ~45" spellCheck={false} autoComplete="off" />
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
          </div>
          <p className="field-help">
            {filing ? (filing.chore ? 'Goes to the chores' : filing.leisure ? 'Goes to the couch list' : filedTo ? `Files to ${filedTo.code} ${filedTo.name}` : 'Lands in the tray, no ledger named') : 'Prefix a ledger (legal:) or tag one (#dnc). Add ~30 for minutes.'}
            {filing?.estimateMin ? `, est ${filing.estimateMin}m` : ''}
          </p>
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
                <Row key={id} e={e} s={s} index={i} live={live === id} selected={sel === id} renameTick={rename.id === id ? rename.n : 0} now={now} onDrop={() => dispatch({ type: 'entry/move', id, toIndex: ids.indexOf(id) })} expanded={open === id} onToggle={() => setOpen((o) => (o === id ? null : id))} />
              ) : null
            })}
          </Reorder.Group>
        )}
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

function Row({ e, s, index, live, selected, renameTick, now, onDrop, expanded, onToggle }: { e: Entry; s: MayorlyState; index: number; live: boolean; selected: boolean; renameTick: number; now: number; onDrop: () => void; expanded: boolean; onToggle: () => void }) {
  const controls = useDragControls()
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(e.title)
  // The rename key: each press opens the title for editing.
  useEffect(() => {
    if (renameTick) setEditing(true)
  }, [renameTick])
  const spent = entrySpentMs(s, e.id, now)
  const est = e.estimateMin

  return (
    <Reorder.Item value={e.id} dragListener={false} dragControls={controls} onDragEnd={onDrop} className={`row has-cues ${live ? 'live' : ''} ${selected ? 'is-selected' : ''} ${expanded ? 'expanded' : ''}`} style={ledgerVars(s.ledgers.find((l) => l.id === e.ledgerId))} data-row={e.id} aria-current={selected ? 'true' : undefined} as="li">
      <span className="grip" role="button" onPointerDown={(ev) => controls.start(ev)} aria-label="Drag to reorder">
        <DotsSixVertical size={16} />
      </span>
      <span className="row-n mono num dim">{String(index + 1).padStart(2, '0')}</span>
      <CueToggle open={expanded} onToggle={onToggle} />
      <LedgerSelect e={e} s={s} />
      {e.clerkFiled?.confidence === 'unsure' && (
        <button className="unsure" title="The clerk was not sure. Move it to teach a rule, or click to keep it here." aria-label="Clerk unsure, click to confirm" onClick={() => dispatch({ type: 'entry/confirm', id: e.id })}>?</button>
      )}
      {editing ? (
        <input
          className="row-edit"
          autoFocus
          value={title}
          onChange={(ev) => setTitle(ev.target.value)}
          onBlur={() => {
            setEditing(false)
            if (title.trim() && title !== e.title) dispatch({ type: 'entry/update', id: e.id, patch: { title } })
          }}
          onKeyDown={(ev) => {
            if (isEnter(ev)) (ev.target as HTMLInputElement).blur()
            if (ev.key === 'Escape') {
              setTitle(e.title)
              setEditing(false)
            }
          }}
        />
      ) : (
        <span className="row-title ellipsis" onDoubleClick={() => setEditing(true)} title="Double-click to rename">
          {e.title}
          <CueCount cues={e.cues} />
        </span>
      )}
      <span className="row-time mono num">
        <Tomatoes n={entryTomatoes(s, e.id, now)} />
        {spent >= 60_000 ? span(spent) : ''}
        <input
          className="est"
          type="number"
          min={0}
          step={5}
          value={est ?? ''}
          placeholder="est"
          aria-label="Estimate in minutes"
          onChange={(ev) => dispatch({ type: 'entry/update', id: e.id, patch: { estimateMin: ev.target.value ? Number(ev.target.value) : null } })}
        />
      </span>
      <span className="row-actions">
        <button className="icon-btn" aria-label={`Focus on ${e.title}`} title="Pomodoro on this entry" onClick={() => dispatch({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })} {...tip('list.go', 'start the row you are on; j and k pick the row')}>
          <Play size={14} />
        </button>
        <button className="icon-btn" aria-label={`Clear ${e.title}`} title="Clear" onClick={(ev) => { noteOrigin(ev.currentTarget); dispatch({ type: 'entry/complete', id: e.id }) }} {...tip('list.clear', 'clear the row you are on; j and k pick the row')}>
          <Check size={14} />
        </button>
        <button className="icon-btn" aria-label={`Delete ${e.title}`} title="Delete" onClick={() => dispatch({ type: 'entry/delete', id: e.id })} {...tip('list.delete', 'delete the row you are on; j and k pick the row')}>
          <Trash size={14} />
        </button>
      </span>
      {expanded && <Cues inRow id={e.id} title={e.title} cues={e.cues ?? []} live={live} example="stuck 20 minutes: read the hint" />}
    </Reorder.Item>
  )
}
