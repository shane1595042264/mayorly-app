import type { Asker, TeamSettings, WorkMode } from '../core/index'
import type { PlanId } from './ai/plans'
import { paceOf, whenOf, type PlanUsage, type UsageView } from './usage'

// Who of the AIs in the team is given work (MAYOR-197). The lead always is, up to its limit. Another one, left to itself,
// works for as long as its plan is not past the mark, the share of its week that is over, and is on vacation while it is:
// nothing new goes to it until the clock has caught up with what it used. That moment can be worked out, so nobody has to
// look again and again. By hand one is put to work whatever its pace, or sent on vacation, until somebody says otherwise.
// Pure, and apart from shared/team.ts, since the pet's small window says it too.

/** `pace`: until the mark has reached what it used. `hand`: until somebody says otherwise. */
export interface Vacation { by: 'pace' | 'hand'; until: number | null; used: number | null; mark: number | null; /** What the mark is of: its week. */ of: string }

export function vacationOf(mode: WorkMode, u: PlanUsage | undefined, now: number): Vacation | null {
  if (mode === 'on') return null
  const l = u?.limits.find((x) => x.main)
  const p = l && paceOf(l, now)
  const of = l?.name.toLowerCase() ?? 'week'
  if (mode === 'off') return { by: 'hand', until: null, used: p?.used ?? null, mark: p?.by ?? null, of }
  // Nothing was asked since the last reset, or nobody could read it: there is no mark to be past.
  if (!l || !p || p.by === null || p.resetsAt === null || p.used <= p.by) return null
  return { by: 'pace', until: p.resetsAt - l.windowMs * (1 - p.used / 100), used: p.used, mark: p.by, of }
}

/** In the team as it is set, of one that is in it and does not lead. */
export function vacationIn(s: { team: TeamSettings; voice: { askers: readonly Asker[] } }, id: PlanId, usage: UsageView | null, now: number): Vacation | null {
  if (!s.team.on || id === s.team.lead || !s.voice.askers.some((a) => a.id === id && a.on)) return null
  return vacationOf(s.team.work[id], usage?.plans.find((p) => p.id === id), now)
}

const pct = (x: number) => `${Math.round(x)}%`
/** "on vacation until tomorrow 10:20 AM". */
export const vacationWords = (v: Pick<Vacation, 'until'>, now: number, tz?: string): string => `on vacation ${v.until === null ? 'until it is put to work again' : `until ${whenOf(v.until, now, tz)}`}`
/** The same as a sentence. */
export const vacationSaid = (v: Pick<Vacation, 'until'>, now: number, tz?: string): string => `O${vacationWords(v, now, tz).slice(1)}`
/** The figures it goes by; '' for one that somebody sent. */
export const vacationWhy = (v: Vacation): string => (v.by === 'pace' ? `${pct(v.used!)} of its ${v.of} is used, and its mark is at ${pct(v.mark!)}` : '')
