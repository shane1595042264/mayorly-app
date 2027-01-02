import { foldSearch, type Asker, type VoiceTrigger } from '../../core/index'
import { paceOf, spentUntil, whenOf, type PlanUsage, type UsageId, type UsageView } from '../usage'
import type { PlanId, PlanStatus } from './plans'

// Which of the person's AIs is asked (MAYOR-125, 130): the first in their own order that can be, or, since each plan is
// paid by the month and resets unused, all of them by turns, and the one with the most to use up for the time there is gets
// the most. Nobody works out which would answer best. One that is signed out or not here is passed over, one at its limit
// comes last, and where one does not answer the next is asked. The clerk goes by the same order, of Claude's and ChatGPT's
// plans alone. Pure: main/ais.ts carries it out.

/** The ones Mayorly knows how to ask. `here`: where its maker's program is signed in, it answers in Mayorly's own window; else in its own app, `app` by its bundle id, which the question is typed into. */
export const KNOWN: Record<string, { name: string; plan: UsageId; here: boolean; app?: string }> = {
  claude: { name: 'Claude', plan: 'claude', here: true },
  chatgpt: { name: 'ChatGPT', plan: 'chatgpt', here: true },
  skydive: { name: 'Skydive', plan: 'chatgpt', here: false, app: 'com.openai.sky.dive' },
  gemini: { name: 'Gemini', plan: 'gemini', here: true, app: 'com.google.GeminiMacOS' },
}
export const KNOWN_ASKERS = Object.keys(KNOWN)
export const askerName = (a: Asker): string => KNOWN[a.id]?.name ?? a.name ?? ''

export interface RoundRow {
  id: string
  name: string
  on: boolean
  /** In Mayorly's own window. */
  here: boolean
  /** Can be asked now; not signed in; not on this computer; has no shortcut to open it with; or nobody has looked yet. */
  is: 'ready' | 'out' | 'missing' | 'keys' | 'unknown'
  /** At a limit until then. */
  until: number | null
  /** How much there is to use up for the time there is: 1 is just as much as the clock leaves; 0, nothing for now. */
  need: number
}
export interface Stands {
  plans: PlanStatus[]
  usage: UsageView | null
  /** The apps that are on this computer. */
  apps: { skydive: boolean; gemini: boolean }
}

/** Nobody is asked so often that the others never are. */
const NEED = { least: 0.25, most: 4 }
/** What a plan has left, by what is left of its window. One nobody could read takes its turn as if it were on pace. */
export function needOf(p: PlanUsage | undefined, now: number): number {
  const l = p?.limits.find((x) => x.main)
  if (!p || !l) return 1
  const pace = paceOf(l, now)
  if (pace.is === 'full' || spentUntil(p, now) !== null) return 0
  return pace.by === null ? 1 : Math.min(NEED.most, Math.max(NEED.least, pace.left / Math.max(1, 100 - pace.by)))
}

export function rowsOf(askers: readonly Asker[], s: Stands, now: number): RoundRow[] {
  const rows = askers.map((a): RoundRow => {
    const known = KNOWN[a.id]
    const usage = known && s.usage?.plans.find((p) => p.id === known.plan)
    const plan = known?.here ? s.plans.find((p) => p.id === a.id)?.is ?? 'unknown' : null
    // Its app answers where its program cannot, and nothing is asked of that but to be there.
    const app = !!known?.app && s.apps[a.id as 'skydive' | 'gemini']
    const here = plan !== null && (plan === 'ready' || !app)
    const is = !known ? (a.keys && a.name ? 'ready' : 'keys') : here ? plan! : !app ? 'missing' : a.id === 'skydive' && !a.keys ? 'keys' : 'ready'
    return { id: a.id, name: askerName(a), on: a.on, here, is, until: usage ? spentUntil(usage, now) : null, need: needOf(usage || undefined, now) }
  })
  // Two that draw on one plan have its turns between them.
  const plan = (id: string) => KNOWN[id]?.plan ?? id
  const of = (r: RoundRow) => rows.filter((x) => x.on && x.is === 'ready' && plan(x.id) === plan(r.id)).length
  return rows.map((r) => ({ ...r, need: r.on && r.is === 'ready' ? r.need / Math.max(1, of(r)) : r.need }))
}

/** How far each is ahead of its turn, or behind it. */
export type Turns = Record<string, number>
/**
 * Whose turn it is, and who comes after where that one does not answer. Each question gives every one of them what it has
 * to use up, and takes all of that from the one that is asked: over a few questions each has had its share, and they are
 * mixed as evenly as can be. `by` the order, it is the first of them. `up`: one that is open and listens already. It hears the question anyway, and a second AI
 * would answer over it, so it is that one's.
 */
export function goRound(rows: readonly RoundRow[], turns: Turns, up: string | null = null, by: 'order' | 'turns' = 'turns'): { order: RoundRow[]; turns: Turns } {
  const can = rows.filter((r) => r.on && r.is === 'ready')
  const spent = can.filter((r) => r.need <= 0).sort((a, b) => (a.until ?? 0) - (b.until ?? 0))
  const open = can.filter((r) => r.need > 0)
  if (!open.length) return { order: spent, turns }
  // In the order they put them, whatever is left of each.
  if (by === 'order') return { order: [...open.filter((r) => r.id === up), ...open.filter((r) => r.id !== up), ...spent], turns }
  const all = open.reduce((n, r) => n + r.need, 0)
  const next = Object.fromEntries(open.map((r) => [r.id, (turns[r.id] ?? 0) + r.need]))
  const order = [...open].sort((a, b) => Number(b.id === up) - Number(a.id === up) || next[b.id] - next[a.id])
  next[order[0].id] -= all
  return { order: [...order, ...spent], turns: next }
}

/** The plans among them that answer in the window, in this order. */
export const inWindow = (order: readonly RoundRow[]): PlanId[] => order.filter((r) => r.here).map((r) => r.id as PlanId)

/** How one stands, as Settings and the AI tab say it beside its name. `keys`: its shortcut in words. */
export function standsWords(r: RoundRow, now: number, keys = '', tz?: string): string {
  if (r.is === 'unknown') return 'Looking'
  if (r.is === 'missing') return 'Not on this computer'
  if (r.is === 'out') return 'Not signed in'
  if (r.is === 'keys') return 'Needs the shortcut that opens it'
  if (r.until !== null) return `At its limit until ${whenOf(r.until, now, tz)}`
  return r.here ? "Answers in Mayorly's window" : r.id === 'gemini' ? 'Answers in its own app' : `Answers in its own window${keys ? `, ${keys}` : ''}`
}

/**
 * With words that ask an AI there are others that ask a certain one: "ask Skydive", "ask Claude", whether or not it takes
 * turns. They are not kept with the words of one's own, which win where they say the same.
 */
export function withNames(triggers: readonly VoiceTrigger[], askers: readonly Asker[], here: (id: string) => boolean): VoiceTrigger[] {
  if (!triggers.some((t) => t.words && t.does === 'ask')) return [...triggers]
  const taken = new Set(triggers.map((t) => foldSearch(t.words)))
  const named = askers.filter((a) => here(a.id) && askerName(a)).map((a): VoiceTrigger => ({ id: `ask:${a.id}`, words: `ask ${askerName(a)}`, does: 'ask', keys: '', enter: true, to: a.id }))
  return [...triggers, ...named.filter((t) => !taken.has(foldSearch(t.words)))]
}
