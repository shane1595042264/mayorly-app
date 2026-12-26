import { describe, expect, it } from 'vitest'
import { computersOf, reportOf, viewOfAll } from './aireport'
import { planBars, usageUnknown, type PlanUsage } from './usage'

const NOW = Date.UTC(2026, 11, 26, 20)
const H = 3_600_000
const plan = (id: PlanUsage['id'], used: number, at: number, is: PlanUsage['is'] = 'ready'): PlanUsage => ({ id, is, plan: 'Pro', key: 'prolite', at, limits: [{ id: 'week', name: 'Week', used, resetsAt: NOW + 60 * H, windowMs: 168 * H, main: true }] })

describe("the AI plans on the phone", () => {
  it('a computer hands over what it read, and nothing of what it has no program for', () => {
    const r = reportOf({ plans: [plan('claude', 40, NOW), { ...plan('chatgpt', 20, NOW), why: 'something of this computer' }, { ...usageUnknown('gemini'), is: 'missing' }], spells: [[1, 2]], reading: ['claude'] })
    expect(r.plans.map((p) => p.id)).toEqual(['claude', 'chatgpt'])
    expect(JSON.stringify(r)).not.toMatch(/something of this|reading/)
    // And comes out on the phone as it went in.
    const [c] = computersOf({ computers: [{ device: 'mac', name: 'MacBook', at: NOW, report: JSON.parse(JSON.stringify(r)) }] })
    expect(c).toEqual({ device: 'mac', name: 'MacBook', at: NOW, ...r })
  })

  it('of several computers the latest reading of a plan stands, whoever wrote last', () => {
    const all = computersOf({ computers: [
      { device: 'pc', name: 'PC', at: NOW, report: { plans: [plan('claude', 30, NOW - 5 * H), { ...usageUnknown('chatgpt'), is: 'out' }], spells: null } },
      { device: 'mac', name: 'Mac', at: NOW - H, report: { plans: [plan('claude', 44, NOW - H), plan('chatgpt', 25, NOW - H)], spells: [[NOW - 3 * H, NOW - 2 * H]] } },
    ] })
    const v = viewOfAll(all)
    expect(v.plans.map((p) => [p.id, p.is, p.limits[0]?.used])).toEqual([['claude', 'ready', 44], ['chatgpt', 'ready', 25], ['gemini', 'unknown', undefined]])
    expect(planBars(v, NOW).map((b) => b.id)).toEqual(['claude', 'chatgpt', 'skydive'])
  })

  it('reads what a stranger or another build wrote without falling over it', () => {
    expect(computersOf(null)).toEqual([])
    expect(computersOf({ computers: [{ device: 'x' }, 4, { device: 'y', at: NOW, report: { plans: [{ id: 'grok', is: 'ready' }, { id: 'claude', is: 'odd' }, { id: 'gemini', is: 'ready', limits: [{ used: 400, windowMs: H, resetsAt: 'soon' }, null] }], spells: [[1], [1, 2]] } }] }))
      .toEqual([{ device: 'y', name: 'A computer', at: NOW, plans: [{ id: 'gemini', is: 'ready', plan: null, key: null, at: null, limits: [{ id: '', name: '', used: 100, resetsAt: null, windowMs: H, main: false }] }], spells: [[1, 2]] }])
  })
})
