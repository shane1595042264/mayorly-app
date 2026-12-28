import type { PaceSystem, Told } from './pace'

/** A computer for the tests: told that its screen locks, that its plug is pulled, how long nothing was touched. */
export function madeUp(more: Partial<PaceSystem> = {}) {
  const heard = new Map<Told, (() => void)[]>()
  /** `active`: what the system says while the screen is locked, or was and nobody told of it. */
  const is = { idle: 0, battery: false, active: false }
  const system: PaceSystem = {
    on: (what, fn) => void heard.set(what, [...(heard.get(what) ?? []), fn]),
    idle: () => is.idle,
    active: () => is.active,
    battery: () => is.battery,
    locked: async () => false,
    ...more,
  }
  return { system, is, tell: (what: Told) => heard.get(what)?.forEach((f) => f()) }
}
