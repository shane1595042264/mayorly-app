import { useState } from 'react'
import { clockHere } from '@core/index'
import type { GoogleAccount } from '../../../shared/gcal'
import { bridge } from '../bridge'
import '../styles/gcalout.css'

type How = 'on' | 'keep' | 'delete' | 'retry'

/** The plan in this Google account, in a calendar of its own and both ways (docs/google-calendar.md). `other`: the account that has it already. */
export function GooglePlan({ account, other }: { account: GoogleAccount; other: string | null }) {
  const [busy, setBusy] = useState<How | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const plan = account.plan
  const on = !!plan?.on
  const run = async (how: How) => {
    setBusy(how)
    setMsg(null)
    setLeaving(false)
    try {
      const r = await bridge.calendar.planGoogle(account.id, how)
      // What is wrong stands in the row by itself.
      if (r.ok || how === 'on') setMsg(r.message || null)
      else if (how !== 'retry') setMsg(r.message)
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }
  const error = plan?.error
  return (
    <div className="gcal-plan">
      <label className="check">
        <input type="checkbox" checked={busy === 'on' || (on && !leaving)} disabled={!!busy || (!on && !!other)} onChange={(e) => (e.target.checked ? leaving ? setLeaving(false) : void run('on') : setLeaving(true))} />
        <span className="check-box" aria-hidden />
        <span>Put my plan into Google Calendar</span>
      </label>
      <p className="field-help">
        {!on && other
          ? `Your plan goes to ${other}. It can be in one account at a time.`
          : 'Your sessions and events, in a calendar of their own there called Mayorly. What you move, add or delete in it is done here too. Their titles and notes go to Google for that.'}
      </p>
      {leaving && (
        <div className="gcal-plan-ask" role="group" aria-label="What becomes of the calendar Mayorly in Google">
          <span>Does the calendar Mayorly go from Google too?</span>
          <button type="button" className="btn" autoFocus onClick={() => void run('keep')}>Keep it</button>
          <button type="button" className="btn" onClick={() => void run('delete')}>Delete it</button>
          <button type="button" className="btn ghost" onClick={() => setLeaving(false)}>Leave it on</button>
        </div>
      )}
      {error && !busy && (
        <div className="gcal-plan-ask">
          <span className="field-help field-error" role="status">{error.says}</span>
          {error.fix && <button type="button" className="btn" onClick={() => bridge.answers?.open(error.fix!)}>Open Google's page</button>}
          {error.again ? <button type="button" className="btn" onClick={() => void run('on')}>Turn it on again</button> : <button type="button" className="btn" onClick={() => void run('retry')}>Try now</button>}
        </div>
      )}
      <Stand text={busy === 'on' ? 'Google asks you in the browser' : busy === 'delete' ? 'Deleting the calendar' : busy ? 'A moment' : on && !error && !leaving ? stands(plan!) : msg && !error ? msg : null} />
    </div>
  )
}

const Stand = ({ text }: { text: string | null }) => <p className="field-help gcal-plan-stand" role="status">{text}</p>

/** How it stands while nothing is wrong. */
function stands({ at, owner, waits }: NonNullable<GoogleAccount['plan']>): string {
  if (waits) return `${waits[0].toUpperCase()}${waits.slice(1)} was used last, so that one writes it, if this is on there too.`
  const same = at === null ? 'It goes there in a moment.' : `The same here and there at ${clockHere(at)}.`
  return owner ? `${same} It is in the Google account ${owner}.` : same
}
