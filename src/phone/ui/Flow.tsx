import { useState } from 'react'
import { ArrowLeft, MagnifyingGlass, Play } from '@phosphor-icons/react'
import { motion } from 'motion/react'
import { openFlow, type Entry } from '@core/index'
import { flowGroups, todaySaid } from '../../shared/flowview'
import { inOrder, placeAt, seenIn, sideGroups, sidesOf, type FlowSide } from '../flowlist'
import { tap } from '../feel'
import { useMarks } from '../marks'
import { act, current, useMayorly, useNow } from '../store'
import { openTask } from '../taskacts'
import { HoldList } from './HoldList'
import { MarkRow, SelectButton } from './MarkBar'
import { DayWays } from './DayWays'
import { FlowViews } from './FlowViews'
import { Seg } from './parts'
import { RowCrop, TaskRow } from './Task'

// Everything there is to do, in the order the desk goes down it: all of it, what is for today, what is late, and what
// waits for a later day. The rows are the ledgers' own; one held for a moment is carried to another place.

const NOTHING: Record<FlowSide, string> = {
  all: 'Nothing is open. The plus below adds something.',
  today: 'Nothing is for today.',
  late: 'Nothing is late.',
  later: 'Nothing waits for a later day.',
  waiting: 'Nothing waits for anything.',
}

/** The view of one's own that shows, while the app runs. */
let keptOn: string | null = null

export function Flow({ side, turn, back, onSearch }: { side: FlowSide; turn: (to: FlowSide) => void; back: () => void; onSearch?: () => void }) {
  const s = useMayorly()
  const marks = useMarks()
  const now = useNow(10_000)
  const [kept, setKept] = useState(keptOn)
  const show = (name: string | null) => setKept(keptOn = name)
  const v = kept === null ? undefined : s.settings.views.find((x) => x.name === kept)
  const groups = v ? flowGroups(s, v.view, v.order, v.words, now) : sideGroups(s, side, now)
  const n = openFlow(s).length
  const held = (g: (typeof groups)[number]) => inOrder(g) && (!v || v.order === 'yours')
  const can = !marks && groups.some((g) => held(g) && g.tasks.length > 1)
  const said = v ? `${groups.reduce((x, g) => x + g.tasks.length, 0)} of ${n} open.`
    : side === 'today' ? todaySaid(s, now)
    : side === 'all' ? `${n} open, in the order the desk goes down them.`
      : side === 'late' ? 'Past their due, the oldest first.' : side === 'waiting' ? 'Out of the flow until they can go on, the longest there first.' : 'For a day to come, or put off until then.'
  // The desk is on it already: nothing to start. Today's own run counts for Today alone.
  const on = s.desk.status !== 'idle' && s.desk.plan?.mode === 'blitz' && !!s.desk.plan.today === (side === 'today')
  const startable = !v && (side === 'all' ? n > 0 : side === 'today' && groups.some((g) => g.key !== 'planned'))
  const start = () => act({ type: 'desk/deploy', mode: 'blitz', ...(side === 'today' ? { today: true } : {}) })
  const row = (e: Entry, i: number, g: (typeof groups)[number], still = false) => {
    const end = <span className="row-end flow-end"><span>{s.ledgers.find((l) => l.id === e.ledgerId)?.code ?? 'Tray'}</span><RowCrop e={e} now={now} /></span>
    if (marks) return <MarkRow key={e.id} e={e} on={marks.has(e.id)} now={now}>{end}</MarkRow>
    return <TaskRow key={e.id} e={e} i={i} now={now} still={still} onTap={() => { tap(); openTask(e.id, seenIn(current(), g)) }}>{end}</TaskRow>
  }
  return (
    <>
      <header className="top">
        <button type="button" className="btn back-btn" onClick={back}><ArrowLeft size={18} />Ledgers</button>
        <span className="spacer" />
        {onSearch && <motion.button type="button" className="btn icon-btn" aria-label="Find a task" onClick={onSearch} whileTap={{ scale: 0.9 }}><MagnifyingGlass size={18} /></motion.button>}
      </header>
      <div className="title-row"><h1 className="title">Flow</h1><SelectButton ids={groups.flatMap((g) => g.tasks.map((e) => e.id))} /></div>
      <Seg label="Which of the flow" options={sidesOf(s, side)} value={(v ? '' : side) as FlowSide} onChange={(to) => { tap(); show(null); turn(to) }} />
      <FlowViews on={v?.name ?? null} show={show} />
      {groups.length > 0 && <p className="help flow-said">{said}{marks ? <span> Tap what you mean.</span> : can && <span aria-hidden> Hold one to move it.</span>}</p>}
      {side === 'today' && !v && <DayWays />}
      {startable && !on && <button type="button" className="btn white flow-start" disabled={!!marks} onClick={start}><Play size={18} weight="fill" />{side === 'today' ? 'Start today' : 'Start the flow'}</button>}
      {groups.map((g) => (
        <section key={`${v?.name ?? side}-${g.key}`} aria-label={g.title ?? undefined}>
          {g.title && <h2 className="section-title list-head">{g.title}<span className="num">{g.tasks.length}<span className="sr-only">{g.tasks.length === 1 ? ' task' : ' tasks'}</span></span></h2>}
          {held(g) && !marks
            ? <HoldList ids={g.tasks.map((e) => e.id)} onMove={(id, over) => { const toIndex = placeAt(current(), over); if (toIndex !== null) act({ type: 'entry/move', id, toIndex }) }} row={(_, i, still) => row(g.tasks[i], i, g, still)} />
            : <div className={`list ${marks ? 'mark-list' : ''}`}>{g.tasks.map((e, i) => row(e, i, g))}</div>}
        </section>
      ))}
      {groups.length === 0 && <p className="empty flow-none">{v ? 'Nothing in this view.' : NOTHING[side]}</p>}
    </>
  )
}
