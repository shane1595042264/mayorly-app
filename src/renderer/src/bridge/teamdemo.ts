import type { Bridge } from '../../../shared/bridge'
import type { AiSession, JobView, TeamView } from '../../../shared/team'

// Orchestrator mode and the sessions in the browser build: made-up ones. ?demo&ai=none has none.

const MIN = 60_000
const H = 60 * MIN
export function demoTeam(how: string | null, on: () => boolean): NonNullable<Bridge['team']> {
  const at = Date.now()
  const job = (id: string, title: string, by: JobView['by'], j: Partial<JobView>): JobView => ({ id, title, by, before: [], folder: '/Users/sam/Projects/garden-site', changes: true, state: 'done', at: at - 20 * MIN, endedAt: at - 13 * MIN, does: '', result: '', ...j })
  let jobs: JobView[] = how === 'none' ? [] : [
    job('w4', 'Build the planting calendar page', 'chatgpt', { model: 'gpt-6.3-astra', modelName: 'GPT-6.3 Astra', effort: 'high', state: 'runs', at: at - 6 * MIN, endedAt: null, does: 'writes calendar.tsx, frost-dates.ts' }),
    job('w3', 'Collect frost dates for twelve cities', 'gemini', { changes: false, at: at - 14 * MIN, endedAt: at - 8 * MIN, result: 'Last and first frost for twelve cities, each with the page it comes from. Two sources disagree about Denver by nine days; both are listed.' }),
    job('w2', 'Set up the project and its tests', 'chatgpt', { at: at - 31 * MIN, endedAt: at - 22 * MIN, before: ['gemini'], result: 'The project builds and its six tests pass.' }),
  ]
  const ses = (id: string, by: AiSession['by'], title: string, folder: string, ago: number, more: Partial<AiSession> = {}): AiSession => ({ id, by, title, folder, at: at - ago, pinned: false, running: false, ...more })
  const sessions = how === 'none' ? [] : [
    ses('local_1', 'claude', 'Garden site', 'garden-site', 2 * MIN, { pinned: true, running: true }),
    ses('local_2', 'claude', 'Trip planner', 'trips', 26 * H, { pinned: true }),
    ses('t1', 'chatgpt', 'Planting calendar', 'garden-site', 5 * MIN, { running: true }),
    ses('t2', 'chatgpt', 'Tidy up the photo folder', 'photos', 5 * H),
    ses('local_3', 'claude', 'Rename the invoices', 'invoices', 30 * H),
    ses('t3', 'chatgpt', 'Spreadsheet for the budget', 'budget', 52 * H),
  ]
  const subs = new Set<(v: TeamView) => void>()
  const view = (): TeamView => ({ jobs, sessions, ready: on() ? 'on' : 'off' })
  return {
    get: async () => view(),
    look: async () => view(),
    onView: (fn) => (subs.add(fn), () => void subs.delete(fn)),
    stop: (id) => {
      jobs = jobs.map((j) => (j.id === id ? { ...j, state: 'stopped', endedAt: Date.now(), does: '', result: 'It was stopped. What it had written is still there.' } : j))
      subs.forEach((f) => f(view()))
    },
    open: () => {},
    again: () => {},
  }
}
