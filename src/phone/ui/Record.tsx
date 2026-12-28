import { useState, type CSSProperties } from 'react'
import { ArrowLeft, CaretLeft, CaretRight, ClockCounterClockwise } from '@phosphor-icons/react'
import { span as timeOf } from '@core/index'
import { firstWeekday } from '../calendar'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { tap } from '../feel'
import { aimedOf, dayInitial, recordOf, SPANS, stretchOf, stretchSaid, type Span } from '../record'
import { useMayorly, useNow } from '../store'
import { LedgerDot, Seg } from './parts'
import '../aims.css'

// The record: what the desk had in it today, this week, this month, or any before it. Time, tomatoes and what was
// cleared, day by day and by ledger. It is there to be looked at: no goal, nothing counted in a row.

export function Record({ back, openPast }: { back: () => void; openPast: () => void }) {
  const s = useMayorly()
  const now = useNow(30_000)
  const [span, setSpan] = useState<Span>('day')
  const [ago, setAgo] = useState(0)
  const stretch = stretchOf(span, now, ago, firstWeekday())
  const r = recordOf(s, stretch, now)
  const title = stretchSaid(span, stretch, ago)
  const most = Math.max(...r.days.map((d) => d.focusMs), 1)
  const rows = aimedOf(s, span, r)
  const top = Math.max(...rows.map((b) => Math.max(b.focusMs, b.aimMs)), 1)
  const step = (by: number) => { tap(); setAgo((n) => Math.max(0, n + by)) }
  const dayName = (day: number) => new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(day)
  const worked = r.days.filter((d) => d.focusMs >= 60_000)
  return (
    <>
      <header className="top">
        <button type="button" className="btn back-btn" onClick={back}><ArrowLeft size={18} />Ledgers</button>
        <span className="spacer" />
        <button type="button" className="btn" onClick={openPast}><ClockCounterClockwise size={18} />History</button>
      </header>
      <h1 className="title">Record</h1>
      <Seg label="How much of it" options={SPANS} value={span} onChange={(to) => { tap(); setSpan(to); setAgo(0) }} />
      <div className="rec-when">
        <button type="button" className="btn icon-btn" aria-label={`The ${span} before`} onClick={() => step(1)}><CaretLeft size={18} /></button>
        <h2 aria-live="polite">{title}</h2>
        <button type="button" className="btn icon-btn" aria-label={`The ${span} after`} disabled={ago === 0} onClick={() => step(-1)}><CaretRight size={18} /></button>
      </div>
      <div className="stats rec-stats">
        <div className="stat"><b>{timeOf(r.focusMs)}</b><span>at the desk</span></div>
        <div className="stat"><b>{r.cleared}</b><span>cleared</span></div>
        <div className="stat lead"><b>{r.tomatoes}</b><span>{r.tomatoes === 1 ? 'tomato' : 'tomatoes'} harvested</span></div>
        <div className="stat"><b>{r.coins}</b><span>{r.coins === 1 ? 'coin' : 'coins'} earned</span></div>
      </div>
      {span !== 'day' && r.focusMs >= 60_000 && (
        <>
          <h2 className="section-title">Day by day</h2>
          <div className={`rec-days is-${span}`} role="img" aria-label={worked.map((d) => `${dayName(d.day)} ${timeOf(d.focusMs)}`).join(', ')}>
            {r.days.map((d, i) => (
              <span key={d.day} className={d.day > now ? 'is-ahead' : undefined}>
                <i style={{ height: `${d.focusMs ? Math.max(4, (d.focusMs / most) * 100) : 0}%` }} />
                <small>{dayInitial(span, d.day, i)}</small>
              </span>
            ))}
          </div>
          <p className="help">The longest day had {timeOf(most)}.</p>
        </>
      )}
      <h2 className="section-title">By ledger</h2>
      {rows.length === 0 ? <p className="empty">Nothing recorded {ago ? 'then' : span === 'day' ? 'yet today' : `yet this ${span}`}.</p> : (
        <ul className="list rec-ledgers">
          {rows.map((b) => {
            const l = s.ledgers.find((x) => x.id === b.ledgerId)
            return (
              <li key={b.ledgerId ?? 'none'} className="row" style={{ '--rest': l ? THEME_COLORS[l.theme ?? 'amber'] : 'var(--meta)' } as CSSProperties}>
                <span className="row-main">
                  <span className="rec-name"><LedgerDot ledger={l} />{l?.name ?? 'On no ledger'}<b className="num">{b.focusMs >= 60_000 || b.aimMs ? timeOf(b.focusMs) : ''}{!!b.aimMs && <span> of {timeOf(b.aimMs)}</span>}</b></span>
                  <span className={`rec-bar ${b.aimMs ? 'has-aim' : ''}`} aria-hidden><i style={{ width: `${(b.focusMs / top) * 100}%` }} />{!!b.aimMs && <b style={{ '--at': b.aimMs / top } as CSSProperties} />}</span>
                  <span className="row-sub">{[...(b.cleared ? [`${b.cleared} cleared`] : []), ...(b.focusMs >= 60_000 ? [`${Math.round((b.focusMs / r.focusMs) * 100)}% of the time`] : [])].join(', ') || (b.focusMs ? 'Under a minute' : ago ? 'Nothing that week' : 'Nothing yet this week')}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
