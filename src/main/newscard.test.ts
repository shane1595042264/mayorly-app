import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { madeUp } from './pace.fixture'

vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
const { makePace } = await import('./pace')
const { newsCard, REST_MS } = await import('./newscard')

beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-28T23:25:00') }))
afterEach(() => vi.useRealTimers())

function started(at: { due?: boolean; free?: boolean; idle?: number } = {}) {
  const c = madeUp()
  const is = { due: true, free: true, idle: 0, ...at }
  const card = newsCard({ due: () => is.due, free: () => is.free, idle: () => is.idle, pace: makePace(() => c.system) })
  const said: boolean[] = []
  void card.time().then((may) => said.push(may))
  return { card, is, said, tell: c.tell, wait: (ms: number) => vi.advanceTimersByTimeAsync(ms) }
}

it('comes after an update once somebody who is writing rests, and is known to have come by itself until it is closed', async () => {
  const { card, is, said, wait } = started({ idle: 200 })
  await wait(60_000)
  expect([said, card.itself()]).toEqual([[], false])
  is.idle = REST_MS
  await wait(500)
  expect([said, card.itself()]).toEqual([[true], true])
  card.closed()
  expect(card.itself()).toBe(false)
  // Once a start: no look is made any more.
  await wait(60_000)
  expect([said, vi.getTimerCount()]).toEqual([[true], 0])
})

it('comes at once where nobody touches anything', async () => {
  const { said, wait } = started({ idle: 60_000 })
  await wait(0)
  expect([said, vi.getTimerCount()]).toEqual([[true], 0])
})

it('does not come where it was seen, whether before or while it waited', async () => {
  const before = started({ due: false, idle: 60_000 })
  await before.wait(0)
  const during = started()
  await during.wait(2000)
  // The deck was opened by hand, which shows it.
  during.is.due = false
  await during.wait(500)
  expect([before.said, during.said, before.card.itself(), during.card.itself()]).toEqual([[false], [false], false, false])
})

it('waits for a game, a block of focus or an open panel to end, and for somebody to be there', async () => {
  const { is, said, tell, wait } = started({ free: false, idle: 60_000 })
  await wait(60_000)
  expect(said).toEqual([])
  tell('lock-screen')
  is.free = true
  await wait(8 * 3_600_000)
  expect(said).toEqual([])
  // The key that unlocked it is no rest yet.
  is.idle = 0
  tell('unlock-screen')
  await wait(1000)
  expect(said).toEqual([])
  is.idle = 3200
  await wait(500)
  expect(said).toEqual([true])
})
