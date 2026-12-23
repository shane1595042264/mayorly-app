import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'

// The game's port, stood in for: the founder's own Mayorly asks the real one.
let open = false
vi.mock('node:net', () => ({
  connect: () => {
    const socket = Object.assign(new EventEmitter(), { destroy() {}, setTimeout() {} })
    queueMicrotask(() => socket.emit(open ? 'connect' : 'error', new Error('refused')))
    return socket
  },
}))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))

const { sampleState } = await import('../core/index')
const { LEAGUE_END_MS, LEAGUE_POLL_MS } = await import('../shared/leagueplay')
const { leagueRule } = await import('./leaguewatch')

afterEach(() => vi.useRealTimers())

it('says that a match began and is over, also when nothing moves on the desk', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-22T09:00:00') })
  let n = 0
  const state = sampleState(Date.now(), () => `s${++n}`)
  const heard: boolean[] = []
  const act = vi.fn()
  const rule = leagueRule({ engine: { state, act } as never, say: () => {}, title: () => '', auto: { at: 0 }, file: null, changed: () => heard.push(rule.playing()) })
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
