import { useEffect, useState } from 'react'
import { Crown } from '@phosphor-icons/react'
import { ALL_FREE, PREMIUM, premiumWords, trialWords, withoutIt } from '../../../shared/premium'
import { bridge } from '../bridge'
import { requestDeckTab } from '../lib/deckTab'
import { usePremium } from '../lib/premium'
import { useAccount } from '../store'
import { Row } from './SettingsParts'

// Premium in Settings, Account: how it stands, the way to Stripe's page and back, what it does, and how to have that for free (shared/premium.ts).

export function PremiumRow() {
  const { p } = usePremium()
  const account = useAccount()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [away, setAway] = useState(false)
  const stands = JSON.stringify([p?.on, p?.via, p?.ends, p?.late])
  // Paid, or ended: what the page was opened for is done.
  useEffect(() => setAway(false), [stands])
  useEffect(() => void bridge.ai.premium('look'), [])
  const w = premiumWords(p, !!account)
  const trial = trialWords(p, !!account)
  const run = async (act: 'buy' | 'manage' | 'try' | 'signIn') => {
    setBusy(true)
    setError(null)
    try {
      const why = act === 'signIn' ? (await bridge.signIn(), null) : await bridge.ai.premium(act)
      setError(why)
      setAway(!why && (act === 'buy' || act === 'manage'))
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Row
      title="Premium"
      desc="An AI of Mayorly's own, for who has none or wants nothing to set up. All the rest is free, and what is free today stays free."
      setting="premium, subscription, subscribe, pay, paid, price, cost, money, upgrade, billing, cancel, receipt, card, free version, what is free, trial, try it"
    >
      <div className={`premium-stands ${p?.on ? 'is-on' : ''}`}>
        <Crown size={22} weight={p?.on ? 'fill' : 'regular'} aria-hidden />
        <div><b>{w.title}</b><p>{w.sub}</p></div>
        {trial && <button type="button" className="btn" disabled={busy} onClick={() => void run('try')}>{trial.button}</button>}
        {w.act && <button type="button" className={`btn ${w.act === 'manage' ? '' : 'primary'}`} disabled={busy} onClick={() => void run(w.act!)}>{busy ? 'One moment' : w.act === 'buy' ? 'Get Premium' : w.act === 'manage' ? 'Card, receipts, end it' : 'Sign in with Google'}</button>}
      </div>
      {trial && <p className="field-help">{trial.button}: {trial.sub[0].toLowerCase()}{trial.sub.slice(1)}</p>}
      {away && <p className="field-help" role="status">It is open in your browser, on Stripe's page. This changes by itself a few seconds after you are done there.</p>}
      {error && <span className="field-error" role="alert">{error}</span>}
      <dl className="premium-parts">
        {PREMIUM.map((x) => <div key={x.id}><dt>{x.name}</dt><dd>{x.what} <span>{withoutIt(x)}</span></dd></div>)}
      </dl>
      <p className="field-help">{ALL_FREE}</p>
      <div className="btn-row"><button type="button" className="btn" onClick={() => requestDeckTab('AI')}>Your AIs</button></div>
    </Row>
  )
}
