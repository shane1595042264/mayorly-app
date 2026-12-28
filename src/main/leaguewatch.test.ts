import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

// The game's port, stood in for: the founder's own Mayorly asks the real one.
let open = false
let asked = 0
vi.mock('node:net', () => ({
  connect: () => {
    asked++
    const socket = Object.assign(new EventEmitter(), { destroy() {}, setTimeout() {} })
    queueMicrotask(() => socket.emit(open ? 'connect' : 'error', new Error('refused')))
    return socket
  },
}))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))

const { sampleState } = await import('../core/index')
const { LEAGUE_END_MS, LEAGUE_POLL_MS } = await import('../shared/leagueplay')
const { leagueRule, LEAGUE_STILL_MS } = await import('./leaguewatch')
const { makePace, STILL_MS } = await import('./pace')
const { madeUp } = await import('./pace.fixture')

afterEach(() => vi.useRealTimers())

it('says that a match began and is over, also when nothing moves on the desk', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-22T09:00:00') })
  let n = 0
  const state = sampleState(Date.now(), () => `s${++n}`)
  const heard: boolean[] = []
  const act = vi.fn()
  const rule = leagueRule({ engine: { state, act } as never, say: () => {}, title: () => '', auto: { at: 0 }, file: null, changed: () => heard.push(rule.playing()), pace: makePace(() => madeUp().system) })
  rule.start()
  await vi.advanceTimersByTimeAsync(LEAGUE_POLL_MS * 3)
  open = true
  await vi.advanceTimersByTimeAsync(60_000)
  open = false
  await vi.advanceTimersByTimeAsync(LEAGUE_END_MS + LEAGUE_POLL_MS * 2)
  rule.stop()
  expect(act).not.toHaveBeenCalled()
  expect(heard).toEqual([true, false])
})

it('asks every three seconds while somebody is there, never behind a locked screen, and at once as it is unlocked', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-28T22:00:00') })
  const state = sampleState(Date.now(), () => 's')
  const { system, is, tell } = madeUp()
  const rule = leagueRule({ engine: { state, act: vi.fn() } as never, say: () => {}, title: () => '', auto: { at: 0 }, file: null, pace: makePace(() => system) })
  const askedIn = async (ms: number) => {
    const before = asked
    await vi.advanceTimersByTimeAsync(ms)
    return asked - before
  }
  open = false
  rule.start()
  expect(await askedIn(60_000)).toBe(60_000 / LEAGUE_POLL_MS)
  tell('lock-screen')
  expect(await askedIn(8 * 3_600_000)).toBe(0)
  const before = asked
  tell('unlock-screen')
  expect(asked - before).toBe(1)
  // Nothing touched for ten minutes: no match can have begun.
  is.idle = STILL_MS.plugged
  await askedIn(LEAGUE_POLL_MS)
  expect(await askedIn(60_000)).toBe(60_000 / LEAGUE_STILL_MS)
  // But one that is on is asked after as ever: a replay is watched without a touch.
  open = true
  await askedIn(2 * LEAGUE_STILL_MS)
  expect(rule.playing()).toBe(true)
  expect(await askedIn(60_000)).toBe(60_000 / LEAGUE_POLL_MS)
  open = false
  rule.stop()
  expect(await askedIn(60_000)).toBe(0)
})
