import type { ClerkAllow, MayorlyState } from '@core/index'

// The clerk's house rules and what it may do by itself, in words (ui/Rules.tsx).

/** Settings' line about them. */
export function rulesLine(s: Pick<MayorlyState, 'houseRules'>): string {
  const n = s.houseRules.length
  return n ? `${n} ${n === 1 ? 'rule' : 'rules'} for the clerk, and what it may do by itself` : 'How the clerk files, and what it may do by itself'
}

/** What the clerk does with something it was told to do, of each kind. */
export const ALLOW: [ClerkAllow, string][] = [['auto', 'Do it'], ['ask', 'Ask first'], ['never', 'Never']]
export const ALLOWED: Record<ClerkAllow, string> = {
  auto: 'Done at once, with an Undo beside it.',
  ask: 'Shown first, and done when you say Apply.',
  never: 'It says that it may not.',
}
