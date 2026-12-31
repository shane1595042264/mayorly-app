import { reportOf, type AiReport, type Away } from '../shared/aireport'
import type { TeamView } from '../shared/team'
import type { UsageView } from '../shared/usage'
import { log } from './log'

// This computer's reading of the AI plans, handed to the account's server for the phone (MAYOR-137): as it changes, once a
// minute at most, and taken back as that is turned off. A sign-out leaves the last one until another computer's is newer
// or a month is over (server/src/ais.ts).

const EVERY_MS = 60_000

export interface AiReportDeps {
  api: string
  device: string
  name: string
  token(): string | null
  on(): boolean
  view(): UsageView
  /** What they are at, beside what is left of them; null where nobody is to see it. */
  team?(): TeamView | null
  /** Those of the team that are on vacation. */
  off?(): Away[]
  now?(): number
}

export function aiReporter(o: AiReportDeps): { changed(): void } {
  const now = o.now ?? Date.now
  /** What the server has of this computer; null after a start, which knows nothing of it. */
  let there: string | null = null
  let sentAt = -Infinity
  let timer: NodeJS.Timeout | undefined
  let failed = false

  async function hand() {
    timer = undefined
    const token = o.token()
    if (!o.api || !token) return
    const report: AiReport | null = o.on() ? reportOf(o.view(), o.team?.() ?? null, o.off?.()) : null
    const is = JSON.stringify([token.slice(-12), report])
    if (is === there || (report && !report.plans.length && !report.sessions.length && there === null)) return
    sentAt = now()
    try {
      const res = await fetch(`${o.api}/ais/${encodeURIComponent(o.device)}`, {
        method: report ? 'PUT' : 'DELETE',
        headers: { Authorization: `Bearer ${token}`, ...(report ? { 'Content-Type': 'application/json' } : {}) },
        ...(report ? { body: JSON.stringify({ name: o.name, report }) } : {}),
        signal: AbortSignal.timeout(20_000),
      })
      if (!res.ok) throw new Error(`the server answered ${res.status}`)
      there = is
      failed = false
    } catch (err) {
      // Said once: with no network this comes every time something changes.
      if (!failed) log.info('[usage]', `not handed to the phone: ${err instanceof Error ? err.message : String(err)}`)
      failed = true
    }
  }
  return {
    changed() {
      if (timer) return
      timer = setTimeout(() => void hand(), Math.max(1_500, sentAt + EVERY_MS - now()))
    },
  }
}
