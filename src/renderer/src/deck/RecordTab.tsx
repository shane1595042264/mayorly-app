import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight } from '@phosphor-icons/react'
import {
  balance, barsOf, clockHere, entrySpentMs, entryTomatoes, pastText, dayAt, plannedMs, recordOf, span, stretchBeside, stretchOf, stretchSaid, tookOf, tookSaid,
  TOOK_LEAST, type Entry, type MayorlyState, type RecordSpan, type Stretch,
} from '@core/index'
import { bridge } from '../bridge'
import { askedHistory, readHistory, type HistoryAsk } from '../lib/found'
import { actionFor, keyLabel, keymapOpen, keysFor, recordUse } from '../lib/keymap'
import { lettered } from '../lib/letters'
import { useListKeys } from '../lib/listkeys'
import { ledgerVars } from '../lib/themes'
import { tip } from '../lib/tips'
import { current, useNow } from '../store'
import { EntryHistory } from './EntryHistory'
import { RecordBack } from './RecordBack'
import { barRow, RecordChart } from './RecordChart'
import { Tomatoes } from './Tomatoes'
import '../styles/record.css'

// What the desk recorded: a day, a week, a month or a year of it (core/record.ts), the bars it is made of, and how long
// things take. [ and ] go back and on, + and - to a longer stretch and a shorter one, t to now; the arrows walk the bars,
// the ledgers and what was cleared, Enter goes into one and Backspace out again. It says what there was, and never
// whether that was enough. m turns to the look back over the week (RecordBack.tsx), H to the history.

const SPANS: { id: RecordSpan; label: string }[] = [{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }]
const RECORD_KEYS = [
  'list.left', 'list.right', 'list.top', 'list.bottom', 'list.history', 'list.market', 'list.restore',
  'cal.prevWeek', 'cal.nextWeek', 'cal.today', 'move.bigger', 'move.smaller',
] as const
/** So many of what was cleared stand here; the history has them all. */
const CLEARED = 10

export function RecordTab({ s }: { s: MayorlyState }) {
  const [history, setHistory] = useState<HistoryAsk | null>(askedHistory)
  const [back, setBack] = useState(false)
  // Kept here, so what was looked at is still there on the way back from the history. A null `at` is now, whatever day that gets to be.
  const [look, setLook] = useState<{ span: RecordSpan; at: number | null }>({ span: 'day', at: null })
  useEffect(() => readHistory(setHistory), [])
  // Years of what was cleared stand still: no clock runs over them.
  if (history) return <EntryHistory key={history.id ?? history.query ?? ''} s={s} initialView={history.view} initialOpen={history.id} initialQuery={history.query} back={() => setHistory(null)} />
  const open = (id?: string) => setHistory({ view: 'cleared', id })
  if (back) return <RecordBack s={s} back={() => setBack(false)} openHistory={open} />
  return <Page s={s} look={look} setLook={setLook} openHistory={open} openBack={() => setBack(true)} />
}

function Page({ s, look, setLook, openHistory, openBack }: { s: MayorlyState; look: { span: RecordSpan; at: number | null }; setLook: (l: { span: RecordSpan; at: number | null }) => void; openHistory: (id?: string) => void; openBack: () => void }) {
  const tz = s.settings.calendar.tz
  const now = useNow(5000)
  const x = stretchOf(look.span, look.at ?? now, tz)
  const isNow = now >= x.from && now < x.to
  // What is over stands as it was: only what holds now is counted again as the time goes on.
  const asOf = isNow ? now : x.to
  const r = useMemo(() => recordOf(s, x, asOf), [s, x.from, x.span, asOf])
  const today = isNow && x.span === 'day'
  const planned = today ? plannedMs(s, now, x.to) : 0
  const took = useMemo(() => tookOf(s), [s])
  // Today they are the last ones cleared, whatever day that was, so the page is never bare in the morning.
  const last = useMemo(() => (today ? s.entries.filter((e) => e.doneAt !== null).sort((a, b) => b.doneAt! - a.doneAt!) : r.cleared), [today, s.entries, r.cleared])
  const cleared = last.slice(0, CLEARED)
  const bars = useMemo(() => barsOf(x, tz).filter((b) => b.from <= now), [x.from, x.span, tz])

  /** To the stretch a moment is in, or to now, which goes on as the time does. `keep`: the keys stay on that moment's bar; else they are on none. */
  const go = (sp: RecordSpan, at: number | null, keep = false) => {
    const y = stretchOf(sp, at ?? Date.now(), tz)
    const bar = keep && at !== null ? barsOf(y, tz).find((b) => at >= b.from && at < b.to) : undefined
    setSel(bar ? barRow(bar) : null)
    setLook({ span: sp, at: Date.now() >= y.from && Date.now() < y.to ? null : at })
  }
  const beside = (by: -1 | 1) => { const y = stretchBeside(x, by, tz); if (y.from <= Date.now()) go(x.span, y.from) }
  const into = (b: Stretch) => go(b.span, b.from, b.span === 'day')
  /** A longer stretch or a shorter one, round the bar the keys are on, else round the last of these days that has been. */
  const to = (sp: RecordSpan) => { const on = bars.find((b) => barRow(b) === sel); go(sp, on?.from ?? Math.min(x.to - 1, Date.now()), !!on) }
  const wider = (by: -1 | 1) => { const sp = SPANS[SPANS.findIndex((y) => y.id === x.span) + by]; if (sp) to(sp.id) }

  // Over a week the hours one would like a ledger to have stand beside what it had, also for one that had none.
  const aims = new Map(x.span === 'week' ? s.ledgers.flatMap((l) => (l.aimMin ? [[l.id as string | null, l.aimMin * 60_000] as const] : [])) : [])
  const rows = [...r.ledgers, ...[...aims.keys()].filter((id) => !r.ledgers.some((l) => l.ledgerId === id)).map((ledgerId) => ({ ledgerId, focusMs: 0, cleared: 0, tomatoes: 0, earned: 0 }))]
  // From the latest bar back: the keys begin at now.
  const ids = [...bars.map(barRow).reverse(), ...rows.map((l) => `led:${l.ledgerId ?? ''}`), ...cleared.map((e) => e.id)]
  const { sel, setSel } = useListKeys(ids, ({ action, id }) => {
    if (action === 'list.history') openHistory()
    else if (action === 'list.market') openBack()
    else if (action === 'list.restore') void bridge.undo()
    else if (action === 'list.go' && id) {
      const bar = bars.find((b) => barRow(b) === id)
      if (bar) into(bar)
      else if (id.startsWith('led:')) { if (id !== 'led:') bridge.run(`open:l:${id.slice(4)}`); else return false }
      else openHistory(id)
    } else return false
    return true
  }, true, { spatial: true })

  // The keys of the calendar turn it, those that size the tomato size it, and Backspace goes out as from any page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keymapOpen() || e.altKey || e.ctrlKey || e.metaKey) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return
      const st = current()
      if (!st) return
      const a = actionFor(e, 'cal', st.settings) ?? actionFor(e, 'move', st.settings) ?? actionFor(e, 'shelf', st.settings)
      if (a === 'cal.prevWeek') beside(-1)
      else if (a === 'cal.nextWeek') beside(1)
      else if (a === 'cal.today') go(x.span, null)
      else if (a === 'move.bigger' || a === 'shelf.back') wider(1)
      else if (a === 'move.smaller') wider(-1)
      else return
      e.preventDefault()
      recordUse(a)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const key = (id: string) => <i className="key">{keyLabel(keysFor(id, s.settings)[0] ?? '')}</i>
  const most = Math.max(1, ...rows.map((l) => Math.max(l.focusMs, aims.get(l.ledgerId) ?? 0)))
  const name = stretchSaid(x, now, tz)
  const day = (t: number) => pastText(dayAt(t, tz), dayAt(now, tz))
  return (
    <div className="rec" {...lettered(true, 'record', RECORD_KEYS)}>
      <header className="rec-head">
        <div className="seg" role="radiogroup" aria-label="How much at once">
          {SPANS.map((sp, i) => {
            const by = i - SPANS.findIndex((y) => y.id === x.span)
            // The key goes one step; further than that has none to show.
            const teach = by === 1 ? tip('move.bigger', 'a longer stretch') : by === -1 ? tip('move.smaller', 'a shorter stretch') : {}
            return <button key={sp.id} type="button" role="radio" aria-checked={by === 0} className={by === 0 ? 'on' : ''} onClick={() => to(sp.id)} {...teach}>{sp.label}</button>
          })}
        </div>
        <div className="rec-turn">
          <button type="button" className="icon-btn" data-letter-show="" aria-label={`The ${x.span} before`} title={`The ${x.span} before`} onClick={() => beside(-1)} {...tip('cal.prevWeek', `the ${x.span} before`)}><ArrowLeft size={15} /></button>
          <h2 aria-live="polite">{name}</h2>
          <button type="button" className="icon-btn" data-letter-show="" aria-label={`The ${x.span} after`} title={`The ${x.span} after`} disabled={x.to > now} onClick={() => beside(1)} {...tip('cal.nextWeek', `the ${x.span} after`)}><ArrowRight size={15} /></button>
          {!isNow && <button type="button" className="btn ghost small" onClick={() => go(x.span, null)} {...tip('cal.today', 'back to now')}>Now {key('cal.today')}</button>}
        </div>
        <span className="grow" />
        <button type="button" className="btn small" title="The week behind you and the one ahead, a minute of it" onClick={openBack} {...tip('list.market', 'look back over the week')}>Look back {key('list.market')}</button>
        <button type="button" className="btn ghost small" title="Everything cleared, and the trash" onClick={() => openHistory()} {...tip('list.history', 'open the history')}>History {key('list.history')}</button>
      </header>

      <section className="rec-tiles" aria-label={name}>
        <Tile big={span(r.focusMs)} label={today ? 'Focus today' : 'Focus'} />
        {today ? <Tile big={planned ? span(planned) : 'none'} label="Still planned today" /> : <Tile big={span(r.couchMs)} label="On the couch" />}
        <Tile big={r.tomatoes.toLocaleString()} label={r.tomatoes === 1 ? 'Tomato' : 'Tomatoes'} />
        <Tile big={r.earned ? `+${r.earned.toLocaleString()}` : '0'} label="Coins earned" />
        <Tile big={r.cleared.length.toLocaleString()} label="Entries cleared" />
        {today ? <Tile big={balance(s).toLocaleString()} label="Balance" /> : <Tile big={r.spent.toLocaleString()} label="Coins spent" />}
      </section>

      <section className="rec-chart-part" data-no-letters>
        <h3 className="side-title caps">{x.span === 'day' ? (today ? 'Last 7 days' : `The 7 days to ${name === 'Yesterday' ? 'yesterday' : name}`) : x.span === 'year' ? 'By month' : 'By day'}</h3>
        <RecordChart s={s} x={x} now={now} sel={sel} into={into} pick={setSel} />
      </section>

      <section className="rec-by">
        <h3 className="side-title caps">By ledger</h3>
        {rows.length === 0 ? <p className="dim small">{today ? 'No desk time yet today.' : 'No desk time, and nothing cleared.'}</p> : (
          <table className="rec-table">
            <thead><tr><th scope="col">Ledger</th><th scope="col" className="rec-track-head"><span className="sr-only">Share</span></th><th scope="col">Focus</th><th scope="col">Cleared</th><th scope="col">Tomatoes</th><th scope="col">Coins</th></tr></thead>
            <tbody data-no-letters>
              {rows.map((b) => {
                const l = s.ledgers.find((y) => y.id === b.ledgerId)
                const id = `led:${b.ledgerId ?? ''}`
                const none = <span className="rec-none">0</span>
                return (
                  <tr key={id} data-row={id} className={sel === id ? 'is-selected' : ''} style={l ? ledgerVars(l) : undefined} onClick={() => setSel(id)}>
                    <th scope="row"><i className={`rec-swatch ${l ? '' : 'is-none'}`} aria-hidden /><span className="mono">{l?.code ?? 'FREE'}</span>{l ? <button type="button" className="history-title dim" title="Open the ledger" onClick={() => bridge.run(`open:l:${l.id}`)} {...tip('list.go', 'open the ledger you are on')}>{l.name}</button> : <span className="dim">No ledger</span>}</th>
                    <td className="rec-track" aria-hidden><i style={{ width: `${(b.focusMs / most) * 100}%` }} className={l ? '' : 'is-none'} />{aims.has(b.ledgerId) && <b style={{ '--at': aims.get(b.ledgerId)! / most } as CSSProperties} />}</td>
                    <td className="mono num">{b.focusMs ? span(b.focusMs) : none}{aims.has(b.ledgerId) && <span className="dim"> of {span(aims.get(b.ledgerId)!)}</span>}</td>
                    <td className="mono num">{b.cleared || none}</td>
                    <td className="mono num">{b.tomatoes || none}</td>
                    <td className="mono num">{b.earned || none}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="rec-cleared">
        <h3 className="side-title caps">{today ? 'Cleared last' : 'Cleared'}</h3>
        {cleared.length === 0 ? <p className="dim small">{today ? 'Nothing cleared yet.' : 'Nothing was cleared.'}</p> : (
          <ol className="rec-done">
            {cleared.map((e) => <Done key={e.id} s={s} e={e} now={now} when={x.span === 'day' && !today ? null : day(e.doneAt!)} on={sel === e.id} open={() => openHistory(e.id)} />)}
          </ol>
        )}
        {last.length > CLEARED && <p className="dim small">And {(last.length - CLEARED).toLocaleString()} more, <button type="button" className="rec-link" onClick={() => openHistory()} {...tip('list.history', 'open the history')}>in the history</button>.</p>}
      </section>

      <section className="rec-took">
        <h3 className="side-title caps">How long things take</h3>
        {took.length === 0 ? <p className="dim small">Nothing to say yet: that needs {TOOK_LEAST} cleared tasks of one ledger that had an estimate and time on the desk.</p> : (
          <>
            <ul>
              {took.map((t) => {
                const l = s.ledgers.find((y) => y.id === t.ledgerId)
                return <li key={t.ledgerId ?? ''} style={l ? ledgerVars(l) : undefined}><i className={`rec-swatch ${l ? '' : 'is-none'}`} aria-hidden />{tookSaid(l?.name ?? 'What has no ledger', t)} <span className="dim mono num">{t.n} tasks</span></li>
              })}
            </ul>
            <p className="dim small">Of the last cleared tasks that had an estimate, half took longer than that and half less.</p>
          </>
        )}
      </section>

      {today && (
        <section className="rec-clerk">
          <h3 className="side-title caps">Clerk log</h3>
          <ol className="log mono">
            {s.clerkLog.slice(-14).reverse().map((line, i) => (
              <li key={`${line.at}-${i}`}>
                <span className="dim">{clockHere(line.at)}</span>
                <span>{line.text}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}

/** One that was cleared: its ledger, its name, when, and what it took, or only when, where it is `narrow`. A click opens it in the history. */
export function Done({ s, e, now, when, on, narrow = false, open }: { s: MayorlyState; e: Entry; now: number; when: string | null; on: boolean; narrow?: boolean; open: () => void }) {
  const l = s.ledgers.find((x) => x.id === e.ledgerId)
  const ms = entrySpentMs(s, e.id, now)
  return (
    <li data-row={e.id} className={on ? 'is-selected' : ''} style={l ? ledgerVars(l) : undefined}>
      <span className="mono dim">{l?.code ?? 'TRY'}</span>
      <button type="button" className="history-title" title="Open it in the history" onClick={open} {...tip('list.go', 'open the row you are on in the history')}>{e.title}</button>
      <span className="row-time mono num">
        {when && <span className="dim">{when}</span>}
        {!narrow && <Tomatoes n={entryTomatoes(s, e.id, now)} />}
        {!narrow && ms >= 60_000 && span(ms)}
      </span>
    </li>
  )
}

function Tile({ big, label }: { big: string; label: string }) {
  return (
    <div className="tile">
      <span className="tile-big num">{big}</span>
      <span className="tile-label caps">{label}</span>
    </div>
  )
}
