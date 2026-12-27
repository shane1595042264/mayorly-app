import type { PlanUsage, Spell, UsageView } from '../../../shared/usage'
import type { Bridge } from '../../../shared/bridge'

// The AI tab in the browser build: sample figures. ?demo&ai=out has nobody signed in, ?demo&ai=none nothing to ask, ?demo&ai=early a week OpenAI started over.

const HOUR = 3_600_000
const DAY = 24 * HOUR
export function demoUsage(how: string | null): NonNullable<Bridge['usage']> {
  const subs = new Set<(v: UsageView) => void>()
  const at = Date.now()
  const plans: PlanUsage[] = [
    { id: 'claude', is: 'ready', plan: 'Max', key: 'max', at, limits: [
      { id: 'week', name: 'Week', used: 61, resetsAt: at + 2.6 * DAY, windowMs: 7 * DAY, main: true },
      { id: '5h', name: '5 hours', used: 34, resetsAt: at + 1.7 * HOUR, windowMs: 5 * HOUR, main: false },
      { id: 'week-fable', name: 'Week, Fable', used: 88, resetsAt: at + 2.6 * DAY, windowMs: 7 * DAY, main: false },
    ] },
    { id: 'chatgpt', is: 'ready', plan: 'Pro, $100', key: 'prolite', at, limits: [how === 'early' ? { id: 'codex-0', name: 'Week', used: 0, resetsAt: at + 7 * DAY, windowMs: 7 * DAY, main: true, early: { at, after: at - 68 * 60_000, used: 36 } } : { id: 'codex-0', name: 'Week', used: 24, resetsAt: at + 3.2 * DAY, windowMs: 7 * DAY, main: true }] },
    { id: 'gemini', is: 'ready', plan: 'Pro', key: 'pro', at, limits: [
      { id: 'week', name: 'Week', used: 8, resetsAt: at + 9.3 * HOUR, windowMs: 7 * DAY, main: true },
      { id: '5h', name: '5 hours', used: 0, resetsAt: at + 0.8 * HOUR, windowMs: 5 * HOUR, main: false },
    ] },
  ]
  const spells: Spell[] = [[at - 30 * HOUR, at - 30 * HOUR + 0.6 * HOUR], [at - 5 * HOUR, at - 5 * HOUR + 0.3 * HOUR]]
  const view: UsageView = how === 'none' ? { plans: plans.map((p) => ({ ...p, is: 'missing', plan: null, key: null, limits: [], at: null })), spells: null, reading: [] }
    : how === 'out' ? { plans: [{ ...plans[0], is: 'out', at: at - 5 * HOUR }, { ...plans[1], is: 'out', plan: null, key: null, limits: [], at: null }, { ...plans[2], is: 'failed', why: 'Aside is closed', at: at - 2 * HOUR }], spells, reading: [] }
      : { plans, spells, reading: [] }
  const tell = (v: UsageView) => subs.forEach((f) => f(v))
  return {
    get: async () => view,
    look: async (anew) => {
      if (anew) {
        tell({ ...view, reading: ['claude', 'chatgpt', 'gemini'] })
        await new Promise((done) => setTimeout(done, 900))
        tell({ ...view, plans: view.plans.map((p) => (p.is === 'ready' ? { ...p, at: Date.now() } : p)) })
      }
      return view
    },
    onView: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    open: () => {},
  }
}
