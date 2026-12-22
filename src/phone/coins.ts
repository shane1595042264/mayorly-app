import { useSyncExternalStore } from 'react'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { setShownCoins, shownCoins } from '../renderer/src/lib/coinView'
import { sfx } from '../renderer/src/lib/sfx'
import { burst } from './juice'

// Coins in the air on the phone: a purchase in the market sends them from the purse in the header
// to what was bought, a refund brings them back, and the count beside the purse goes with them, a
// coin at a time (lib/coinView, as on the deck). The state has the new balance from the first
// moment; the flight is only what it looks like, so it runs on timers and never holds anything up.

/** More coins than this fly as this many; the count still goes the whole way. */
const MAX_COINS = 8
export const FLIGHT_MS = 460
const STAGGER_MS = 55
/** Half a coin at 2x, to put its middle on a point. */
const HALF = 16

export interface Point { x: number; y: number }
export interface Flight { id: number; from: Point; to: Point; delay: number; side: number }

let flights: readonly Flight[] = []
const subs = new Set<() => void>()
const set = (next: readonly Flight[]) => {
  flights = next
  subs.forEach((f) => f())
}
export const useFlights = (): readonly Flight[] => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => flights)

/** The middle of something on screen, kept on the screen when it has scrolled off. */
export function middleOf(el: Element | null | undefined): Point {
  const r = el?.getBoundingClientRect()
  if (!r || (!r.width && !r.height)) return { x: innerWidth / 2, y: innerHeight / 2 }
  return { x: r.left + r.width / 2, y: Math.max(0, Math.min(innerHeight, r.top + r.height / 2)) }
}

/** What the count says as each coin lands: even steps that end on the real balance. */
export function countSteps(start: number, end: number, max = MAX_COINS): number[] {
  const n = Math.min(max, Math.abs(end - start))
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? end : Math.round(start + ((end - start) * (i + 1)) / n)))
}

/** The way a coin goes: up over the straight line and down onto the point, in whole pixels. */
export function arc(from: Point, to: Point, side: number, points = 14): string[] {
  const lift = Math.min(90, 30 + Math.hypot(to.x - from.x, to.y - from.y) * 0.18)
  return Array.from({ length: points + 1 }, (_, i) => {
    const t = i / points
    const x = from.x + (to.x - from.x) * t + Math.sin(Math.PI * t) * side
    const y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * lift
    return `translate(${Math.round(x - HALF)}px, ${Math.round(y - HALF)}px)`
  })
}

let latest = 0
let ids = 0

/**
 * Coins fly and the count goes from what it shows to `balance`. A flight begun while another is
 * still landing takes the count over from where it is, so it always ends on the real balance.
 */
export function flyCoins({ before, balance, from, to }: { before: number; balance: number; from: Point; to: Point }) {
  const mine = ++latest
  const start = shownCoins() ?? before
  const steps = countSteps(start, balance)
  if (!steps.length) return setShownCoins(null)
  const out = balance < start
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const land = (i: number) => {
    const last = i === steps.length - 1
    if (mine === latest) setShownCoins(last ? null : steps[i])
    if (out) sfx.coinOut(i)
    else sfx.coin(i)
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {})
    if (!last) return
    if (out) sfx.spend()
    else sfx.cashIn()
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {})
    burst(to.x, to.y, out ? 14 : 10, '#f0ae3c', 1.2, 'top')
  }
  // Reduce Motion: no coins in the air, and the count is right at once.
  if (still) return land(steps.length - 1)
  setShownCoins(start)
  const made: Flight[] = steps.map((_, i) => ({ id: ++ids, from, to, delay: i * STAGGER_MS, side: (i % 2 ? 1 : -1) * (10 + (i % 3) * 8) }))
  set([...flights, ...made])
  steps.forEach((_, i) => setTimeout(() => {
    set(flights.filter((f) => f.id !== made[i].id))
    land(i)
  }, i * STAGGER_MS + FLIGHT_MS))
}
