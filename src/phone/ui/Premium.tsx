import { useEffect, useState, type ReactNode } from 'react'
import { Crown, Lock } from '@phosphor-icons/react'
import { partOf, PREMIUM, premiumWords, withoutIt, type PremiumId } from '../../shared/premium'
import { useAccount } from '../account'
import { lookAtPremium, openPremium, useClerk } from '../ai'
import { tap } from '../feel'
import { web } from '../platform'

// Premium on the phone and in a browser (MAYOR-150, shared/premium.ts): how it stands, the word beside what is part of it,
// and that greyed where this account has none. It is bought on a computer or in a browser: an app out of a store may sell
// it only through that store, so on a phone nothing here is a way to pay.

export function usePremium(knob?: string): { locked: boolean; part: boolean } {
  const { ai } = useClerk()
  const part = !!knob && !!partOf(knob)
  return { locked: !!ai?.locked && (!knob || part), part }
}

export function PremiumTag() {
  const { locked } = usePremium()
  return <span className={`premium-tag ${locked ? 'is-locked' : ''}`}>{locked ? <Lock size={12} weight="bold" aria-hidden /> : <Crown size={13} weight="fill" aria-hidden />}Premium</span>
}

/** All of what is in it is one part of Premium: greyed and out of reach without it, with what there is instead. */
export function PremiumOnly({ part, children }: { part: PremiumId; children: ReactNode }) {
  const { locked } = usePremium()
  if (!locked) return <>{children}</>
  return (
    <>
      <p className="help premium-note"><Lock size={14} aria-hidden /> Part of Premium. {withoutIt(PREMIUM.find((x) => x.id === part)!)}</p>
      <div className="premium-shut" inert>{children}</div>
    </>
  )
}

export function Premium() {
  const { ai } = useClerk()
  const { account } = useAccount()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => void lookAtPremium(), [])
  const p = ai?.premium ?? null
  // Nothing is known, or it is not sold: there is nothing to say of it here.
  if (!p || (!p.sells && !p.on)) return null
  const w = premiumWords(p, !!account)
  const act = web && w.act !== 'signIn' ? w.act : null
  const go = async (which: 'buy' | 'manage') => {
    tap()
    setBusy(true)
    setError(await openPremium(which))
    setBusy(false)
  }
  return (
    <section>
      <h2 className="section-title" data-setting="Premium, subscription, pay, price, cost, billing, cancel, receipt, free version">Premium</h2>
      <div className="list">
        <div className="row">
          <Crown size={20} weight={p.on ? 'fill' : 'regular'} aria-hidden className={`premium-crown ${p.on ? 'is-on' : ''}`} />
          <span className="row-main">
            <span className="row-title">{web || p.on ? w.title : 'Premium is not on'}</span>
            <span className="row-sub wrap">{web || p.on ? w.sub : 'What has an AI in it waits for it. All the rest works as ever, and stays free.'}</span>
          </span>
        </div>
        {act && <button type="button" className="row premium-go" disabled={busy} onClick={() => void go(act)}>{busy ? 'One moment' : act === 'buy' ? 'Get Premium' : 'Card, receipts, end it'}</button>}
        <button type="button" className="row premium-go" aria-expanded={open} onClick={() => (tap(), setOpen(!open))}>{open ? 'Hide what is part of it' : 'What is part of it'}</button>
        {open && PREMIUM.map((x) => (
          <div className="row" key={x.id}>
            <span className="row-main"><span className="row-title">{x.name}</span><span className="row-sub wrap">{x.what} {withoutIt(x)}</span></span>
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
