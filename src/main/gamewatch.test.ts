import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { madeUp } from './pace.fixture'

// The reader of the game's GPU use, stood in for: on Windows alone there is one, and what counts here is when it runs.
const readers: { killed: boolean }[] = []
vi.mock('node:child_process', () => ({
  spawn: () => {
    const r = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), killed: false, kill: () => (r.killed = true) })
    readers.push(r)
    return r
  },
}))
vi.mock('node:fs', () => ({ existsSync: () => false, readFileSync: () => '', writeFileSync: () => {} }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
vi.mock('./agents', () => ({ AGENT_DIR: '/nowhere' }))
const at = madeUp()
vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
vi.mock('./pace', async (real) => ({ pace: (await real<typeof import('./pace')>()).makePace(() => at.system) }))

const { reduce, sampleState } = await import('../core/index')
const { bg3Rule } = await import('./gamewatch')

const was = process.platform
beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'win32' })
  vi.useFakeTimers({ now: Date.parse('2026-12-28T20:00:00') })
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: was })
  vi.useRealTimers()
})

it('reads on through a screen locked for a moment, not for a night, and again as somebody is back', () => {
  let n = 0
  const ctx = { now: Date.now(), newId: () => `g${++n}`, random: () => 0.5, device: 'here' }
  const state = reduce(sampleState(ctx.now, ctx.newId), { type: 'entry/capture', text: "Baldur's Gate 3", start: true }, ctx).state
  const rule = bg3Rule({ engine: { state, act: vi.fn() } as never, say: () => {}, title: () => '', auto: { at: 0 } })
  rule.start()
  const running = () => readers.filter((r) => !r.killed).length
  expect([readers.length, running()]).toEqual([1, 1])
  at.tell('lock-screen')
  vi.advanceTimersByTime(60_000)
  at.tell('unlock-screen')
  vi.advanceTimersByTime(60_000)
  expect([readers.length, running()]).toEqual([1, 1])
  at.tell('lock-screen')
  vi.advanceTimersByTime(8 * 3_600_000)
  expect([readers.length, running()]).toEqual([1, 0])
  at.tell('unlock-screen')
  expect([readers.length, running()]).toEqual([2, 1])
  rule.stop()
  expect(running()).toBe(0)
  expect(vi.getTimerCount()).toBe(0)
})
