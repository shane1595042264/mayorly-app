import { useMemo, useState } from 'react'
import { barsOf, chartOf, dayAt, span, type Bar, type Id, type MayorlyState, type Stretch } from '@core/index'
import { ledgerVars } from '../lib/themes'

// Focus time in bars, one part a ledger in that ledger's own colour, the couch hatched on top, since it is no ledger's.
// Which is which is never told by the colour alone: the legend names them, the bar under the pointer or the keys says its
// numbers, and all of it is in a table for whoever has it read to them. Each bar is a way in: a day, or a month of a year.

export const barRow = (b: Stretch): Id => `bar:${b.from}`
/** So many ledgers have a colour of their own here; the rest of them stand together. */
const APART = 8
const HOUR = 3_600_000
/** What a line of the chart may stand at. */
const STEPS = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 50, 100, 200, 500].map((h) => h * HOUR)

interface Part { key: string; code: string; name: string; ms: number; ledgerId?: Id | null; kind: 'ledger' | 'none' | 'rest' | 'couch' }

export function RecordChart({ s, x, now, sel, into, pick }: { s: MayorlyState; x: Stretch; now: number; sel: Id | null; into: (b: Stretch) => void; pick: (id: Id) => void }) {
  const tz = s.settings.calendar.tz
  const asOf = now >= x.from && now < x.to ? now : x.to
  const bars = useMemo(() => chartOf(s, barsOf(x, tz), asOf), [s, x.from, x.span, tz, asOf])
  const [hover, setHover] = useState<Id | null>(null)
  const f = useMemo(() => {
    const of = (o: Intl.DateTimeFormatOptions) => { const d = new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' }); return (t: number) => d.format(Date.parse(dayAt(t, tz))) }
    return { month: of({ month: 'short' }), weekday: of({ weekday: 'short' }), date: of({ day: 'numeric' }), day: of({ weekday: 'short', month: 'short', day: 'numeric' }), whole: of({ month: 'long', year: 'numeric' }) }
  }, [tz])

  // The most time first, as the parts stand in a bar, from its foot up.
  const sums = new Map<Id | null, number>()
  for (const b of bars) for (const l of b.ledgers) sums.set(l.ledgerId, (sums.get(l.ledgerId) ?? 0) + l.ms)
  const order = [...sums].sort((a, b) => b[1] - a[1]).map(([id]) => id)
  const apart = new Set(order.length > APART ? order.slice(0, APART - 1) : order)
  const partOf = (ledgerId: Id | null, ms: number): Part => {
    const l = s.ledgers.find((y) => y.id === ledgerId)
    if (!apart.has(ledgerId)) return { key: 'rest', code: 'MORE', name: 'The others', ms, kind: 'rest' }
    return l ? { key: l.id, code: l.code, name: l.name, ms, ledgerId, kind: 'ledger' } : { key: 'none', code: 'FREE', name: 'No ledger', ms, kind: 'none' }
  }
  const partsOf = (b: Bar): Part[] => {
    const parts: Part[] = []
    for (const l of b.ledgers) {
      const p = partOf(l.ledgerId, l.ms)
      const had = parts.find((y) => y.key === p.key)
      had ? (had.ms += p.ms) : parts.push(p)
    }
    if (b.couchMs) parts.push({ key: 'couch', code: 'COUCH', name: 'On the couch', ms: b.couchMs, kind: 'couch' })
    return parts
  }
  const look = (p: Part) => ({ className: p.kind === 'ledger' ? '' : `is-${p.kind}`, style: p.kind === 'ledger' ? ledgerVars(s.ledgers.find((l) => l.id === p.ledgerId)) : undefined })
  const legend = [...new Map(bars.flatMap(partsOf).map((p) => [p.key, p])).values()]
    .sort((a, b) => rank(a, order) - rank(b, order))

  const most = Math.max(...bars.map((b) => b.focusMs + b.couchMs), 0)
  const step = STEPS.find((h) => h * 4 >= most) ?? 1000 * HOUR
  const top = Math.max(1, Math.ceil(most / step)) * step
  const lines = Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step)
  const thisOne = (b: Bar) => (x.span === 'day' ? b.from === x.from : now >= b.from && now < b.to)
  const label = (b: Bar) => (x.span === 'year' ? f.month(b.from) : x.span === 'month' ? f.date(b.from) : f.weekday(b.from))
  const says = (b: Bar) => (x.span === 'year' ? f.whole(b.from) : f.day(b.from))
  // The numbers of the bar the keys are on show as those of the one under the pointer do.
  const shown = hover ?? sel
  if (!most) return <p className="dim small rec-empty">No desk time {x.span === 'day' ? 'in these seven days' : x.span === 'week' ? 'in this week' : x.span === 'month' ? 'in this month' : 'in this year'}.</p>
  return (
    <figure className={`rec-chart is-${x.span}`}>
      <div className="rec-plot" onMouseLeave={() => setHover(null)}>
        {lines.map((h) => <span key={h} className="rec-line" style={{ bottom: `calc(var(--foot) + (100% - var(--foot)) * ${h / top})` }} aria-hidden><span className="mono num">{span(h)}</span></span>)}
        {bars.map((b, i) => {
          const id = barRow(b)
          const ahead = b.from > now
          const parts = partsOf(b)
          return (
            <button key={b.from} type="button" data-row={ahead ? undefined : id} disabled={ahead} tabIndex={-1} aria-label={`Open ${says(b)}`} className={`rec-bar ${sel === id ? 'is-selected' : ''} ${thisOne(b) ? 'is-now' : ''}`}
              onMouseEnter={() => setHover(id)} onClick={() => { pick(id); into(b) }}>
              <span className="rec-stack" aria-hidden>
                {parts.map((p) => <i key={p.key} className={look(p).className} style={{ ...look(p).style, height: `${(p.ms / top) * 100}%` }} />)}
              </span>
              <span className="rec-bar-label" aria-hidden>{x.span !== 'month' || i % 7 === 0 || thisOne(b) ? label(b) : ''}</span>
              {shown === id && (
                <span className={`rec-tip ${i > bars.length / 2 ? 'is-left' : ''}`} aria-hidden>
                  <b>{says(b)}</b>
                  {parts.length === 0 && <span className="dim">Nothing on the desk</span>}
                  {[...parts].reverse().map((p) => <span key={p.key} className="rec-tip-row"><i className={`rec-swatch ${look(p).className}`} style={look(p).style} />{p.name}<span className="mono num">{span(p.ms)}</span></span>)}
                  {parts.length > 1 && b.focusMs > 0 && <span className="rec-tip-row is-sum">Focus<span className="mono num">{span(b.focusMs)}</span></span>}
                </span>
              )}
            </button>
          )
        })}
      </div>
      <figcaption className="rec-legend">
        {legend.map((p) => <span key={p.key}><i className={`rec-swatch ${look(p).className}`} style={look(p).style} aria-hidden />{p.name}</span>)}
      </figcaption>
      <table className="sr-only">
        <caption>Time on the desk by {x.span === 'year' ? 'month' : 'day'}</caption>
        <thead><tr><th scope="col">{x.span === 'year' ? 'Month' : 'Day'}</th><th scope="col">Focus</th>{legend.map((p) => <th key={p.key} scope="col">{p.name}</th>)}</tr></thead>
        <tbody>
          {bars.filter((b) => b.from <= now).map((b) => {
            const parts = partsOf(b)
            return <tr key={b.from}><th scope="row">{says(b)}</th><td>{span(b.focusMs)}</td>{legend.map((p) => <td key={p.key}>{span(parts.find((y) => y.key === p.key)?.ms ?? 0)}</td>)}</tr>
          })}
        </tbody>
      </table>
    </figure>
  )
}

/** Where a part stands in the legend: as in a bar, from its foot up, the others together after the ledgers and the couch last. */
const rank = (p: Part, order: (Id | null)[]): number => (p.kind === 'couch' ? 1e6 : p.kind === 'rest' ? 1e5 : p.kind === 'none' ? order.findIndex((id) => id === null) : order.indexOf(p.ledgerId!))
