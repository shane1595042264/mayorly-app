import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { ArrowSquareOut, Warning } from '@phosphor-icons/react'
import {
  dayLine, dollars, fillDays, HOUSE_BILLING_URL, HOUSE_KIND_LABEL, keyTrouble, shortDay,
  type AdminCosts, type CostDay, type HouseKind,
} from '../../../shared/admin'
import { PROVIDER_LABEL } from '../../../shared/ai/detect'
import { bridge } from '../bridge'
import { HOUSE_LOOK } from '../lib/planLook'

// What Mayorly's own AI key has cost, on the AI tab beside the person's plans (MAYOR-200): for an admin alone, whose bill
// it is. Asked of the server while the tab is open, once a minute.

const KINDS: readonly Exclude<HouseKind, 'before'>[] = ['lines', 'siri', 'questions']

export interface HouseCostsState {
  costs: AdminCosts | null
  error: string | null
  busy: boolean
  read: () => Promise<void>
}

export function useHouseCosts(enabled: boolean): HouseCostsState {
  const [costs, setCosts] = useState<AdminCosts | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const read = useCallback(async () => {
    if (!enabled) return
    setBusy(true)
    try {
      setCosts(await bridge.admin.costs())
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) {
      setCosts(null)
      setError(null)
      return
    }
    void read()
    const timer = setInterval(() => void read(), 60_000)
    return () => clearInterval(timer)
  }, [enabled, read])

  return { costs, error, busy, read }
}

export function openHouseBilling(costs: AdminCosts | null): boolean {
  if (!costs?.provider) return false
  bridge.openLink(HOUSE_BILLING_URL[costs.provider])
  return true
}

export function HouseKey({ state, now, selected }: { state: HouseCostsState; now: number; selected: boolean }) {
  const { costs, error, busy, read } = state
  const [tip, setTip] = useState<CostDay | null>(null)
  const { icon: Mark, color } = HOUSE_LOOK

  const days = costs ? fillDays(costs.days, 14, now) : []
  const peak = Math.max(0, ...days.map((d) => d.micro))
  const byKind = (k: HouseKind) => (costs?.by ?? []).filter((r) => r.kind === k).reduce(
    (sum, r) => ({ uses: sum.uses + r.uses, micro: sum.micro + r.micro }),
    { uses: 0, micro: 0 },
  )
  const rest = (['check', 'before'] as const).map((kind) => ({ kind, ...byKind(kind) })).filter((r) => r.uses > 0)
  const trouble = costs && keyTrouble(costs)

  return (
    <section
      className={`ai-card ai-house ${selected ? 'sel' : ''}`}
      data-row="house"
      style={{ '--plan': color } as CSSProperties}
      aria-label="Mayorly's AI key"
    >
      <h3 className="ai-name">
        <Mark size={20} weight="fill" aria-hidden />
        <span>Mayorly's AI key</span>
        {costs?.provider && <span className="ai-plan">{PROVIDER_LABEL[costs.provider]}</span>}
      </h3>

      {error && (
        <p className="ai-say ai-house-err" role="status">
          {costs ? `Could not reach the server just now. Showing what was read last.` : `Could not reach the server just now: ${error}`}
        </p>
      )}

      {!costs && !error && <p className="ai-say dim">{busy ? 'Reading it.' : 'Not read yet.'}</p>}

      {costs && costs.provider === null && (
        <p className="ai-say">Mayorly has no AI of its own on this server.</p>
      )}

      {trouble && (
        <p className="ai-say ai-house-trouble" role="status">
          <Warning size={16} weight="fill" aria-hidden />
          <span>{trouble.why}{trouble.said && <span className="dim"> It says: {trouble.said}</span>}</span>
        </p>
      )}

      {costs && costs.provider !== null && (
        <>
          <p className="ai-big">
            <b className="num">{dollars(costs.month.micro)}</b>
            <span>this month</span>
          </p>

          <div className="ai-house-chart">
            <div className="ai-house-tip mono num" aria-live="polite">
              {tip ? dayLine(tip) : 'Last 14 days'}
            </div>
            <div className="ai-house-bars" role="group" aria-label="Last 14 days, UTC" data-no-letters>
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
          </div>

          <dl className="ai-house-rows">
            <div>
              <dt>Today</dt>
              <dd className="mono num">{dollars(costs.today.micro)}</dd>
            </div>
            <div>
              <dt>So far{costs.since ? <span className="dim"> since {shortDay(costs.since)}</span> : null}</dt>
              <dd className="mono num">{dollars(costs.total.micro)}</dd>
            </div>
          </dl>

          <dl className="ai-house-rows ai-house-kinds">
            {KINDS.map((k) => {
              const row = byKind(k)
              return (
                <div key={k}>
                  <dt>{HOUSE_KIND_LABEL[k]}</dt>
                  <dd className="mono num">
                    <span className="dim">{row.uses}</span>
                    <span>{dollars(row.micro)}</span>
                  </dd>
                </div>
              )
            })}
            {rest.map((r) => (
              <div key={r.kind}>
                <dt>{HOUSE_KIND_LABEL[r.kind]}</dt>
                <dd className="mono num">
                  <span className="dim">{r.uses}</span>
                  <span>{dollars(r.micro)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}

      <div className="ai-house-foot">
        {costs?.provider && <p className="ai-house-note">Counted here, by the provider's list prices.</p>}
        <div className="form-actions">
          {error && !costs && (
            <button type="button" className="btn small" disabled={busy} onClick={() => void read()}>Read again</button>
          )}
          {costs?.provider && (
            <button type="button" className="btn small" onClick={() => (trouble ? bridge.openLink(trouble.at) : openHouseBilling(costs))}>
              <ArrowSquareOut size={14} aria-hidden /> {trouble?.open ?? 'Open billing'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
