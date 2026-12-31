import { describe, expect, it } from 'vitest'
import { emptyState, type WorkMode } from '../core/index'
import type { PlanUsage, UsageView } from './usage'
import { vacationIn, vacationOf, vacationSaid, vacationWhy, vacationWords } from './vacation'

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
    expect(vacationWords(hand, NOW, TZ)).toBe('on vacation until it is put to work again')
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
