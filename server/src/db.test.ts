import { afterEach, describe, expect, it, vi } from 'vitest'

// The real pool, which connects to nothing until it is asked, and is never asked here.
vi.stubEnv('DATABASE_URL', 'postgresql://nobody@localhost:1/none')
const { migrateWithRetry, pool } = await import('./db.js')

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a database that is not there yet', () => {
  it('is waited for, further apart each time, and for as long as it takes', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const from = Date.now()
    const tries: number[] = []
    let up = false
    vi.spyOn(pool, 'connect').mockImplementation((async () => {
      tries.push(Math.round((Date.now() - from) / 1000))
      if (!up) throw new Error('refused')
      return { query: async () => ({ rows: [] }), release: () => {} }
    }) as never)
    let ready = false
    void migrateWithRetry().then(() => (ready = true))
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(tries.slice(0, 9)).toEqual([0, 1, 3, 7, 15, 31, 63, 123, 183])
    expect(ready).toBe(false)
    up = true
    await vi.advanceTimersByTimeAsync(60_000)
    expect(ready).toBe(true)
  })
})
