import { marketList, type Action, type MayorlyState } from '../core/index'

// What the market's two counters share, the deck's (deck/Market.tsx) and the phone's
// (src/phone/ui/Market.tsx): the ideas offered, how long a purchase is held, what can be typed.

/** How long Buy must be held. */
export const HOLD_MS = 650
/** A second purchase of the same item this soon is a held or doubled press, not a choice. */
export const BUY_GAP_MS = 900
/** What just happened, and its Undo, stay said this long. */
export const NOTICE_MS = 8000
export const TITLE_MAX = 120
export const NOTE_MAX = 200
export const PRICE_MAX = 999
/** What a new item costs until a price is set. */
export const PRICE_FIRST = 10

/** `was`: what it was called before. One put away or on sale by that name is this one. */
export interface Idea { title: string; price: number; note?: string; was?: string }

export const IDEAS: Idea[] = [
  { title: 'Empower the next game', price: 10, note: 'Play the next match all in' },
  { title: 'Empower the next hard task', price: 10, note: 'Finish it in time and it unlocks a reward', was: 'Empower the next LeetCode' },
  { title: 'A movie night', price: 6 },
  { title: 'A slice of cake', price: 4 },
  { title: 'Takeout dinner', price: 8 },
  { title: 'Sleep in tomorrow', price: 12 },
]

/**
 * The ideas still worth offering. One already on sale is not offered again, by where the item came
 * from, so a renamed one stays put; nor is one put away, until they are brought back.
 */
export function ideasLeft(s: MayorlyState): Idea[] {
  const hidden = s.settings.marketHidden ?? []
  const items = marketList(s)
  return IDEAS.filter((x) => !named(x).some((n) => hidden.includes(n) || items.some((it) => it.idea === n || it.title.toLowerCase() === n.toLowerCase())))
}
const named = (x: Idea): string[] => (x.was ? [x.title, x.was] : [x.title])

/** How many ideas were put away. */
export const ideasAway = (s: MayorlyState): number => IDEAS.filter((x) => named(x).some((n) => (s.settings.marketHidden ?? []).includes(n))).length

export const sellIdea = ({ was: _, ...x }: Idea): Action => ({ type: 'market/add', ...x, idea: x.title })
export const putAwayIdea = (s: MayorlyState, title: string): Action => ({ type: 'settings/update', patch: { marketHidden: [...(s.settings.marketHidden ?? []), title] } })
export const bringBackIdeas = (s: MayorlyState): Action => ({ type: 'settings/update', patch: { marketHidden: (s.settings.marketHidden ?? []).filter((t) => !IDEAS.some((x) => named(x).includes(t))) } })

/** What was typed, as a price the reducer takes: whole coins, 1 to 999. */
export const wholePrice = (n: number): number => Math.min(PRICE_MAX, Math.max(1, Math.round(n) || 1))

export interface Standing {
  /** It can be bought now. */
  can: boolean
  /** How many of it the coins would buy. */
  times: number
  /** How many coins short it is; 0 when it can be bought. */
  need: number
  /** How far the coins go toward the price, 0 to 1. */
  share: number
}

/** How an item stands against the coins there are. */
export function standing(coins: number, price: number): Standing {
  const have = Math.max(0, coins)
  return { can: have >= price, times: Math.floor(have / price), need: Math.max(0, price - have), share: Math.min(1, have / price) }
}
