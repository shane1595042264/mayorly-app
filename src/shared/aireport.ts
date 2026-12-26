import { USAGE_IDS, usageUnknown, type Limit, type PlanUsage, type Spell, type UsageView } from './usage'

// What a computer reads of the AI plans, for the phone (MAYOR-137): a phone cannot run the makers' programs, so each
// computer hands its last reading to the account's server (server/src/ais.ts), beside the document and no part of it, and
// the phone asks for that. Pure: what is handed over, and what a phone makes of several computers' readings.

export interface AiReport {
  plans: PlanUsage[]
  spells: Spell[] | null
}
/** One computer's, as the server gives it back. */
export interface AiComputer extends AiReport {
  device: string
  name: string
  /** When it said so last. */
  at: number
}

export const reportOf = (v: UsageView): AiReport => ({ plans: v.plans.filter((p) => p.is !== 'missing' && p.is !== 'unknown').map(({ why: _why, ...p }) => p), spells: v.spells })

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
