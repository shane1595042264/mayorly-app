import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../core/index'
import { computersOf, reportOf, sentTitles, viewOfAll } from './aireport'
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

  it('and what they are at, the latest of it and short', () => {
    const job = (n: number, x: object = {}) => ({ id: `w${n}`, title: `Piece ${n}`, by: 'chatgpt' as const, before: [], folder: '/Users/sam/site', changes: true, state: 'done' as const, at: NOW - n * 1000, endedAt: NOW, does: '', result: `line\n${'long '.repeat(200)}`, ...x })
    const ses = (n: number) => ({ id: `local_${n}`, by: 'claude' as const, title: `Session ${n}`, folder: 'site', at: NOW, pinned: n === 0, running: false })
    const r = reportOf({ plans: [plan('claude', 40, NOW)], spells: null, reading: [] }, { jobs: [job(1, { state: 'runs', does: 'writes a.ts', endedAt: null }), ...Array.from({ length: 30 }, (_, i) => job(i + 2))], sessions: Array.from({ length: 30 }, (_, i) => ses(i)), ready: 'on' })
    expect([r.jobs.length, r.sessions.length]).toEqual([10, 20])
    expect(r.jobs[0]).toMatchObject({ state: 'runs', says: 'writes a.ts' })
    expect(r.jobs[1].says).toMatch(/^line long/)
    expect(r.jobs[1].says.length).toBeLessThanOrEqual(240)
    // The folder's whole path stays on the computer.
    expect(JSON.stringify(r)).not.toContain('/Users/sam')
    const [c] = computersOf({ computers: [{ device: 'mac', name: 'Mac', at: NOW, report: JSON.parse(JSON.stringify(r)) }] })
    expect(c).toMatchObject({ jobs: r.jobs, sessions: r.sessions })
  })

  it('titles are a choice of their own, and a computer that sends them today goes on', () => {
    const { titlesOnPhone, ...before } = DEFAULT_SETTINGS
    expect(titlesOnPhone).toBe(false)
    expect(sentTitles({ settings: before }, true)).toBe(true)
    // Nobody signed in, the plans kept here, or a choice made since.
    for (const [settings, signedIn] of [[before, false], [{ ...before, plansOnPhone: false }, true], [{ ...before, titlesOnPhone: false }, true], [DEFAULT_SETTINGS, true]] as const) expect(sentTitles({ settings }, signedIn)).toBe(false)
    expect([sentTitles(null, true), sentTitles({}, true)]).toEqual([false, false])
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

  it('says who of the team is on vacation, and until when', () => {
    const report = reportOf({ plans: [], spells: null, reading: [] }, null, [{ id: 'chatgpt', until: NOW + H }, { id: 'gemini', until: null }])
    const [mac] = computersOf(JSON.parse(JSON.stringify({ computers: [{ device: 'mac', at: NOW, report }] })))
    expect(mac.off).toEqual([{ id: 'chatgpt', until: NOW + H }, { id: 'gemini', until: null }])
    expect(computersOf({ computers: [{ device: 'mac', at: NOW, report: { off: [{ id: 'grok' }, 4, { id: 'claude', until: 'soon' }] } }] })[0].off).toEqual([{ id: 'claude', until: null }])
    // One that waits while the lead works alone, by who that is.
    expect(computersOf({ computers: [{ device: 'mac', at: NOW, report: { off: [{ id: 'gemini', until: null, lead: 'claude' }, { id: 'chatgpt', until: null, lead: 'grok' }] } }] })[0].off).toEqual([{ id: 'gemini', until: null, lead: 'claude' }, { id: 'chatgpt', until: null }])
  })

  it('reads what a stranger or another build wrote without falling over it', () => {
    expect(computersOf(null)).toEqual([])
    expect(computersOf({ computers: [{ device: 'x' }, 4, { device: 'y', at: NOW, report: { plans: [{ id: 'grok', is: 'ready' }, { id: 'claude', is: 'odd' }, { id: 'gemini', is: 'ready', limits: [{ used: 400, windowMs: H, resetsAt: 'soon' }, null] }], spells: [[1], [1, 2]] } }] }))
      .toEqual([{ device: 'y', name: 'A computer', at: NOW, plans: [{ id: 'gemini', is: 'ready', plan: null, key: null, at: null, limits: [{ id: '', name: '', used: 100, resetsAt: null, windowMs: H, main: false }] }], spells: [[1, 2]], jobs: [], sessions: [], off: [] }])
  })
})
