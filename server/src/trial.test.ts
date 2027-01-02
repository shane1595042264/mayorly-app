import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { costMicroUsd } from '../../src/shared/ai/catalog'
import type { Premium } from '../../src/shared/premium'

vi.mock('./db.js', () => import('./test/db.js'))
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { houseReads, ShareUsed } = await import('./house.js')
const { premiumFor, purseFor } = await import('./premium.js')
const { askMore } = await import('./reader.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { seats } = await import('./trial.js')

const model = 'gemini-2.5-pro'
const line = { system: '世界', prompt: 'Water 🌱', maxTokens: 200 }
const q = { system: 'Briefly.', before: [{ question: 'Why?', answer: '雪' }], question: 'Now?', web: true, picture: { type: 'image/png', data: 'AQ==' } }
const usage = (input: number, output: number) => ({ promptTokenCount: input, candidatesTokenCount: output })
const reply = (input = 100, output = 20) => Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }], usageMetadata: usage(input, output) })
const answer = () => new Response(`data: ${JSON.stringify({ candidates: [{ finishReason: 'STOP' }], usageMetadata: usage(100, 20) })}\n\n`)
const paid = (id: string, status = 'active') => pool.query("INSERT INTO premium (user_id, customer, subscription, status) VALUES ($1, 'c', 's', $2)", [id, status])
let ip = 0
async function account(email?: string) {
  const id = await makeUser(email)
  const token = await issueToken(id, 0)
  const call = (path: string, data?: unknown, address = `192.0.2.${++ip}`) => app.request(BASE + path, {
    method: data ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'x-real-ip': address }, body: JSON.stringify(data),
  })
  return { id, call, begin: () => call('/premium/trial', {}), premium: () => premiumFor(id), generate: () => call('/ai/generate', line), ask: () => call('/ai/ask', q) }
}

beforeEach(async () => {
  await pool.query('DELETE FROM ai_trials; DELETE FROM house_days; DELETE FROM ai_months')
  vi.stubEnv('STRIPE_SECRET_KEY', 'rk_test_trial')
  vi.stubEnv('HOUSE_AI_KEY', `AIza${'k'.repeat(35)}`)
  vi.stubEnv('HOUSE_AI_MODEL', model)
  vi.stubEnv('HOUSE_AI_ANSWERS', model)
  vi.stubEnv('TRIAL_ACCOUNTS', '100')
  vi.stubEnv('PREMIUM_AI_CENTS', '200')
  vi.stubGlobal('fetch', vi.fn(async () => reply()))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('defaults to off and spends nothing for a free account with or without a sale', async () => {
  const a = await account()
  for (const n of [undefined, '0', '-2', '1.2', 'ten']) {
    vi.stubEnv('TRIAL_ACCOUNTS', n)
    expect(seats()).toBe(0)
    expect((await a.premium()).trial).toBeNull()
    expect((await a.begin()).status).toBe(503)
  }
  for (const key of ['rk_test_trial', '']) {
    vi.stubEnv('STRIPE_SECRET_KEY', key)
    expect((await a.generate()).status).toBe(402)
    expect((await a.ask()).status).toBe(402)
    expect(await askMore(a.id, line, (x) => x, null, 1000)).toBeNull()
  }
  expect(fetch).not.toHaveBeenCalled()
  expect((await pool.query('SELECT * FROM ai_trials')).rows).toEqual([])
})

it('needs a session, a sale and a house key, and gives no second trial or one after paying', async () => {
  const a = await account()
  expect((await app.request(BASE + '/premium/trial', { method: 'POST' })).status).toBe(401)
  expect(await (await app.request(BASE + '/premium')).json()).toMatchObject({ trial: null })
  for (const name of ['STRIPE_SECRET_KEY', 'HOUSE_AI_KEY']) {
    const value = process.env[name]
    vi.stubEnv(name, '')
    expect((await a.premium()).trial).toBeNull()
    expect((await a.begin()).status).toBe(503)
    vi.stubEnv(name, value)
  }
  expect((await a.premium()).trial).toEqual({ days: 14 })
  const started = await (await a.begin()).json() as Premium
  expect(started).toMatchObject({ on: true, via: 'trial', trial: null, ai: { ready: true, used: 0, limit: 250000 } })
  expect(Date.parse(started.until!) - Date.now()).toBeCloseTo(14 * 86_400_000, -4)
  expect(await (await a.begin()).json()).toEqual({ error: 'This account has tried Premium already.' })
  await paid(a.id)
  expect((await a.premium()).via).toBe('paid')
  const b = await account()
  await paid(b.id, 'canceled')
  expect((await b.premium()).trial).toBeNull()
  expect(await (await b.begin()).json()).toEqual({ error: 'This account has or had Premium.' })
  const c = await account('given@example.com')
  await pool.query("INSERT INTO ai_members (email) VALUES ('given@example.com')")
  expect((await c.premium()).trial).toBeNull()
  expect((await c.begin()).status).toBe(409)
})

it('checks the age and switch again on a purse already in hand', async () => {
  const a = await account()
  await a.begin()
  const purse = purseFor(a.id, await a.premium())
  vi.stubEnv('TRIAL_ACCOUNTS', '0')
  expect((await a.premium()).on).toBe(false)
  expect(await purse.hold(1)).toBe(false)
  expect((await a.generate()).status).toBe(402)
  vi.stubEnv('TRIAL_ACCOUNTS', '1')
  expect((await a.premium()).on).toBe(true)
  await pool.query("UPDATE ai_trials SET began = now() - interval '14 days'")
  expect(await a.premium()).toMatchObject({ on: false, trial: null })
  expect(await purse.hold(1)).toBe(false)
  expect((await a.begin()).status).toBe(409)
  expect(fetch).not.toHaveBeenCalled()
})

it.each(['trial', 'paid'])('holds before all 200 simultaneous calls on a %s account', async (via) => {
  const a = await account()
  const start = via === 'trial' ? 0 : 1_750_000
  if (via === 'trial') await a.begin()
  else {
    await paid(a.id)
    await pool.query('INSERT INTO ai_months (user_id, month, micro) VALUES ($1, $2, $3)', [a.id, new Date().toISOString().slice(0, 7), start])
  }
  const p = await a.premium()
  expect(p.via).toBe(via)
  const input = Buffer.byteLength(line.system + line.prompt) + 300
  const most = costMicroUsd('gemini', model, input, line.maxTokens + 1024)
  let bill = 0
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const output = JSON.parse(init.body).generationConfig.maxOutputTokens
    bill += costMicroUsd('gemini', model, input, output)
    return reply(input, output)
  }))
  // Directly, so the per-minute throttle cannot hide a race in the purse.
  const results = await Promise.allSettled(Array.from({ length: 200 }, () => houseReads(line, 'lines', purseFor(a.id, p))))
  const count = Math.floor(250_000 / most)
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(count)
  for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(ShareUsed)
  expect(fetch).toHaveBeenCalledTimes(count)
  expect(bill).toBe(count * most)
  expect(bill).toBeLessThanOrEqual(250_000)
  expect((await a.premium()).ai.used).toBe(start + bill)
  expect(Number((await pool.query('SELECT sum(micro) AS bill FROM house_days')).rows[0].bill)).toBe(bill)
  const no = await a.generate()
  expect(no.status).toBe(402)
  if (via === 'trial') expect(await no.json()).toMatchObject({ error: 'Too little is left of your trial for this. An AI of your own does it for free.' })
  expect((await a.ask()).status).toBe(402)
  expect(fetch).toHaveBeenCalledTimes(count)
})

it('fits the first call of a month too, and settles in the month of the hold', async () => {
  const a = await account()
  await paid(a.id)
  vi.stubEnv('PREMIUM_AI_CENTS', '1')
  expect((await a.generate()).status).toBe(402)
  expect(fetch).not.toHaveBeenCalled()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2030, 0, 31) })
  const purse = purseFor(a.id, await a.premium())
  expect(await purse.hold(500)).toBe(true)
  vi.setSystemTime(Date.UTC(2030, 1, 1))
  await purse.settle(500, 100)
  expect((await pool.query('SELECT month, micro::integer FROM ai_months')).rows).toEqual([{ month: '2030-01', micro: 100 }])
})

it('takes the last five seats once among thirty accounts and enforces both checks in Postgres', async () => {
  vi.stubEnv('TRIAL_ACCOUNTS', '999')
  expect(seats()).toBe(100)
  await pool.query('INSERT INTO ai_trials (seat) SELECT generate_series(1, 95)')
  const people = await Promise.all(Array.from({ length: 30 }, () => account()))
  const replies = await Promise.all(people.map((a) => a.begin()))
  expect(replies.filter((r) => r.status === 200)).toHaveLength(5)
  expect(replies.filter((r) => r.status === 503)).toHaveLength(25)
  expect((await pool.query('SELECT count(*)::int AS n FROM ai_trials')).rows).toEqual([{ n: 100 }])
  expect((await (await account()).premium()).trial).toBeNull()
  await expect(pool.query('INSERT INTO ai_trials (seat) VALUES (101)')).rejects.toMatchObject({ code: '23514' })
  await expect(pool.query('UPDATE ai_trials SET micro = 250001 WHERE seat = 1')).rejects.toMatchObject({ code: '23514' })
})

it('gives back a refusal, keeps a timeout and charges Siri only what it cost', async () => {
  const a = await account()
  await a.begin()
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 400 })).mockRejectedValueOnce(new Error('timeout'))
  expect((await a.generate()).status).toBe(502)
  expect((await a.premium()).ai.used).toBe(0)
  expect((await a.generate()).status).toBe(502)
  const held = costMicroUsd('gemini', model, Buffer.byteLength(line.system + line.prompt) + 300, 1224)
  expect((await a.premium()).ai.used).toBe(held)
  expect(await askMore(a.id, line, (x) => x, null, 2000)).toBe('ok')
  expect((await a.premium()).ai.used).toBe(held + 325)
})

it('sends no web tool and budgets the whole conversation and picture, with no guessed prices', async () => {
  const a = await account()
  await a.begin()
  const input = 20_330 + Buffer.byteLength(q.system + q.question + q.before[0].question + q.before[0].answer)
  const held = costMicroUsd('gemini', model, input, 5596)
  await pool.query('UPDATE ai_trials SET micro = 250000 - $1::int + 1', [held])
  expect((await a.ask()).status).toBe(402)
  expect(fetch).not.toHaveBeenCalled()
  await pool.query('UPDATE ai_trials SET micro = micro - 1')
  vi.mocked(fetch).mockResolvedValueOnce(answer())
  const yes = await a.ask()
  expect(yes.status).toBe(200)
  expect(await yes.text()).toContain('"kind":"end"')
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).not.toHaveProperty('tools')
  expect((await a.premium()).ai.used).toBe(250000 - held + 325)
  vi.stubEnv('HOUSE_AI_MODEL', 'gemini-4-argon')
  expect((await a.generate()).status).toBe(502)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('keeps the seat and the sum after deletion, even when the answer comes later', async () => {
  const a = await account()
  await a.begin()
  const purse = purseFor(a.id, await a.premium())
  expect(await purse.hold(1000)).toBe(true)
  await pool.query('DELETE FROM users WHERE id = $1', [a.id])
  await purse.settle(1000, 400)
  const b = await account()
  await b.begin()
  await b.generate()
  expect((await pool.query('SELECT seat, user_id FROM ai_trials ORDER BY seat')).rows).toEqual([{ seat: 1, user_id: null }, { seat: 2, user_id: b.id }])
  vi.stubEnv('TRIAL_ACCOUNTS', '0')
  vi.stubEnv('STRIPE_SECRET_KEY', '')
  const admin = await account('founder@example.com')
  expect(await (await admin.call('/admin/costs')).json()).toMatchObject({ trial: { seats: 0, began: 2, micro: 725, mostMicro: 500000 } })
})

it('allows only five attempts a day from one address and twenty an hour per account', async () => {
  const a = await account()
  for (let i = 0; i < 5; i++) expect((await (await account()).call('/premium/trial', {}, '203.0.113.1')).status).toBe(200)
  expect((await a.call('/premium/trial', {}, '203.0.113.1')).status).toBe(429)
  for (let i = 0; i < 19; i++) expect((await a.begin()).status).toBe(i ? 409 : 200)
  expect((await a.begin()).status).toBe(429)
})

it('counts what a given Premium costs, and stops it at nothing', async () => {
  const a = await account('member@example.com')
  await pool.query("INSERT INTO ai_members (email) VALUES ('member@example.com')")
  await pool.query('INSERT INTO ai_months (user_id, month, micro) VALUES ($1, $2, 2000000)', [a.id, new Date().toISOString().slice(0, 7)])
  expect(await (await a.generate()).json()).toMatchObject({ used: 0, limit: 0, unlimited: true })
  expect((await a.premium()).ai).toEqual({ ready: true, used: 2_000_325, limit: 0 })
})

it('hands over the answer also where the share cannot be put right, and what was set aside stays used', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const settle = vi.fn(async () => { throw new Error('the database is away') })
  expect((await houseReads(line, 'lines', { hold: async () => true, settle })).text).toBe('ok')
  expect(settle).toHaveBeenCalledOnce()
  expect(error).toHaveBeenCalledWith('[ai] a share could not be put right:', 'the database is away')
})

it('puts down what a search did cost, also past what was set aside, and then refuses', async () => {
  const a = await account()
  await paid(a.id)
  await pool.query('INSERT INTO ai_months (user_id, month, micro) VALUES ($1, $2, $3)', [a.id, new Date().toISOString().slice(0, 7), 1_800_000])
  const many = { candidates: [{ finishReason: 'STOP', groundingMetadata: { webSearchQueries: Array.from({ length: 20 }, (_, i) => `q${i}`) } }], usageMetadata: usage(100, 20) }
  vi.mocked(fetch).mockResolvedValueOnce(new Response(`data: ${JSON.stringify(many)}\n\n`))
  expect((await (await a.ask()).text())).toContain('"kind":"end"')
  expect((await a.premium()).ai.used).toBe(1_800_000 + 325 + 20 * 14_000)
  expect((await a.ask()).status).toBe(402)
  expect(fetch).toHaveBeenCalledOnce()
})

it('takes a share of nothing for nothing, and not for no limit', async () => {
  const a = await account()
  await paid(a.id)
  vi.stubEnv('PREMIUM_AI_CENTS', '0')
  expect((await a.generate()).status).toBe(402)
  vi.stubEnv('PREMIUM_AI_CENTS', 'two dollars')
  expect((await a.premium()).ai.limit).toBe(2_000_000)
  expect((await a.generate()).status).toBe(200)
})

it('says of a trial that is over what it was, and answers nothing more', async () => {
  const a = await account(), b = await account()
  for (const x of [a, b]) expect((await x.begin()).status).toBe(200)
  await pool.query('UPDATE ai_trials SET micro = 250000 WHERE user_id = $1', [a.id])
  await pool.query("UPDATE ai_trials SET began = now() - interval '15 days' WHERE user_id = $1", [b.id])
  for (const x of [a, b]) {
    expect(await x.premium()).toMatchObject({ on: false, via: 'trial', trial: null })
    const r = await x.generate()
    expect([r.status, ((await r.json()) as { error: string }).error]).toEqual([402, 'Your trial is over. An AI of your own does it for free.'])
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('never sends so much that a maker charges more for each word of it: the oldest of a conversation stays behind', async () => {
  const a = await account()
  await paid(a.id)
  const long = '雪'.repeat(10_000)
  const before = Array.from({ length: 9 }, (_, i) => ({ question: `${i}`, answer: long }))
  vi.mocked(fetch).mockResolvedValueOnce(answer())
  expect((await a.call('/ai/ask', { ...q, picture: null, before })).status).toBe(200)
  const sent = String(vi.mocked(fetch).mock.calls[0][1]?.body)
  expect(Buffer.byteLength(sent)).toBeLessThan(155_000)
  expect(JSON.parse(sent).contents.map((x: { parts: { text?: string }[] }) => x.parts[0].text).filter((t: string) => t !== long)).toEqual(['5', '6', '7', '8', 'Now?'])
  expect((await a.call('/ai/generate', { ...line, prompt: '雪'.repeat(50_000) })).status).toBe(400)
  expect(fetch).toHaveBeenCalledOnce()
})

it('prices a fallback afresh and refuses before starting the stream if it cannot fit', async () => {
  const a = await account()
  await a.begin()
  vi.stubEnv('HOUSE_AI_ANSWERS', 'gemini-2.5-flash-lite')
  await pool.query('UPDATE ai_trials SET micro = 240000')
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 404 })).mockResolvedValueOnce(Response.json({
    models: [{ name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }],
  }))
  expect((await a.ask()).status).toBe(402)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect((await a.premium()).ai.used).toBe(240000)
  await pool.query('UPDATE ai_trials SET micro = 0')
  vi.mocked(fetch).mockResolvedValueOnce(answer())
  expect((await a.ask()).status).toBe(200)
  expect(String(vi.mocked(fetch).mock.calls[2][0])).toContain('gemini-2.5-pro:')
  expect((await a.premium()).ai.used).toBe(325)
})

it('reserves three searches on a paid question and settles partial usage even on failure', async () => {
  const a = await account()
  await paid(a.id)
  const input = 20_330 + Buffer.byteLength(q.system + q.question + q.before[0].question + q.before[0].answer)
  const held = costMicroUsd('gemini', model, input, 5596) + 3 * 14000
  const start = 2000000 - held
  await pool.query('INSERT INTO ai_months (user_id, month, micro) VALUES ($1, $2, $3)', [a.id, new Date().toISOString().slice(0, 7), start + 1])
  expect((await a.ask()).status).toBe(402)
  expect(fetch).not.toHaveBeenCalled()
  await pool.query('UPDATE ai_months SET micro = micro - 1')
  const half = { candidates: [{ groundingMetadata: { webSearchQueries: ['one'] } }], usageMetadata: usage(100, 20) }
  vi.mocked(fetch).mockResolvedValueOnce(new Response(`data: ${JSON.stringify(half)}\n\ndata: {"error":{"code":500}}\n\n`))
  expect(await (await a.ask()).text()).toContain('"kind":"failed"')
  expect((await a.premium()).ai.used).toBe(start + 325 + 14000)
})

it('keeps the hold if a stream starts writing and breaks before reporting usage', async () => {
  const a = await account()
  await a.begin()
  const first = { candidates: [{ content: { parts: [{ text: 'Hello' }] } }] }
  vi.mocked(fetch).mockResolvedValueOnce(new Response(`data: ${JSON.stringify(first)}\n\ndata: {"error":{"code":429}}\n\n`))
  const res = await a.ask()
  expect(res.status).toBe(200)
  const body = await res.text()
  expect(body).toContain('Hello')
  expect(body).toContain('"kind":"failed"')
  const input = 20_330 + Buffer.byteLength(q.system + q.question + q.before[0].question + q.before[0].answer)
  expect((await a.premium()).ai.used).toBe(costMicroUsd('gemini', model, input, 5596))
})
