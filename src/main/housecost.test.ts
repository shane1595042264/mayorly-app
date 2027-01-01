import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminCosts, KeyCost } from '../shared/admin'
import { madeUp } from './pace.fixture'

vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))
const { makePace, STILL_MS } = await import('./pace')
const { COST_EVERY, makeHouseCost } = await import('./housecost')

beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-31T19:00:00-06:00') }))
afterEach(() => vi.useRealTimers())

const spent = (micro: number) => ({ micro, uses: micro / 10_000 })
const costs = (micro: number, more: Partial<AdminCosts> = {}): AdminCosts => ({
  provider: 'gemini', key: { is: 'in', said: null }, today: spent(0), month: spent(0), total: spent(micro), since: '2026-12-01', days: [], by: [],
  who: [{ email: 'you@example.com', ...spent(micro) }], premium: { sale: 'on', said: null, cents: 500, paying: 0, ending: 0, late: 0 }, ...more,
})

/** A server whose key has cost a cent more at each question, unless it is told something else. */
function shell() {
  const at = { admin: false, asked: 0, answer: null as null | (() => Promise<AdminCosts>) }
  const told: (KeyCost | null)[] = []
  const c = madeUp()
  const house = makeHouseCost({
    ask: () => (at.asked++, at.answer ? at.answer() : Promise.resolve(costs(at.asked * 10_000))),
    wants: () => at.admin, pace: makePace(() => c.system), changed: (k) => void told.push(k),
  })
  const settle = async (admin: boolean) => {
    at.admin = admin
    house.settle()
    await vi.advanceTimersByTimeAsync(0)
  }
  return { at, told, house, settle, tell: c.tell, idle: (ms: number) => void (c.is.idle = ms) }
}

describe('what the AI key has cost, for the bars under the tomato', () => {
  it('is asked of the server for an admin alone, and every five minutes while that may be seen', async () => {
    const { at, house, told, settle } = shell()
    await settle(false)
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect([at.asked, house.view()]).toEqual([0, null])
    await settle(true)
    expect([at.asked, house.view()?.total.micro]).toEqual([1, 10_000])
    // Whatever else of the clerk or the settings changes, it is not asked anew for that.
    await settle(true)
    expect(at.asked).toBe(1)
    await vi.advanceTimersByTimeAsync(COST_EVERY.seen * 2)
    expect([at.asked, house.view()?.total.micro, told.length]).toEqual([3, 30_000, 3])
    // Nobody's address goes to the page that stands over everything.
    expect(JSON.stringify(told)).not.toContain('@')
  })

  it('is asked seldom where nothing is touched, not at all behind a locked screen, and at once as somebody is back', async () => {
    const { at, settle, tell, idle } = shell()
    await settle(true)
    idle(STILL_MS.plugged)
    await vi.advanceTimersByTimeAsync(COST_EVERY.seen + COST_EVERY.still)
    expect(at.asked).toBe(3)
    tell('lock-screen')
    await vi.advanceTimersByTimeAsync(8 * 60 * 60_000)
    expect(at.asked).toBe(3)
    idle(0)
    tell('unlock-screen')
    expect(at.asked).toBe(4)
  })

  it('goes by what the AI tab was told, and tells nobody anything twice', async () => {
    const { at, house, told, settle } = shell()
    await settle(true)
    at.answer = async () => costs(420_000)
    expect((await house.read()).who).toHaveLength(1)
    await house.read()
    expect([house.view()?.total.micro, told.length]).toEqual([420_000, 2])
    at.answer = async () => costs(420_000, { key: { is: 'refused', said: 'API key not valid.' } })
    await house.read()
    expect(house.view()?.wrong).toMatch(/Google Gemini refuses this key/)
  })

  it('keeps what it knew while the server is out of reach, and says so to whoever asked', async () => {
    const { at, house, settle } = shell()
    await settle(true)
    at.answer = async () => { throw new Error('The server answered 502') }
    await vi.advanceTimersByTimeAsync(COST_EVERY.seen * 3)
    expect([at.asked, house.view()?.total.micro]).toEqual([4, 10_000])
    await expect(house.read()).rejects.toThrow('502')
  })

  it('is gone with the sign-in or the bars, and an answer that comes after that counts for nothing', async () => {
    const { at, house, told, settle } = shell()
    await settle(true)
    let answer = (_: AdminCosts) => {}
    at.answer = () => new Promise((done) => (answer = done))
    await vi.advanceTimersByTimeAsync(COST_EVERY.seen)
    await settle(false)
    expect([house.view(), told.at(-1)]).toEqual([null, null])
    answer(costs(990_000))
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect([at.asked, house.view(), told.length]).toEqual([2, null, 2])
    // Signed in again in the meantime: the old answer is still somebody else's.
    await settle(true)
    const old = answer
    await settle(false)
    await settle(true)
    old(costs(990_000))
    await vi.advanceTimersByTimeAsync(0)
    expect(house.view()).toBeNull()
  })

  it('shows nothing where the server has no AI of its own', async () => {
    const { at, house, settle } = shell()
    at.answer = async () => costs(0, { provider: null })
    await settle(true)
    expect(house.view()).toBeNull()
  })
})
