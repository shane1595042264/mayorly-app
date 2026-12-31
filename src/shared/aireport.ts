import { cut } from '../core/format'
import type { PlanId } from './ai/plans'
import type { AiSession, JobView, TeamState, TeamView } from './team'
import { USAGE_IDS, usageUnknown, type Limit, type PlanUsage, type Spell, type UsageView } from './usage'

// What a computer reads of the AI plans, for the phone (MAYOR-137): a phone cannot run the makers' programs, so each
// computer hands its last reading to the account's server (server/src/ais.ts), beside the document and no part of it, and
// the phone asks for that. Pure: what is handed over, and what a phone makes of several computers' readings.

/** Work handed from one AI to another, as the phone shows it. */
export interface AiJob { id: string; title: string; by: PlanId; state: TeamState; at: number; endedAt: number | null; says: string }
export interface AiReport {
  plans: PlanUsage[]
  spells: Spell[] | null
  /** What the AIs are at on that computer (shared/team.ts); none in a report of before MAYOR-138. */
  jobs: AiJob[]
  sessions: AiSession[]
  /** Those of its team that are given no work there (vacation.ts); none in a report of before MAYOR-197. */
  off: Away[]
}
/** One of the team that is given no work, and until when, where that can be told; `lead`: who works alone meanwhile. */
export interface Away { id: PlanId; until: number | null; lead?: PlanId }
/** One computer's, as the server gives it back. */
export interface AiComputer extends AiReport {
  device: string
  name: string
  /** When it said so last. */
  at: number
}

const jobOf = (j: JobView): AiJob => ({ id: j.id, title: j.title, by: j.by, state: j.state, at: j.at, endedAt: j.endedAt, says: cut(j.state === 'runs' ? j.does : j.result.replace(/\s+/g, ' '), 240) })
/** The latest of it: the phone is for a look, not for the whole of a report. */
export const reportOf = (v: UsageView, t: TeamView | null = null, off: Away[] = []): AiReport => ({
  plans: v.plans.filter((p) => p.is !== 'missing' && p.is !== 'unknown').map(({ why: _why, ...p }) => p), spells: v.spells,
  jobs: (t?.jobs ?? []).slice(0, 10).map(jobOf), sessions: (t?.sessions ?? []).slice(0, 20), off,
})

/**
 * Whether a save of before the titles were a choice of their own goes on sending them, as that computer does today: signed
 * in, with the plans on the phone. A new one, and one that was sending nothing, starts without them. `raw`: the save as it
 * was written.
 */
export const sentTitles = (raw: unknown, signedIn: boolean): boolean =>
  signedIn && isRaw(raw) && isRaw(raw.settings) && raw.settings.titlesOnPhone === undefined && raw.settings.plansOnPhone !== false

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const text = (x: unknown, most = 60): string | null => (typeof x === 'string' && x ? x.slice(0, most) : null)
type Raw = Record<string, unknown>
const isRaw = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x)

function limitOf(x: unknown): Limit[] {
  if (!isRaw(x) || !num(x.used) || !num(x.windowMs) || !(x.windowMs > 0)) return []
  return [{ id: text(x.id) ?? '', name: text(x.name) ?? '', used: Math.min(100, Math.max(0, x.used)), resetsAt: num(x.resetsAt) ? x.resetsAt : null, windowMs: x.windowMs, main: x.main === true }]
}
function planOf(x: unknown): PlanUsage[] {
  const id = isRaw(x) && USAGE_IDS.find((i) => i === x.id)
  if (!id || !isRaw(x)) return []
  const is = (['ready', 'out', 'failed'] as const).find((i) => i === x.is)
  return is ? [{ id, is, plan: text(x.plan), key: text(x.key), limits: Array.isArray(x.limits) ? x.limits.slice(0, 12).flatMap(limitOf) : [], at: num(x.at) ? x.at : null }] : []
}

const BY: PlanId[] = ['claude', 'chatgpt', 'gemini']
function jobFrom(x: unknown): AiJob[] {
  const by = isRaw(x) && BY.find((i) => i === x.by)
  const state = isRaw(x) && (['runs', 'done', 'failed', 'stopped'] as const).find((i) => i === x.state)
  return isRaw(x) && by && state && num(x.at) && text(x.id) ? [{ id: text(x.id)!, title: text(x.title, 120) ?? '', by, state, at: x.at, endedAt: num(x.endedAt) ? x.endedAt : null, says: text(x.says, 300) ?? '' }] : []
}
function sessionFrom(x: unknown): AiSession[] {
  const by = isRaw(x) && BY.find((i) => i === x.by)
  return isRaw(x) && by && num(x.at) && text(x.id) ? [{ id: text(x.id)!, by, title: text(x.title, 120) ?? '', folder: text(x.folder, 80) ?? '', at: x.at, pinned: x.pinned === true, running: x.running === true }] : []
}

function awayFrom(x: unknown): Away[] {
  const [id, lead] = isRaw(x) ? [x.id, x.lead].map((y) => BY.find((i) => i === y)) : []
  return isRaw(x) && id ? [{ id, until: num(x.until) ? x.until : null, ...(lead ? { lead } : {}) }] : []
}

/** What the server answered, whatever a computer newer or older than this one wrote. */
export function computersOf(answer: unknown): AiComputer[] {
  const all = isRaw(answer) && Array.isArray(answer.computers) ? answer.computers : []
  return all.flatMap((c: unknown) => {
    if (!isRaw(c) || !text(c.device) || !num(c.at)) return []
    const r = isRaw(c.report) ? c.report : {}
    return [{
      device: text(c.device)!, name: text(c.name) ?? 'A computer', at: c.at,
      plans: Array.isArray(r.plans) ? r.plans.flatMap(planOf) : [],
      spells: Array.isArray(r.spells) ? r.spells.filter((x): x is Spell => Array.isArray(x) && x.length === 2 && x.every(num)) : null,
      jobs: Array.isArray(r.jobs) ? r.jobs.slice(0, 20).flatMap(jobFrom) : [], sessions: Array.isArray(r.sessions) ? r.sessions.slice(0, 40).flatMap(sessionFrom) : [],
      off: Array.isArray(r.off) ? r.off.slice(0, 3).flatMap(awayFrom) : [],
    }]
  }).sort((a, b) => b.at - a.at)
}

/** One view of them all: a plan is the same whichever computer reads it, so its latest reading stands. When Skydive was on is each computer's own to tell. */
export function viewOfAll(all: AiComputer[]): UsageView {
  const plans = USAGE_IDS.map((id) => {
    const seen = all.flatMap((c) => c.plans.filter((p) => p.id === id))
    return seen.filter((p) => p.at !== null && p.limits.length).sort((a, b) => b.at! - a.at!)[0] ?? seen[0] ?? usageUnknown(id)
  })
  const heard = all.filter((c) => c.spells)
  return { plans, spells: heard.length ? heard.flatMap((c) => c.spells!).sort((a, b) => a[0] - b[0]) : null, reading: [] }
}
