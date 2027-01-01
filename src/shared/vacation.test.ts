import { describe, expect, it } from 'vitest'
import { emptyState, type WorkMode } from '../core/index'
import type { PlanUsage, UsageView } from './usage'
import { nearMark, teamBy, vacationIn, vacationOf, vacationSaid, vacationWhy, vacationWords, wolfOf, workOf } from './vacation'

const TZ = 'America/Chicago'
const H = 3_600_000
const WEEK = 168 * H
/** Thursday 4 PM there. */
const NOW = Date.UTC(2026, 11, 31, 22)
const plan = (used: number, resetsIn: number | null, over: Partial<PlanUsage['limits'][0]> = {}): PlanUsage => ({
  id: 'chatgpt', is: 'ready', plan: 'Pro', key: 'pro', at: NOW, limits: [{ id: 'week', name: 'Week', used, resetsAt: resetsIn === null ? null : NOW + resetsIn, windowMs: WEEK, main: true, ...over }],
})
/** So much of the week is over. */
const at = (used: number, mark: number) => plan(used, WEEK * (1 - mark / 100))

describe('who works', () => {
  it('on auto one works up to its mark, and is on vacation past it until the clock has caught up', () => {
    expect(vacationOf('auto', at(20, 70), NOW)).toBeNull()
    expect(vacationOf('auto', at(70, 70), NOW)).toBeNull()
    const v = vacationOf('auto', at(37, 26), NOW)!
    expect(v).toMatchObject({ by: 'pace', used: 37 })
    // Eleven points of a week.
    expect(v.until! - NOW).toBeCloseTo(0.11 * WEEK, -3)
    expect(vacationOf('auto', at(37, 26), v.until! + 1_000)).toBeNull()
    expect(vacationOf('auto', at(37, 26), v.until! - 60_000)).not.toBeNull()
  })

  it('it is back at the reset at the latest', () => {
    const v = vacationOf('auto', at(100, 60), NOW)!
    expect(v.until).toBe(NOW + WEEK * 0.4)
    expect(vacationOf('auto', at(100, 60), v.until! + 1)).toBeNull()
  })

  it('works where there is no mark to be past: nothing asked since the reset, a reset that has been since, nobody could read it', () => {
    expect(vacationOf('auto', plan(0, null), NOW)).toBeNull()
    expect(vacationOf('auto', plan(80, -H), NOW)).toBeNull()
    expect(vacationOf('auto', undefined, NOW)).toBeNull()
    expect(vacationOf('auto', { ...plan(80, H), limits: [] }, NOW)).toBeNull()
  })

  it('goes by the limit that says how much is left, never by the small one beside it', () => {
    const both = at(20, 70)
    both.limits.push({ id: '5h', name: '5 hours', used: 90, resetsAt: NOW + 4 * H, windowMs: 5 * H, main: false })
    expect(vacationOf('auto', both, NOW)).toBeNull()
  })

  it('by hand it works whatever its pace, or not at all until somebody says otherwise', () => {
    expect(vacationOf('on', at(90, 10), NOW)).toBeNull()
    expect(vacationOf('off', at(1, 90), NOW)).toMatchObject({ by: 'hand', until: null })
    expect(vacationOf('off', undefined, NOW)).toMatchObject({ by: 'hand', until: null })
  })

  it('in words, with the figures it goes by', () => {
    const v = vacationOf('auto', at(37, 26), NOW)!
    expect(vacationWords(v, NOW, TZ)).toBe('on vacation until tomorrow 10:28 AM')
    expect(vacationSaid(v, NOW, TZ)).toBe('On vacation until tomorrow 10:28 AM')
    expect(vacationWhy(v)).toBe('37% of its week is used, and its mark is at 26%')
    const hand = vacationOf('off', at(37, 26), NOW)!
    expect(vacationWords(hand, NOW, TZ)).toBe('off until it is turned on again')
    expect(vacationWhy(hand)).toBe('')
  })

  it('counts only in the team: with the mode on, not of the lead, nor of one that is off in the order', () => {
    const s = emptyState().settings
    const usage: UsageView = { plans: [at(37, 26), { ...at(90, 10), id: 'claude' }], spells: null, reading: [] }
    const set = (on: boolean, askers = [{ id: 'chatgpt', on: true }, { id: 'claude', on: true }], work: WorkMode = 'auto') => ({ team: { ...s.team, on, work: { ...s.team.work, chatgpt: work } }, voice: { askers } })
    expect(vacationIn(set(true), 'chatgpt', usage, NOW)).toMatchObject({ by: 'pace' })
    expect(vacationIn(set(true), 'claude', usage, NOW)).toBeNull()
    expect(vacationIn(set(false), 'chatgpt', usage, NOW)).toBeNull()
    expect(vacationIn(set(true, [{ id: 'chatgpt', on: false }]), 'chatgpt', usage, NOW)).toBeNull()
    expect(vacationIn(set(true, undefined, 'off'), 'chatgpt', null, NOW)).toMatchObject({ by: 'hand' })
  })
})

describe('leader lone wolf', () => {
  const base = emptyState().settings.team
  const view = (...plans: PlanUsage[]): UsageView => ({ plans, spells: null, reading: [] })
  const claude = (used: number, mark: number): PlanUsage => ({ ...at(used, mark), id: 'claude' })
  const team = (over: Partial<typeof base> = {}) => ({ ...base, on: true, auto: 'wolf' as const, ...over })
  const askers = [{ id: 'gemini', on: true }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }]

  it('the lead works alone up to its mark, and is alone again once the mark has caught up', () => {
    expect(wolfOf(team(), view(claude(16, 39)), NOW)).toEqual({ lead: 'claude', alone: true, until: null, used: 16, mark: expect.closeTo(39, 5), of: 'week' })
    expect(wolfOf(team(), view(claude(39, 39)), NOW)).toMatchObject({ alone: true })
    const open = wolfOf(team(), view(claude(41, 39)), NOW)!
    expect(open).toMatchObject({ alone: false, used: 41 })
    // Two points of a week.
    expect(open.until! - NOW).toBeCloseTo(0.02 * WEEK, -3)
    expect(wolfOf(team(), view(claude(41, 39)), open.until! + 1_000)).toMatchObject({ alone: true })
    expect(wolfOf(team(), view(claude(41, 39)), open.until! - 60_000)).toMatchObject({ alone: false })
  })

  it('goes by whoever leads, and is nothing where the team goes the other way or there is none', () => {
    const both = view(claude(16, 39), at(60, 39))
    expect(wolfOf(team(), both, NOW)).toMatchObject({ lead: 'claude', alone: true })
    expect(wolfOf(team({ lead: 'chatgpt' }), both, NOW)).toMatchObject({ lead: 'chatgpt', alone: false })
    expect(wolfOf(team({ auto: 'balanced' }), both, NOW)).toBeNull()
    expect(wolfOf(team({ auto: 'sweatshop' }), both, NOW)).toBeNull()
    expect(wolfOf(team({ on: false }), both, NOW)).toBeNull()
  })

  it('is alone where nothing is used yet or nobody could read it, and not while it is at a limit', () => {
    for (const usage of [null, view(), view({ ...claude(0, 0), limits: [] }), view({ ...plan(0, null), id: 'claude' })]) expect(wolfOf(team(), usage, NOW)).toMatchObject({ alone: true, until: null })
    const five = (used: number, week: number): PlanUsage => { const p = claude(week, 39); return { ...p, limits: [...p.limits, { id: '5h', name: '5 hours', used, resetsAt: NOW + 2 * H, windowMs: 5 * H, main: false }] } }
    expect(wolfOf(team(), view(five(90, 16)), NOW)).toMatchObject({ alone: true })
    // Its five hours are used up: it can do nothing by itself until then.
    expect(wolfOf(team(), view(five(100, 16)), NOW)).toMatchObject({ alone: false, until: NOW + 2 * H })
    // Past its mark for longer than that.
    expect(wolfOf(team(), view(five(100, 41)), NOW)!.until! - NOW).toBeCloseTo(0.02 * WEEK, -3)
  })

  it('those on auto wait for it whatever their own figures, and then work by their own mark; by hand as ever', () => {
    const is = (work: WorkMode, lead: PlanUsage, used = 20) => vacationIn({ team: team({ work: { ...base.work, chatgpt: work } }), voice: { askers } }, 'chatgpt', view(lead, at(used, 27)), NOW)
    for (const used of [20, 38]) expect(is('auto', claude(16, 39), used)).toMatchObject({ by: 'wolf', until: null, lead: 'claude', used: 16 })
    expect(is('auto', claude(41, 39))).toBeNull()
    expect(is('auto', claude(41, 39), 38)).toMatchObject({ by: 'pace', used: 38 })
    expect(is('on', claude(16, 39), 38)).toBeNull()
    expect(is('off', claude(41, 39))).toMatchObject({ by: 'hand' })
    expect(vacationIn({ team: team(), voice: { askers } }, 'claude', view(claude(16, 39)), NOW)).toBeNull()
  })

  it('in words, with the figures of the lead', () => {
    const v = (used: number, mark: number, lead = claude(used, mark)) => vacationIn({ team: team(), voice: { askers } }, 'chatgpt', view(lead), NOW)!
    expect(vacationSaid(v(16, 39), NOW, TZ)).toBe('Waiting while Claude works alone')
    expect(vacationWhy(v(16, 39))).toBe("16% of Claude's week is used, and its mark is at 39%")
    expect(vacationWhy(v(0, 0, { ...plan(0, null), id: 'claude' }))).toBe("nothing of Claude's week is used yet")
    expect(vacationWhy(v(0, 0, { ...plan(0, H), id: 'claude', limits: [] }))).toBe("how much of Claude's plan is used is not known")
  })

  it('may be past its mark soon only where that is near, so it is read more often only then', () => {
    const near = (used: number, mark: number) => nearMark(wolfOf(team(), view(claude(used, mark)), NOW))
    expect([near(16, 39), near(29.5, 39), near(38, 39), near(41, 39)]).toEqual([false, true, true, false])
    expect(nearMark(wolfOf(team(), view({ ...plan(0, null), id: 'claude' }), NOW))).toBe(true)
    expect(nearMark(null)).toBe(false)
    expect(nearMark(wolfOf(team(), null, NOW))).toBe(false)
  })
})

describe('the sweatshop', () => {
  const base = emptyState().settings.team

  it('auto works up to its limit in the sweatshop, and every other choice stays as set', () => {
    for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
      for (const work of ['auto', 'on', 'off'] as const) {
        const team = { ...base, auto, work: { claude: work, chatgpt: work, gemini: work } }
        for (const id of ['claude', 'chatgpt', 'gemini'] as const) expect(workOf(team, id)).toBe(auto === 'sweatshop' && work === 'auto' ? 'on' : work)
      }
    }
  })

  it('nobody rests by its mark or waits for the lead, but a vacation by hand stays', () => {
    const team = { ...base, on: true, auto: 'sweatshop' as const }
    const voice = { askers: [{ id: 'chatgpt', on: true }, { id: 'claude', on: true }] }
    const usage: UsageView = { plans: [at(99, 1), { ...at(1, 70), id: 'claude' }], spells: null, reading: [] }
    expect(vacationIn({ team, voice }, 'chatgpt', usage, NOW)).toBeNull()
    expect(vacationIn({ team: { ...team, work: { ...team.work, chatgpt: 'off' } }, voice }, 'chatgpt', usage, NOW)).toMatchObject({ by: 'hand', until: null })
    for (const u of [usage, null]) expect(wolfOf(team, u, NOW)).toBeNull()
  })

  it('picking any mode again puts everybody back on auto except those on vacation, without changing the old team', () => {
    for (const was of ['balanced', 'wolf', 'sweatshop'] as const) {
      for (const auto of ['balanced', 'wolf', 'sweatshop'] as const) {
        for (const on of [true, false]) {
          const team = { ...base, on, auto: was, lead: 'chatgpt' as const, roles: { claude: 'Checks.', chatgpt: 'Leads.', gemini: 'Looks things up.' }, work: { claude: 'on' as const, chatgpt: 'on' as const, gemini: 'off' as const } }
          const before = structuredClone(team)
          expect(teamBy(team, auto)).toEqual({ ...before, auto, work: { claude: 'auto', chatgpt: 'auto', gemini: 'off' } })
          expect(team).toEqual(before)
          expect(teamBy({ ...team, work: base.work }, auto).work).toEqual(base.work)
        }
      }
    }
  })
})
