import { onDeskId, type HudEvent, type Id, type MayorlyState } from '../core/index'
import { THEME_COLORS } from './themes'

// The task on the desk changed: what the switch sound and the edge pulse answer to, the same on the
// Windows overlay, a Mac's effects window and the browser. Pure.

/**
 * A step that changed the task inside the running clock: a swap (a pick, Alt+Q's swap-back) or a
 * switch (a parked session brought back), but not a clear, whose ding says it, and not a fresh
 * deploy, which has the work alarm. Alt+Q makes both a swap and a switch: still one.
 */
export function switchedIn(events: HudEvent[]): boolean {
  return events.some((e) => e.type === 'swap' || e.type === 'switch') && !events.some((e) => e.type === 'cleared')
}

/** The couch's colour, as the stylesheets' --leisure. */
export const COUCH_COLOR = '#b48cf2'

/** A task's colour: its ledger's (`ledgerId` for time on a ledger alone), the couch's purple, amber for anything else. */
export function taskColor(s: MayorlyState, id: Id | null, ledgerId: Id | null = null): string {
  if (id && s.leisure.some((l) => l.id === id)) return COUCH_COLOR
  const ledger = s.entries.find((e) => e.id === id)?.ledgerId ?? ledgerId
  const theme = s.ledgers.find((l) => l.id === ledger)?.theme
  return THEME_COLORS[theme ?? 'amber'] ?? THEME_COLORS.amber
}

/** The colour of the task now on the desk. */
export const pulseColor = (s: MayorlyState): string => taskColor(s, onDeskId(s), s.desk.block?.ledgerId)
