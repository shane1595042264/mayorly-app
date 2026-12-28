import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { pool } = await import('./db.js')
const { faults, watchFaults } = await import('./faults.js')
const { commitOf } = await import('./health.js')
const { BASE } = await import('./test/flow.js')

const get = (path: string) => app.request(`${BASE}${path}`)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('GET /health', () => {
  it('says that it runs, and which commit it is', async () => {
    expect(await (await get('/health')).json()).toEqual({ ok: true, commit: null })
    vi.stubEnv('MAYORLY_COMMIT', '09889c5')
    const res = await get('/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, commit: '09889c5' })
  })

  it('goes by the deploy first, then by Railway, and repeats nothing that is no commit', () => {
    expect(commitOf({ MAYORLY_COMMIT: '', RAILWAY_GIT_COMMIT_SHA: 'a'.repeat(40) })).toBe('a'.repeat(40))
    expect(commitOf({ MAYORLY_COMMIT: '09889c5+', RAILWAY_GIT_COMMIT_SHA: 'a'.repeat(40) })).toBe('09889c5+')
    expect(commitOf({ MAYORLY_COMMIT: 'postgresql://user:secret@host' })).toBeNull()
    expect(commitOf({})).toBeNull()
  })

  it('is no 200 without the database', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(pool, 'query').mockRejectedValue(new Error('gone'))
    expect((await get('/health')).status).toBe(500)
  })
})

describe('GET /health/deep', () => {
  it('writes and reads a row, and one answer is everybody\'s for a moment', async () => {
    const res = await get('/health/deep')
    expect(res.status).toBe(200)
    const deep = (await res.json()) as Record<string, unknown>
    expect(deep).toMatchObject({ ok: true, commit: null, ms: expect.any(Number), upSeconds: expect.any(Number), pool: { waiting: 0 }, rejections: expect.any(Number) })
    await Promise.all(Array.from({ length: 20 }, () => get('/health/deep')))
    const { rows } = await pool.query<{ beats: unknown }>('SELECT beats FROM heartbeat')
    expect(rows.map((r) => Number(r.beats))).toEqual([1])
  })

  it('says so when the database takes no write, and does not wait for ever', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers({ now: Date.now() + 60_000 })
    vi.spyOn(pool, 'query').mockReturnValue(new Promise(() => {}) as never)
    const answer = get('/health/deep')
    await vi.advanceTimersByTimeAsync(6_000)
    const res = await answer
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ ok: false })
  })
})

describe('what goes wrong with no request there', () => {
  it('counts a promise nobody waited for and goes on, and stops as a failure at an error nothing caught', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [proc, stop] = [new EventEmitter(), vi.fn()]
    watchFaults(proc, stop)
    const before = faults.rejections
    proc.emit('unhandledRejection', new Error('a timer'))
    expect(faults.rejections).toBe(before + 1)
    expect(stop).not.toHaveBeenCalled()
    proc.emit('uncaughtException', new Error('half done'))
    expect(stop).toHaveBeenCalledExactlyOnceWith('uncaught error', 1)
    expect(said).toHaveBeenCalledTimes(2)
  })
})
