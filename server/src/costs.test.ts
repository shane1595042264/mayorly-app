import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminCosts } from '../../src/shared/admin'
import { costMicroUsd } from '../../src/shared/ai/catalog'
import { applySteps, STEPS } from './schema.js'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { FREE_SEARCHES, SEARCH_COST, readAdminCosts, recordHouseCost, utcDay } = await import('./costs.js')
const { pool } = await import('./db.js')
const { houseAnswers, houseReads } = await import('./house.js')
const { BASE, makeUser, purse } = await import('./test/flow.js')

const HOUSE_KEY = `AIza${'k'.repeat(35)}`

const sse = (e: Record<string, unknown>) => `data: ${JSON.stringify(e)}\n\n`

describe('house AI cost tracking and /admin/costs', () => {
  beforeEach(async () => {
    await pool.query('DELETE FROM house_days')
    await pool.query('DELETE FROM ai_months')
    await pool.query('DELETE FROM premium')
    vi.stubEnv('ADMIN_EMAILS', 'founder@example.com')
    vi.stubEnv('HOUSE_AI_KEY', HOUSE_KEY)
    vi.stubEnv('HOUSE_AI_MODEL', 'gemini-2.5-flash-lite')
    vi.stubEnv('HOUSE_AI_ANSWERS', 'gemini-2.5-flash')
    vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_costs')
    vi.stubEnv('PREMIUM_CENTS', '500')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('step 8 carries over ai_months summed per month with model empty and kind before', async () => {
    const db = new PGlite()
    const conn = { query: async (sql: string, params?: unknown[]) => (params?.length ? db.query(sql, params) : (await db.exec(sql)).at(-1) ?? { rows: [] }) }
    await applySteps(conn as never, STEPS.filter((s) => s.id < 8))
    const u1 = '00000000-0000-4000-8000-000000000011'
    const u2 = '00000000-0000-4000-8000-000000000012'
    await db.exec(`
      INSERT INTO users (id, google_id, email) VALUES ('${u1}', 'g1', 'a@example.com'), ('${u2}', 'g2', 'b@example.com');
      INSERT INTO ai_months (user_id, month, uses, micro) VALUES
        ('${u1}', '2026-11', 10, 4000),
        ('${u2}', '2026-11', 5, 2500),
        ('${u1}', '2026-12', 3, 1200);
    `)
    await applySteps(conn as never, STEPS.filter((s) => s.id === 8))
    const { rows } = await db.query<{ day: string; model: string; kind: string; uses: number; input: number | string; output: number | string; searches: number; micro: number | string }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, model, kind, uses, input, output, searches, micro FROM house_days ORDER BY day`,
    )
    expect(rows.map((r) => ({ ...r, input: Number(r.input), output: Number(r.output), micro: Number(r.micro) }))).toEqual([
      { day: '2026-11-01', model: '', kind: 'before', uses: 15, input: 0, output: 0, searches: 0, micro: 6500 },
      { day: '2026-12-01', model: '', kind: 'before', uses: 3, input: 0, output: 0, searches: 0, micro: 1200 },
    ])
    // Idempotent if re-run.
    await applySteps(conn as never, STEPS.filter((s) => s.id === 8))
    expect((await db.query('SELECT count(*)::integer AS n FROM house_days')).rows).toEqual([{ n: 2 }])
  })

  it('records lines, siri, and questions (with searches) inside house.ts', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const at = String(url)
      if (at.includes('streamGenerateContent')) {
        const body = [
          sse({ candidates: [{ content: { parts: [{ text: 'About 150m km.' }] }, finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['sun distance'] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 10 } }),
        ].join('')
        return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      }
      return Response.json({
        candidates: [{ content: { parts: [{ text: '{"code":"HOM"}' }] } }],
        usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 20, thoughtsTokenCount: 0 },
      })
    }))

    await houseReads({ system: 's', prompt: 'p', maxTokens: 100 }, 'lines', purse)
    await houseReads({ system: 's', prompt: 'p2', maxTokens: 100 }, 'siri', purse)
    await houseAnswers({ system: 's', before: [], question: 'sun?', web: true }, 'better', () => {}, new AbortController().signal, purse)

    const { rows } = await pool.query<{ kind: string; model: string; uses: number; input: number | string; output: number | string; searches: number; micro: number | string }>(
      `SELECT kind, model, uses, input, output, searches, micro FROM house_days ORDER BY kind`,
    )
    expect(rows.map((r) => ({ ...r, input: Number(r.input), output: Number(r.output), micro: Number(r.micro) }))).toEqual([
      {
        kind: 'lines', model: 'gemini-2.5-flash-lite', uses: 1, input: 200, output: 20, searches: 0,
        micro: costMicroUsd('gemini', 'gemini-2.5-flash-lite', 200, 20),
      },
      {
        kind: 'questions', model: 'gemini-2.5-flash', uses: 1, input: 100, output: 60, searches: 1,
        micro: costMicroUsd('gemini', 'gemini-2.5-flash', 100, 60),
      },
      {
        kind: 'siri', model: 'gemini-2.5-flash-lite', uses: 1, input: 200, output: 20, searches: 0,
        micro: costMicroUsd('gemini', 'gemini-2.5-flash-lite', 200, 20),
      },
    ])
  })

  it("counts a search only past those that Google gives away in a month, and another maker's from the first", async () => {
    const use = (searches: number, at: string, provider: 'gemini' | 'openai' = 'gemini') => recordHouseCost({ provider, model: `m-${at}-${provider}`, kind: 'questions', inputTokens: 0, outputTokens: 0, searches, at: Date.parse(at) })
    await use(FREE_SEARCHES.gemini! - 2, '2026-12-03')
    await use(5, '2026-12-30')
    await use(5, '2027-01-02')
    await use(5, '2026-12-31', 'openai')
    const { rows } = await pool.query<{ model: string; micro: number | string }>("SELECT model, micro FROM house_days ORDER BY model")
    expect(Object.fromEntries(rows.map((r) => [r.model.slice(2), Number(r.micro)]))).toEqual({ '2026-12-03-gemini': 0, '2026-12-30-gemini': 3 * SEARCH_COST, '2026-12-31-openai': 5 * SEARCH_COST, '2027-01-02-gemini': 0 })
  })

  it('counts one that came too late for whoever asked', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let answer: (r: Response) => void = () => {}
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { answer = done })))
      const settle = vi.fn(async () => {})
      const asked = houseReads({ system: 's', prompt: 'p', maxTokens: 100 }, 'lines', { ...purse, settle }).catch((e: Error) => e.message)
      await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
      await vi.advanceTimersByTimeAsync(60_000)
      expect(await asked).toBe('too slow')
      expect(settle).not.toHaveBeenCalled()
      vi.useRealTimers()
      answer(Response.json({ candidates: [{ content: { parts: [{ text: 'late' }] } }], usageMetadata: { promptTokenCount: 70, candidatesTokenCount: 7 } }))
      await vi.waitFor(async () => expect((await pool.query('SELECT input FROM house_days')).rows.map((r: { input: number | string }) => Number(r.input))).toEqual([70]))
      await vi.waitFor(() => expect(settle).toHaveBeenCalledWith(costMicroUsd('gemini', 'gemini-2.5-flash-lite', 302, 1124), costMicroUsd('gemini', 'gemini-2.5-flash-lite', 70, 7)))
    } finally {
      vi.useRealTimers()
    }
  })

  it('records no filing for a free account even while nothing is sold', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', '')
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      candidates: [{ content: { parts: [{ text: '{"code":"HOM"}' }] } }],
      usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 15 },
    })))
    const user = await makeUser()
    const token = await issueToken(user, 0)
    const res = await app.request(`${BASE}/ai/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ system: 's', prompt: 'water ferns', maxTokens: 100 }),
    })
    expect(res.status).toBe(402)
    expect(fetch).not.toHaveBeenCalled()
    const { rows } = await pool.query<{ kind: string; uses: number }>('SELECT kind, uses FROM house_days')
    expect(rows).toEqual([])
    expect((await pool.query('SELECT 1 FROM ai_months WHERE user_id = $1', [user])).rows).toHaveLength(0)
  })

  it('records partial usage when a streamed question is cut off', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      const body = [
        sse({ candidates: [{ content: { parts: [{ text: 'Half' }] }, groundingMetadata: { webSearchQueries: ['q1'] } }], usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 20, thoughtsTokenCount: 5 } }),
        sse({ error: { code: 500, message: 'Dropped' } }),
      ].join('')
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    }))
    await expect(houseAnswers({ system: 's', before: [], question: 'hi?', web: true }, 'better', () => {}, new AbortController().signal, purse)).rejects.toThrow('Dropped')
    const { rows } = await pool.query<{ kind: string; input: number | string; output: number | string; searches: number; micro: number | string }>('SELECT kind, input, output, searches, micro FROM house_days')
    expect(rows.map((r) => ({ ...r, input: Number(r.input), output: Number(r.output), micro: Number(r.micro) }))).toEqual([{
      kind: 'questions', input: 80, output: 25, searches: 1,
      micro: costMicroUsd('gemini', 'gemini-2.5-flash', 80, 25),
    }])
  })

  it('logs and swallows DB write errors without spoiling the answer', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const querySpy = vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('disk full'))
    await expect(recordHouseCost({ provider: 'gemini', model: 'gemini-2.5-flash-lite', kind: 'lines', inputTokens: 10, outputTokens: 5 })).resolves.toBeUndefined()
    expect(errSpy).toHaveBeenCalledWith('[costs] could not write a house AI row:', 'disk full')
    querySpy.mockRestore()
  })

  it('guards /admin/costs and returns exact aggregates, limits, and premium counts', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(String(url).includes('/prices') ? { data: [{ id: 'price_1' }] } : { id: 'cs_1' })))
    const adminId = await makeUser('founder@example.com')
    const adminToken = await issueToken(adminId, 0)
    const regularId = await makeUser('plain@example.com')
    const regularToken = await issueToken(regularId, 0)

    expect((await app.request(`${BASE}/admin/costs`)).status).toBe(401)
    expect((await app.request(`${BASE}/admin/costs`, { headers: { Authorization: `Bearer ${regularToken}` } })).status).toBe(403)

    const today = utcDay()
    const month = today.slice(0, 7)
    const monthStart = `${month}-01`
    const yesterday = utcDay(Date.now() - 86_400_000)
    const oldDay = utcDay(Date.now() - 40 * 86_400_000)
    await pool.query(
      `INSERT INTO house_days (day, model, kind, uses, input, output, searches, micro) VALUES
         ($1::date, '', 'before', 10, 0, 0, 0, 50000),
         ($2::date, 'gemini-2.5-flash-lite', 'lines', 4, 400, 80, 0, 12000),
         ($3::date, 'gemini-2.5-flash', 'questions', 2, 200, 100, 1, 30000),
         ($4::date, 'gemini-2.5-flash-lite', 'siri', 1, 100, 10, 0, 5000)`,
      [monthStart, yesterday, today, oldDay],
    )

    // 25 accounts this month; /admin/costs should return the 20 dearest.
    for (let i = 0; i < 25; i++) {
      const uid = await makeUser(`u${String(i).padStart(2, '0')}@example.com`)
      await pool.query('INSERT INTO ai_months (user_id, month, uses, micro) VALUES ($1, $2, $3, $4)', [uid, month, i + 1, (i + 1) * 1000])
    }
    await pool.query('INSERT INTO ai_months (user_id, month, uses, micro) VALUES ($1, $2, 99, 999999)', [adminId, '2020-01'])

    // Subscriptions: active, trialing+ending, past_due (within grace), canceled, expired past grace.
    const u = () => makeUser()
    await pool.query(
      `INSERT INTO premium (user_id, customer, subscription, status, until, ends) VALUES
         ($1, 'c1', 's1', 'active', now() + interval '20 days', false),
         ($2, 'c2', 's2', 'trialing', now() + interval '10 days', true),
         ($3, 'c3', 's3', 'past_due', now() - interval '1 day', false),
         ($4, 'c4', 's4', 'canceled', now() + interval '10 days', false),
         ($5, 'c5', 's5', 'active', now() - interval '5 days', false)`,
      [await u(), await u(), await u(), await u(), await u()],
    )

    const res = await app.request(`${BASE}/admin/costs`, { headers: { Authorization: `Bearer ${adminToken}` } })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = (await res.json()) as AdminCosts
    expect(body.provider).toBe('gemini')
    expect(body.today).toEqual({ micro: 30000, uses: 2 })
    expect(body.total).toEqual({ micro: 97000, uses: 17 })
    expect(body.since).toBe(oldDay)
    // `days` omits 'before' and oldDay outside the 30-day window, oldest first.
    expect(body.days.every((d: { day: string }) => d.day >= utcDay(Date.now() - 29 * 86_400_000))).toBe(true)
    expect(body.days.at(-1)).toEqual({ day: today, micro: 30000, uses: 2 })
    expect(body.by[0]).toMatchObject({ kind: 'before', model: '', micro: 50000 })
    expect(body.who).toHaveLength(20)
    expect(body.who[0]).toEqual({ email: 'u24@example.com', micro: 25000, uses: 25 })
    expect(body.who.at(-1)).toEqual({ email: 'u05@example.com', micro: 6000, uses: 6 })
    expect(body.premium).toEqual({ sale: 'on', said: null, cents: 500, paying: 3, ending: 1, late: 1 })

    // Null provider when no house key is configured.
    vi.stubEnv('HOUSE_AI_KEY', '')
    vi.stubEnv('GEMINI_API_KEY', '')
    const none = (await (await app.request(`${BASE}/admin/costs`, { headers: { Authorization: `Bearer ${adminToken}` } })).json()) as AdminCosts
    expect(none.provider).toBeNull()
  })

  it('on the first of a month counts nothing as today that was used before it counted by the day, nor the month before as this one', async () => {
    await pool.query(
      `INSERT INTO house_days (day, model, kind, uses, input, output, searches, micro) VALUES
         ('2031-03-01', '', 'before', 10, 0, 0, 0, 50000),
         ('2031-02-28', 'gemini-2.5-flash-lite', 'lines', 4, 400, 80, 0, 12000),
         ('2031-03-01', 'gemini-2.5-flash', 'questions', 2, 200, 100, 1, 30000)`,
    )
    const c = await readAdminCosts('gemini', { is: 'in', said: null }, { sale: 'off', said: null, cents: 0, goodStatuses: ['active'], graceMs: 0 }, Date.UTC(2031, 2, 1, 0, 5))
    expect([c.today, c.month, c.total]).toEqual([{ micro: 30000, uses: 2 }, { micro: 80000, uses: 12 }, { micro: 92000, uses: 16 }])
    expect(c.days).toEqual([{ day: '2031-02-28', micro: 12000, uses: 4 }, { day: '2031-03-01', micro: 30000, uses: 2 }])
    expect(c.by.map((x) => x.kind)).toEqual(['before', 'questions'])
  })
})
