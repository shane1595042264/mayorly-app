import { figure, keyCostOf, type AdminCosts, type KeyCost } from '../shared/admin'
import { log } from './log'
import type { Pace } from './pace'

// What Mayorly's own AI key has cost, for an admin (MAYOR-200). It stands right of the plans' bars under the tomato, so the
// server is asked with the deck closed too, as long as somebody can see it. What the AI tab and Settings ask for themselves
// goes by here as well, or the number under the tomato would say something else than the one on the tab.

export const COST_EVERY = { seen: 5 * 60_000, still: 30 * 60_000 }

export interface HouseCost {
  /** Asked now, by somebody who looks at all of it. */
  read(): Promise<AdminCosts>
  view(): KeyCost | null
  /** Whose account it is has changed, or whether the bars are there. */
  settle(): void
}

export function makeHouseCost(d: { ask: () => Promise<AdminCosts>; wants: () => boolean; pace: Pace; changed: (k: KeyCost | null) => void }): HouseCost {
  let last: KeyCost | null = null
  let stop: (() => void) | undefined
  /** A reading begun for somebody who has signed out since counts for nothing. */
  let turn = 0

  const keep = (k: KeyCost | null) => {
    if (JSON.stringify(k) === JSON.stringify(last)) return
    if (k && (!last || k.wrong !== last.wrong)) log.info('[house]', k.wrong ? `the key does not answer: ${k.wrong}` : `the key has cost ${figure(k.total.micro)} so far`)
    last = k
    d.changed(k)
  }
  const read = async () => {
    const mine = turn
    const costs = await d.ask()
    if (stop && mine === turn) keep(keyCostOf(costs))
    return costs
  }
  return {
    read,
    view: () => last,
    settle() {
      const on = d.wants()
      if (on === !!stop) return
      turn++
      if (!on) {
        stop?.()
        stop = undefined
        return keep(null)
      }
      // Out of reach: what was read last stands.
      const ask = () => void read().catch(() => {})
      stop = d.pace.poll(ask, () => (d.pace.away() ? null : d.pace.still() ? COST_EVERY.still : COST_EVERY.seen))
    },
  }
}
