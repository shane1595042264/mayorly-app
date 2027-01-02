import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AdminCosts } from '../../src/shared/admin'
import { keyTrouble } from '../../src/shared/admin'

vi.mock('./db.js', () => import('./test/db.js'))
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { houseKey, houseReads, houseReady, look } = await import('./house.js')
const { BASE, makeUser, purse } = await import('./test/flow.js')

// This test's Google: which models the key may use, what each says, and what was asked of it.
let models: string[] = []
let says: (model: string) => Response
let asked: string[] = []
const ok = () => Response.json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }], usageMetadata: { promptTokenCount: 14, candidatesTokenCount: 1 } })
const no = (status: number, message: string) => () => new Response(JSON.stringify({ error: { code: status, message } }), { status })
let n = 0
/** Each test has a key of its own, or it would go by the list of models the one before was given. */
const newKey = () => vi.stubEnv('HOUSE_AI_KEY', `AIza${String(++n).padStart(35, 'k')}`)
/** So much later: whoever looks again does not do so within the same twenty seconds. */
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await pool.query('DELETE FROM house_days')
  vi.stubEnv('ADMIN_EMAILS', 'founder@example.com')
  vi.stubEnv('HOUSE_AI_MODEL', '')
  vi.stubEnv('HOUSE_AI_ANSWERS', '')
  newKey()
  models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash']
  says = ok
  asked = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const model = /models\/([^:?]+):/.exec(url)?.[1]
    if (!model) return Response.json({ models: models.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })) })
    asked.push(model)
    return says(model)
  }))
  await look()
  asked = []
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const users = new Map<string, string>()
const call = async (email: string, method: string, path: string, body?: unknown) => {
  if (!users.has(email)) users.set(email, await makeUser(email))
  const token = await issueToken(users.get(email)!, 0)
  const res = await app.request(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  return { status: res.status, body: (await res.json()) as AdminCosts & { ai: { ready: boolean } } }
}
const line = { system: 's', prompt: 'p', maxTokens: 100 }

it('has the key say one word as the server starts, which is counted by itself', async () => {
  expect(houseKey()).toEqual({ is: 'in', said: null })
  expect(houseReady()).toBe(true)
  const { rows } = await pool.query("SELECT model, kind, uses, input::integer AS input FROM house_days")
  expect(rows).toEqual([{ model: 'gemini-3.5-flash-lite', kind: 'check', uses: 1, input: 14 }])
  const { body } = await call('founder@example.com', 'GET', '/admin/costs')
  expect(body.key).toEqual({ is: 'in', said: null })
  expect(keyTrouble(body)).toBeNull()
})

it('asks no model by itself whose price nobody knows, and says so where there is no other', async () => {
  const log = vi.mocked(console.log)
  for (const [list, words] of [
    [['gemini-4-argon', 'gemini-4-hydrogen', 'gemini-5-flash-lite', 'gemini-3.5-flash-lite'], 'lines go to gemini-3.5-flash-lite and questions to gemini-4-hydrogen'],
    [['gemini-4-argon', 'gemini-5-flash-lite'], 'lines go to gemini-5-flash-lite and questions to gemini-4-argon; the price of gemini-5-flash-lite and gemini-4-argon is only guessed at'],
  ] as const) {
    newKey()
    models = [...list]
    says = no(401, 'Not yet.')
    await look()
    says = ok
    await look()
    expect(log.mock.lastCall?.[0]).toBe(`[house] Google Gemini: the key answers, ${words}`)
  }
  // An admin reads beside each model whether what it cost was guessed at.
  const { body } = await call('founder@example.com', 'GET', '/admin/costs')
  expect(Object.fromEntries(body.by.map((r) => [r.model, !!r.guessed]))).toEqual({ 'gemini-3.5-flash-lite': false, 'gemini-5-flash-lite': true })
})

it('does not count on a key its maker refuses, says so to an admin, and finds out by itself that it was mended', async () => {
  says = no(400, `API key not valid. Please pass a valid API key. (AIza${'x'.repeat(35)})`)
  await look()
  expect(houseReady()).toBe(false)
  expect((await call('somebody@example.com', 'GET', '/premium')).body.ai.ready).toBe(false)

  // Nobody waits for an answer that cannot come.
  asked = []
  expect((await call('founder@example.com', 'POST', '/ai/generate', line)).status).toBe(503)
  expect(asked).toEqual([])

  const { body } = await call('founder@example.com', 'GET', '/admin/costs')
  expect(keyTrouble(body)).toEqual({
    why: "Google Gemini refuses this key, so Mayorly's own AI answers nobody.",
    said: 'API key not valid. Please pass a valid API key. (the key)', open: 'Open keys', at: 'https://aistudio.google.com/api-keys',
  })

  says = ok
  later(21_000)
  expect((await call('founder@example.com', 'GET', '/admin/costs')).body.key).toEqual({ is: 'in', said: null })
  expect(houseReady()).toBe(true)
})

it('shuts nothing for a key at a limit, which may answer again in a moment', async () => {
  says = no(429, 'You exceeded your current quota, please check your plan and billing details.')
  await look()
  expect(houseKey().is).toBe('spent')
  expect(houseReady()).toBe(true)
  const { body } = await call('founder@example.com', 'GET', '/admin/costs')
  expect(keyTrouble(body)).toMatchObject({ open: 'Open billing', said: 'You exceeded your current quota, please check your plan and billing details.' })

  // The next answer to anybody says that it is let in.
  says = ok
  expect((await houseReads(line, 'lines', purse)).text).toBe('ok')
  expect(houseKey()).toEqual({ is: 'in', said: null })
})

it('goes on with the next model where one is not given any more, and does not ask that one again', async () => {
  newKey()
  models = ['gemini-3.9-flash-lite', 'gemini-3.8-flash-lite', 'gemini-3.5-flash']
  // Which of them comes first is the catalogue's business.
  await look()
  const first = asked[0]
  asked = []
  says = (model) => (model === first ? no(404, `models/${first} is no longer available to new users.`)() : ok())
  const r = await houseReads(line, 'lines', purse)
  expect(r.text).toBe('ok')
  expect(r.model).not.toBe(first)
  expect(asked).toEqual([first, r.model])
  await houseReads(line, 'lines', purse)
  expect(asked).toEqual([first, r.model, r.model])
  expect(houseKey().is).toBe('in')
})

it('keeps what was known while the maker is busy or cannot be reached', async () => {
  says = no(503, 'The model is overloaded. Please try again later.')
  await look()
  expect(houseKey()).toEqual({ is: 'in', said: null })
  await expect(houseReads(line, 'lines', purse)).rejects.toThrow('overloaded')
  expect(houseReady()).toBe(true)
})

it('looks for itself when somebody\'s own question was refused', async () => {
  says = no(403, 'Your project has been denied access.')
  later(21_000)
  await expect(houseReads(line, 'siri', purse)).rejects.toThrow('denied')
  await vi.waitFor(() => expect(houseKey()).toEqual({ is: 'refused', said: 'Your project has been denied access.' }))
  expect(asked).toHaveLength(2)
})
