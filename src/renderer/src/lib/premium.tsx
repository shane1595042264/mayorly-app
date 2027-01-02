import { createContext, useContext, type ReactNode } from 'react'
import { Crown, Lock } from '@phosphor-icons/react'
import { partOf, PREMIUM, TWO_WAYS, withoutIt, type Premium, type PremiumId } from '../../../shared/premium'
import { useAi } from '../store'
import { requestDeckTab, requestSettings } from './deckTab'

// What is part of Premium says so wherever it is set, to whoever has it and to whoever has no AI of their own (MAYOR-150,
// shared/premium.ts). The latter find it greyed and out of reach, with the two ways to it: the plan they may pay for
// already, which is free, or Premium. An AI of their own, and there is no word of it. Nothing here decides anything: the
// clerk has nobody to ask then, and these only show it.

/** `part`: whether that waits for an AI. A question of their own is answered by more of theirs than read for the clerk. */
export function usePremium(part?: PremiumId): { p: Premium | null; locked: boolean } {
  const ai = useAi()
  return { p: ai.premium ?? null, locked: !!(part === 'ask' ? ai.askLocked : ai.locked) }
}

export const toPremium = () => requestSettings('account', 'Premium')

export function PremiumTag({ part }: { part?: PremiumId }) {
  const { p, locked } = usePremium(part)
  if (!locked && !p?.on) return null
  return (
    <span className={`premium-tag ${locked ? 'is-locked' : ''}`} title={locked ? `It needs an AI. ${TWO_WAYS}` : 'Mayorly\'s own AI does it, with Premium'}>
      {locked ? <Lock size={12} weight="bold" aria-hidden /> : <Crown size={13} weight="fill" aria-hidden />}Premium
    </span>
  )
}

/** Inside something that has said it for all that is in it. */
const Said = createContext(false)

/** What a control of this setting shows of it: the word, where nothing around it has said so, and whether it is out of reach. */
export function usePart(knob: string | null | undefined): { part?: PremiumId; tag: boolean; locked: boolean } {
  const said = useContext(Said)
  const part = knob ? partOf(knob)?.id : undefined
  const { locked } = usePremium(part)
  return { part, tag: !!part && !said, locked: !!part && locked }
}

/** Why it is greyed, and the two ways on. */
function PremiumNote({ part }: { part: PremiumId }) {
  return (
    <p className="premium-note" role="note">
      <Lock size={16} aria-hidden />
      <span>It needs an AI. {TWO_WAYS} {withoutIt(PREMIUM.find((x) => x.id === part)!)}</span>
      <button type="button" className="btn small" onClick={() => requestDeckTab('AI')}>Use my own</button>
      <button type="button" className="btn small" onClick={toPremium}>See Premium</button>
    </p>
  )
}

/** All of what is in it is one part of Premium. */
export function PremiumOnly({ part, children }: { part: PremiumId; children: ReactNode }) {
  const { locked } = usePremium(part)
  return (
    <Said.Provider value>
      {locked ? <><PremiumNote part={part} /><fieldset disabled className="premium-shut">{children}</fieldset></> : children}
    </Said.Provider>
  )
}
