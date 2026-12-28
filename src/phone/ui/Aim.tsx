import { span, weekOf, type Ledger, type MayorlyState } from '@core/index'
import { THEME_COLORS } from '../../renderer/src/lib/themes'
import { hoursTyped } from '../record'
import '../aims.css'

// The hours a week somebody would like a ledger to have: set in its form, and shown on its page and in the Record as on
// a computer. It says how far the week is and nothing more: no word for too little, and nothing hangs on it.

/** On a ledger's page: this week, of what one would like. Nothing where nobody set one. */
export function Aim({ s, ledger, now }: { s: MayorlyState; ledger: Ledger; now: number }) {
  if (!ledger.aimMin) return null
  const ms = weekOf(s, ledger.id, now)
  return (
    <p className="aim">
      <i aria-hidden><b style={{ width: `${Math.min(100, (ms / 60_000 / ledger.aimMin) * 100)}%`, background: THEME_COLORS[ledger.theme ?? 'amber'] }} /></i>
      <span>{span(ms)} of {span(ledger.aimMin * 60_000)} this week</span>
    </p>
  )
}

/** In a ledger's form. `value` is as typed, so that a number half written stays as it is. */
export function AimField({ value, onChange }: { value: string; onChange: (to: string) => void }) {
  const wrong = hoursTyped(value) === undefined
  return (
    <>
      <label className="label" htmlFor="la">Hours a week you would like it to have</label>
      <input id="la" className="field" value={value} inputMode="decimal" enterKeyHint="done" maxLength={5} onChange={(e) => onChange(e.target.value)} placeholder="Any" aria-describedby="la-help" aria-invalid={wrong || undefined} />
      <p id="la-help" className={wrong ? 'error' : 'help'}>{wrong ? 'A number of hours, up to 100.' : 'Its page and the Record show how far the week is. Nothing hangs on it.'}</p>
    </>
  )
}
