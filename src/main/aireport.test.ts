import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { UsageView } from '../shared/usage'

vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {}, error: () => {} } }))
const { aiReporter } = await import('./aireport')

const view = (used: number): UsageView => ({ plans: [{ id: 'claude', is: 'ready', plan: 'Max', key: 'max', at: 1, limits: [{ id: 'week', name: 'Week', used, resetsAt: null, windowMs: 1, main: true }] }], spells: null, reading: [] })
let sent: [string, string, unknown][] = []
beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  vi.stubGlobal('fetch', async (url: string, o: RequestInit) => (sent.push([o.method!, url, o.body ? JSON.parse(String(o.body)) : null]), new Response('{}')))
})
afterEach(() => void (vi.useRealTimers(), vi.unstubAllGlobals()))

it('hands a reading over once a minute at most, only where it is another, and takes it back as it is turned off', async () => {
  let token: string | null = null
  let on = true
  let used = 10
  const r = aiReporter({ api: 'https://api', device: 'mac 1', name: 'Mac', token: () => token, on: () => on, view: () => view(used) })
  r.changed()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent).toEqual([])
  token = 'a-session-token'
  r.changed()
  r.changed()
  await vi.advanceTimersByTimeAsync(2_000)
  expect(sent.map(([m, u]) => [m, u])).toEqual([['PUT', 'https://api/ais/mac%201']])
  expect(sent[0][2]).toMatchObject({ name: 'Mac', report: { plans: [{ id: 'claude' }] } })
  used = 11
  r.changed()
  used = 12
  r.changed()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(sent).toHaveLength(1)
  await vi.advanceTimersByTimeAsync(40_000)
  expect(sent).toHaveLength(2)
  expect(sent[1][2]).toMatchObject({ report: { plans: [{ limits: [{ used: 12 }] }] } })
  // Read again and nothing new.
  r.changed()
  await vi.advanceTimersByTimeAsync(70_000)
  expect(sent).toHaveLength(2)
  on = false
  r.changed()
  await vi.advanceTimersByTimeAsync(70_000)
  expect(sent[2]).toEqual(['DELETE', 'https://api/ais/mac%201', null])
})
