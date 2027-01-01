import type { Asker, TeamAuto, TeamSettings, WorkMode } from '../core/index'
import type { PlanId } from './ai/plans'
import { paceOf, spentUntil, USAGE_NAME, whenOf, type PlanUsage, type UsageView } from './usage'

// Who of the AIs in the team is given work. Left to itself (`auto`) each goes by the mode, and two of the three by the mark
// of its plan, the share of its week that is over. Balanced (MAYOR-197): the lead always works, up to its limit, and another
// one for as long as its plan is not past its mark; while it is, it is on vacation, and nothing new goes to it until the
// clock has caught up with what it used. Leader lone wolf (MAYOR-201): the lead works alone for as long as its own plan is
// not past its mark, so that as much of it is used as can be, and the others wait; once it is, they work as in the first
// way, until the clock has caught up with the lead. Those moments can be worked out, so nobody has to look again and again.
// Sweatshop (MAYOR-206): nobody rests, each works until its plan has run out. By hand one is put to work whatever the mode
// says, or turned off, until somebody says otherwise. Pure, and apart from shared/team.ts, since the pet's small window
// says it too.

/** `pace`: until the mark has reached what it used. `hand`: until somebody says otherwise. `wolf`: while the lead works alone, whose figures these are then. */
export interface Vacation { by: 'pace' | 'hand' | 'wolf'; until: number | null; used: number | null; mark: number | null; /** What the mark is of: its week. */ of: string; /** Who works alone. */ lead?: PlanId }

/** A leader that is a lone wolf: `alone`, or until when the others work too. */
export interface Wolf { lead: PlanId; alone: boolean; until: number | null; used: number | null; mark: number | null; of: string }

export function vacationOf(mode: WorkMode, u: PlanUsage | undefined, now: number, wolf: Wolf | null = null): Vacation | null {
  if (mode === 'on') return null
  const l = u?.limits.find((x) => x.main)
  const p = l && paceOf(l, now)
  const of = l?.name.toLowerCase() ?? 'week'
  if (mode === 'off') return { by: 'hand', until: null, used: p?.used ?? null, mark: p?.by ?? null, of }
  // Nobody can say when that is over: it goes by how much the lead is used.
  if (wolf?.alone) return { by: 'wolf', until: null, used: wolf.used, mark: wolf.mark, of: wolf.of, lead: wolf.lead }
  // Nothing was asked since the last reset, or nobody could read it: there is no mark to be past.
  if (!l || !p || p.by === null || p.resetsAt === null || p.used <= p.by) return null
  return { by: 'pace', until: p.resetsAt - l.windowMs * (1 - p.used / 100), used: p.used, mark: p.by, of }
}

/** How the lead stands, where it is a lone wolf; null where the team goes the other way, or there is none. */
export function wolfOf(t: TeamSettings, usage: UsageView | null, now: number): Wolf | null {
  if (!t.on || t.auto !== 'wolf') return null
  const u = usage?.plans.find((p) => p.id === t.lead)
  const l = u?.limits.find((x) => x.main)
  const p = l && paceOf(l, now)
  // At a limit, that of its five hours included, it can do nothing by itself. Where nobody could read it, it is alone: its
  // own plan comes first until somebody knows better.
  const ends = [vacationOf('auto', u, now)?.until, u && spentUntil(u, now)].filter((x): x is number => typeof x === 'number')
  return { lead: t.lead, alone: !ends.length, until: ends.length ? Math.max(...ends) : null, used: p?.used ?? null, mark: p?.by ?? null, of: l?.name.toLowerCase() ?? 'week' }
}
/** It works alone and may be past its mark within the half hour, as hard as one can use it: then it is read more often. */
export const nearMark = (w: Wolf | null): boolean => !!w?.alone && w.used !== null && (w.mark ?? 0) - w.used <= 10

/** What one goes by in the end. In the sweatshop that is its limit alone, as by hand. */
export const workOf = (t: TeamSettings, id: PlanId): WorkMode => (t.auto === 'sweatshop' && t.work[id] === 'auto' ? 'on' : t.work[id])
/**
 * The team with this mode picked. A mode is for everybody: whoever was put to work by hand goes by it again, or it would
 * change nothing and nobody could see why (the founder, with both on Works: "does that override my leader mode?"). One that
 * was turned off stays off, since that says that it is not to be used at all.
 */
export const teamBy = (t: TeamSettings, auto: TeamAuto): TeamSettings => {
  const again = (id: PlanId): WorkMode => (t.work[id] === 'on' ? 'auto' : t.work[id])
  return { ...t, auto, work: { claude: again('claude'), chatgpt: again('chatgpt'), gemini: again('gemini') } }
}

/** Everybody but the lead was set by hand, so that no mode is the one that counts until one is picked again. */
export function byHand(s: { team: TeamSettings; voice: { askers: readonly Asker[] } }): boolean {
  const others = (Object.keys(s.team.work) as PlanId[]).filter((id) => id !== s.team.lead && s.voice.askers.some((a) => a.id === id && a.on))
  return others.length > 0 && others.every((id) => s.team.work[id] !== 'auto')
}

/** In the team as it is set, of one that is in it and does not lead. */
export function vacationIn(s: { team: TeamSettings; voice: { askers: readonly Asker[] } }, id: PlanId, usage: UsageView | null, now: number): Vacation | null {
  if (!s.team.on || id === s.team.lead || !s.voice.askers.some((a) => a.id === id && a.on)) return null
  return vacationOf(workOf(s.team, id), usage?.plans.find((p) => p.id === id), now, wolfOf(s.team, usage, now))
}

const pct = (x: number) => `${Math.round(x)}%`
/** "on vacation until tomorrow 10:20 AM", which is the mode's doing; "off until it is turned on again", somebody's; "waiting while Claude works alone". */
export const vacationWords = (v: Pick<Vacation, 'until' | 'lead'>, now: number, tz?: string): string =>
  v.lead ? `waiting while ${USAGE_NAME[v.lead]} works alone` : v.until === null ? 'off until it is turned on again' : `on vacation until ${whenOf(v.until, now, tz)}`
/** The same as a sentence. */
export const vacationSaid = (v: Pick<Vacation, 'until' | 'lead'>, now: number, tz?: string): string => vacationWords(v, now, tz).replace(/^./, (c) => c.toUpperCase())
/** `whose`: "its", "your", "Claude's". */
export const markWords = (v: Pick<Vacation, 'used' | 'mark' | 'of'>, whose: string): string =>
  v.used === null ? `how much of ${whose} plan is used is not known` : v.mark === null ? `nothing of ${whose} ${v.of} is used yet` : `${pct(v.used)} of ${whose} ${v.of} is used, and its mark is at ${pct(v.mark)}`
/** The figures it goes by; '' for one that somebody sent. */
export const vacationWhy = (v: Vacation): string => (v.by === 'hand' ? '' : markWords(v, v.lead ? `${USAGE_NAME[v.lead]}'s` : 'its'))
