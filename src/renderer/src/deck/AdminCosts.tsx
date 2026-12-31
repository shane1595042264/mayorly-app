import { useState, type CSSProperties } from 'react'
import { ArrowSquareOut, ArrowsClockwise, Warning } from '@phosphor-icons/react'
import {
  dayLine, dollars, fillDays, HOUSE_KIND_LABEL, keyTrouble, shortDay,
  type AdminCosts as AdminCostsData, type CostDay, type SaleIs,
} from '../../../shared/admin'
import { PROVIDER_LABEL } from '../../../shared/ai/detect'
import { bridge } from '../bridge'
import { HOUSE_LOOK } from '../lib/planLook'
import { openHouseBilling } from './HouseKey'

// The same key in full, in Settings, Admin: the last thirty days, by model and what for, who used the most of it this month,
// and what stands against it, those who pay for Premium.

const answersLabel = (n: number) => (n === 1 ? '1 answer' : `${n.toLocaleString('en-US')} answers`)
const num = (n: number) => n.toLocaleString('en-US')

/** Why nobody can buy Premium now, and where in Stripe that is mended. */
const REFUSED: Partial<Record<SaleIs, { why: string; at: string }>> = {
  managed: { why: 'Nobody can buy Premium: Stripe refuses it for its Managed Payments. Until that is mended nothing with an AI in it is shut.', at: 'https://dashboard.stripe.com/settings/managed-payments' },
  key: { why: 'Nobody can buy Premium: Stripe does not know the key on the server.', at: 'https://dashboard.stripe.com/apikeys' },
  rights: { why: 'Nobody can buy Premium: the key on the server may not open a page to pay on.', at: 'https://dashboard.stripe.com/apikeys' },
  other: { why: 'Nobody can buy Premium: Stripe refuses the page to pay on.', at: 'https://dashboard.stripe.com/' },
}

function premiumNote(p: AdminCostsData['premium']): string {
  if (p.sale !== 'on' && p.paying === 0) return p.sale === 'asking' ? 'asking Stripe whether it can be bought' : 'not on sale'
  const gross = dollars(p.paying * p.cents * 10_000)
  const parts = [`${gross} a month before Stripe's share`]
  if (p.ending > 0) parts.push(`${p.ending} ending`)
  if (p.late > 0) parts.push(`${p.late} late`)
  return parts.join(', ')
}

export function AdminCosts({
  costs,
  error,
  loading,
  onRefresh,
  now,
}: {
  costs: AdminCostsData | null
  error: string | null
  loading: boolean
  onRefresh: () => void
  now: number
}) {
  const [tip, setTip] = useState<CostDay | null>(null)
  const days = costs ? fillDays(costs.days, 30, now) : []
  const peak = Math.max(0, ...days.map((d) => d.micro))
  const trouble = costs && keyTrouble(costs)

  return (
    <section className="admin-costs" style={{ '--plan': HOUSE_LOOK.color } as CSSProperties} aria-labelledby="admin-costs-title">
      <div className="admin-costs-head">
        <div>
          <h3
            id="admin-costs-title"
            className="side-title"
            data-setting="What Mayorly's own AI costs, cost, dollars, spend, key, billing, usage, Gemini, Premium, revenue, members"
          >
            What Mayorly's own AI costs
          </h3>
          {costs?.provider && <p className="admin-costs-sub">{PROVIDER_LABEL[costs.provider]}</p>}
        </div>
        <button type="button" className="btn ghost" onClick={onRefresh} disabled={loading}>
          <ArrowsClockwise size={14} className={loading ? 'spin' : undefined} aria-hidden /> Refresh
        </button>
      </div>

      {error && (
        <p className="field-error" role="status">
          {costs ? `Could not reach the server just now. Showing what was read last.` : error}
        </p>
      )}
      {!costs && !error && <p className="field-help">Loading</p>}

      {costs && (
        <>
          {costs.provider === null && (
            <p className="field-help">Mayorly has no AI of its own on this server.</p>
          )}

          <div className="admin-stats admin-costs-stats">
            <div className="admin-stat">
              <span className="caps admin-stat-label">This month</span>
              <span className="admin-stat-value num">{dollars(costs.month.micro)}</span>
              <span className="admin-stat-note">{answersLabel(costs.month.uses)}</span>
            </div>
            <div className="admin-stat">
              <span className="caps admin-stat-label">Today</span>
              <span className="admin-stat-value num">{dollars(costs.today.micro)}</span>
              <span className="admin-stat-note">{answersLabel(costs.today.uses)}, UTC</span>
            </div>
            <div className="admin-stat">
              <span className="caps admin-stat-label">So far</span>
              <span className="admin-stat-value num">{dollars(costs.total.micro)}</span>
              <span className="admin-stat-note">{costs.since ? `since ${shortDay(costs.since)}` : 'nothing counted yet'}</span>
            </div>
            <div className="admin-stat">
              <span className="caps admin-stat-label">Premium</span>
              <span className="admin-stat-value num">{num(costs.premium.paying)}</span>
              <span className="admin-stat-note">{premiumNote(costs.premium)}</span>
            </div>
          </div>

          {trouble && (
            <div className="admin-refused" role="status">
              <Warning size={18} weight="fill" aria-hidden />
              <p>{trouble.why}{trouble.said && <span> It says: {trouble.said}</span>}</p>
              <button type="button" className="btn small" onClick={() => bridge.openLink(trouble.at)}><ArrowSquareOut size={14} aria-hidden /> {trouble.open}</button>
            </div>
          )}

          {REFUSED[costs.premium.sale] && (
            <div className="admin-refused" role="status">
              <Warning size={18} weight="fill" aria-hidden />
              <p>{REFUSED[costs.premium.sale]!.why}{costs.premium.said && <span> Stripe says: {costs.premium.said}</span>}</p>
              <button type="button" className="btn small" onClick={() => bridge.openLink(REFUSED[costs.premium.sale]!.at)}><ArrowSquareOut size={14} aria-hidden /> Open Stripe</button>
            </div>
          )}

          <figure className="cost-chart">
            <figcaption className="cost-chart-head">
              <span>Last 30 days, UTC</span>
              <span className="cost-chart-tip mono num" aria-live="polite">
                {tip ? dayLine(tip) : 'Hover or focus a day'}
              </span>
            </figcaption>
            <div className="cost-plot">
              <span className="cost-axis-top mono num" aria-hidden>{peak > 0 ? dollars(peak) : '$0.00'}</span>
              <div className="cost-bars" role="group" aria-label="Daily cost, last 30 days in UTC" data-no-letters>
                {days.map((d) => (
                  <button
                    key={d.day}
                    type="button"
                    className={`cost-bar-col ${tip?.day === d.day ? 'is-on' : ''}`}
                    aria-label={dayLine(d)}
                    onMouseEnter={() => setTip(d)}
                    onMouseLeave={() => setTip((cur) => (cur?.day === d.day ? null : cur))}
                    onFocus={() => setTip(d)}
                    onBlur={() => setTip((cur) => (cur?.day === d.day ? null : cur))}
                  >
                    <span
                      className="cost-bar"
                      style={{ height: d.micro > 0 && peak > 0 ? `max(2px, ${(d.micro / peak) * 100}%)` : '0' }}
                      aria-hidden
                    />
                  </button>
                ))}
              </div>
              <div className="cost-axis-x mono num" aria-hidden>
                <span>{shortDay(days[0].day)}</span>
                <span>{shortDay(days[days.length - 1].day)}</span>
              </div>
            </div>
            <table className="sr-only">
              <caption>Daily cost of Mayorly's own AI, last 30 days in UTC</caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Answers</th>
                  <th scope="col">Dollars</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{shortDay(d.day)}</th>
                    <td>{d.uses}</td>
                    <td>{dollars(d.micro)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </figure>

          <div className="admin-costs-tables">
            <div className="cost-box">
              <h4 className="caps cost-box-title">By model and use, this month</h4>
              {costs.by.length === 0 ? (
                <p className="field-help">Nothing counted this month.</p>
              ) : (
                <div className="cost-table-wrap">
                  <table className="cost-table">
                    <caption className="sr-only">This month's cost by model and use</caption>
                    <thead>
                      <tr>
                        <th scope="col">Model</th>
                        <th scope="col">For</th>
                        <th scope="col" className="is-num">Answers</th>
                        <th scope="col" className="is-num">Tokens in</th>
                        <th scope="col" className="is-num">Tokens out</th>
                        <th scope="col" className="is-num">Searches</th>
                        <th scope="col" className="is-num">Dollars</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costs.by.map((r) => (
                        <tr key={`${r.model}:${r.kind}`}>
                          <td className="mono">{r.model || (r.kind === 'before' ? 'Earlier total' : 'Unknown')}{r.guessed && <span className="dim"> price guessed</span>}</td>
                          <td>{HOUSE_KIND_LABEL[r.kind]}</td>
                          <td className="mono num is-num">{num(r.uses)}</td>
                          <td className="mono num is-num">{num(r.input)}</td>
                          <td className="mono num is-num">{num(r.output)}</td>
                          <td className="mono num is-num">{num(r.searches)}</td>
                          <td className="mono num is-num">{dollars(r.micro)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="cost-box">
              <h4 className="caps cost-box-title">Most this month</h4>
              {costs.who.length === 0 ? (
                <p className="field-help">Nobody yet this month.</p>
              ) : (
                <div className="cost-table-wrap">
                  <table className="cost-table">
                    <caption className="sr-only">Accounts with the highest cost this month</caption>
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                        <th scope="col" className="is-num">Answers</th>
                        <th scope="col" className="is-num">Dollars</th>
                      </tr>
                    </thead>
                    <tbody>
                      {costs.who.map((r) => (
                        <tr key={r.email}>
                          <td className="mono cost-who-mail">{r.email}</td>
                          <td className="mono num is-num">{num(r.uses)}</td>
                          <td className="mono num is-num">{dollars(r.micro)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="admin-costs-foot">
            <p>Counted here, by the provider's list prices.</p>
            {costs.provider && (
              <button type="button" className="btn small" onClick={() => openHouseBilling(costs)}>
                <ArrowSquareOut size={14} aria-hidden /> Open billing
              </button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
