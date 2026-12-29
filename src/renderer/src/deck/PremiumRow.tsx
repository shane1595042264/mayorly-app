import { useEffect, useState } from 'react'
import { Crown } from '@phosphor-icons/react'
import { PREMIUM, premiumWords, withoutIt } from '../../../shared/premium'
import { bridge } from '../bridge'
import { usePremium } from '../lib/premium'
import { useAccount } from '../store'
import { Row } from './SettingsParts'

// Premium in Settings, Account: how it stands, the way to Stripe's page and back, and what is part of it (shared/premium.ts).

export function PremiumRow() {
  const { p } = usePremium()
  const account = useAccount()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [away, setAway] = useState(false)
  const stands = JSON.stringify([p?.on, p?.ends, p?.late])
  // Paid, or ended: what the page was opened for is done.
  useEffect(() => setAway(false), [stands])
  useEffect(() => void bridge.ai.premium('look'), [])
  const w = premiumWords(p, !!account)
  const run = async (act: 'buy' | 'manage' | 'signIn') => {
    setBusy(true)
    setError(null)
    try {
      const why = act === 'signIn' ? (await bridge.signIn(), null) : await bridge.ai.premium(act)
      setError(why)
      setAway(!why && act !== 'signIn')
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Row
      title="Premium"
      desc="Everything in Mayorly with an AI in it. All the rest is free, and what is free today stays free."
      setting="premium, subscription, subscribe, pay, paid, price, cost, money, upgrade, billing, cancel, receipt, card, free version, what is free"
    >
      <div className={`premium-stands ${p?.on ? 'is-on' : ''}`}>
        <Crown size={22} weight={p?.on ? 'fill' : 'regular'} aria-hidden />
        <div><b>{w.title}</b><p>{w.sub}</p></div>
        {w.act && <button type="button" className={`btn ${w.act === 'manage' ? '' : 'primary'}`} disabled={busy} onClick={() => void run(w.act!)}>{busy ? 'One moment' : w.act === 'buy' ? 'Get Premium' : w.act === 'manage' ? 'Card, receipts, end it' : 'Sign in with Google'}</button>}
      </div>
      {away && <p className="field-help" role="status">It is open in your browser, on Stripe's page. This changes by itself a few seconds after you are done there.</p>}
      {error && <span className="field-error" role="alert">{error}</span>}
      <dl className="premium-parts">
        {PREMIUM.map((x) => <div key={x.id}><dt>{x.name}</dt><dd>{x.what} <span>{withoutIt(x)}</span></dd></div>)}
      </dl>
      <p className="field-help">With Premium, your own Claude and ChatGPT plans answer first where you have them, and Mayorly's own AI where you have none. Claude, ChatGPT and other assistants connect to Mayorly for free, with or without it.</p>
    </Row>
  )
}
