import type { CrashPlatform } from '../../../shared/crash'

// What a page does when it broke as it was drawn (ErrorBoundary.tsx). Pure.

/** Pages nobody can press anything on: a caption, coins in the air, the black of an eye break. A card there is of no use. */
const MUTE = ['caption', 'effects', 'eyes']

/** Broken this soon after the last time, drawing it once more did not help. */
const SOON_MS = 60_000
/** Long enough that what was half done elsewhere is done. */
const ONCE_MORE_MS = 1_000

/**
 * How long until the page draws itself again without being asked, or null for a card that says so and asks. The first
 * time is mostly one moment that was wrong, and the HUD is up all day with nobody looking at it. `times` are those
 * before this one.
 */
export function onceMore(page: string, times: number[], now: number): number | null {
  const lately = times.filter((t) => now - t < SOON_MS).length
  if (!lately) return ONCE_MORE_MS
  return MUTE.includes(page) ? Math.min(SOON_MS, ONCE_MORE_MS * 10 ** lately) : null
}

/** Which page this is, by the word it was opened with (main.tsx): '' is the tomato's own, with everything that opens in it. */
export const pageHere = (search: string): string => [...new URLSearchParams(search).keys()].find((k) => /^(caption|effects|drawer|switchlog|chore|immersive|answer|eyes)$/.test(k)) ?? ''

export function systemHere(web: boolean, agent: string): CrashPlatform {
  if (web) return 'web'
  return /Mac/.test(agent) ? 'mac' : /Windows/.test(agent) ? 'windows' : 'linux'
}
