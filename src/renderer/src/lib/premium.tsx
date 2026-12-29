import { createContext, useContext, type ReactNode } from 'react'
import { Crown, Lock } from '@phosphor-icons/react'
import { partOf, PREMIUM, withoutIt, type Premium, type PremiumId } from '../../../shared/premium'
import { useAi } from '../store'
import { requestSettings } from './deckTab'

// What is part of Premium says so wherever it is set (MAYOR-150, shared/premium.ts). Where Premium is sold and this
// account has none, it is greyed and out of reach, with a line on what works without it. Nothing here decides anything:
// the clerk has nobody to ask then, and these only show it.

export function usePremium(): { p: Premium | null; locked: boolean } {
  const ai = useAi()
  return { p: ai.premium ?? null, locked: !!ai.locked }
}

export const toPremium = () => requestSettings('account', 'Premium')

export function PremiumTag() {
  const { locked } = usePremium()
  return (
    <span className={`premium-tag ${locked ? 'is-locked' : ''}`} title={locked ? 'Part of Premium, which this account does not have' : 'Part of Premium'}>
      {locked ? <Lock size={12} weight="bold" aria-hidden /> : <Crown size={13} weight="fill" aria-hidden />}Premium
    </span>
  )
}

/** Inside something that has said it for all that is in it. */
const Said = createContext(false)

/** What a control of this setting shows of it: the word, where nothing around it has said so, and whether it is out of reach. */
export function usePart(knob: string | null | undefined): { tag: boolean; locked: boolean } {
  const said = useContext(Said)
  const { locked } = usePremium()
  const part = knob ? partOf(knob) : null
  return { tag: !!part && !said, locked: !!part && locked }
}

/** Why it is greyed, and the way on. */
export function PremiumNote({ part }: { part: PremiumId }) {
  return (
    <p className="premium-note" role="note">
      <Lock size={16} aria-hidden />
      <span>Part of Premium. {withoutIt(PREMIUM.find((x) => x.id === part)!)}</span>
      <button type="button" className="btn small" onClick={toPremium}>See Premium</button>
    </p>
  )
}

/** All of what is in it is one part of Premium. */
export function PremiumOnly({ part, children }: { part: PremiumId; children: ReactNode }) {
  const { locked } = usePremium()
  return (
    <Said.Provider value>
      {locked ? <><PremiumNote part={part} /><fieldset disabled className="premium-shut">{children}</fieldset></> : children}
    </Said.Provider>
  )
}
