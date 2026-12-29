import { createHash } from 'node:crypto'
import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import type { AuthVars } from './auth.js'
import { mountMoveIn } from './movein.js'

vi.mock('./connector/oauth.js', () => ({ PUBLIC_URL: 'https://mayorly.test' }))
vi.mock('./db.js', () => ({ pool: {} }))
afterEach(() => vi.unstubAllEnvs())

const verifier = 'x'.repeat(43)
const digest = (v: string) => createHash('sha256').update(v).digest('base64url')
function setup(source = 'todoist', oversized = false) {
  const app = new Hono<{ Variables: AuthVars }>()
  let time = 1, registered = 0, first = true, id: string | undefined
  const wait = vi.fn(async () => {})
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/register')) return Response.json({ client_id: 'public' + ++registered })
    if (url.endsWith('/token') || url.endsWith('/access_token')) {
      if (String(init?.body).includes('code=old')) return Response.json({ error: 'invalid_client' }, { status: 400 })
      return Response.json({ access_token: 'fictional' })
    }
    if (url.endsWith('/revoke')) return new Response('')
    if (url.endsWith('/sync') && oversized) return new Response('{}', { headers: { 'content-length': '33554433' } })
    if (url.endsWith('/sync')) return Response.json({ items: [{ content: 'Water the plants', private: 'omit' }] })
    if (url.endsWith('/project')) return Response.json([{ id: 'home' }])
    if (url.endsWith('/data')) {
      if (first) {
        first = false
        return new Response('', { status: 429, headers: { 'Retry-After': '2' } })
      }
      return Response.json({ tasks: [{ title: 'Water the plants' }] })
    }
    if (url.includes('googleapis.com/tasks')) return Response.json(url.includes('users/') ? { items: [{ id: 'home' }] } : { items: [{ title: 'Water' }], nextPageToken: url.includes('pageToken') ? undefined : 'two' })
    if (url.includes('graph.microsoft.com')) return Response.json(url.endsWith('/lists') ? { value: [{ id: 'home' }] } : { value: [{ title: 'Water', recurrence: { pattern: { index: 'first' } } }] })
    throw Error()
  })
  mountMoveIn(app, { fetch, wait, now: () => time, clients: { get: async () => id, put: async (_, value) => { id = value } } })
  let cookie = ''
  const start = async (target = 'page') => {
    const r = await app.request(`/movein/${source}/start?c=${digest(verifier)}&back=${target}`)
    const header = r.headers.get('set-cookie')
    if (target === 'page') {
      for (const word of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/movein', 'Max-Age=600']) expect(header).toContain(word)
      cookie = header!.split(';')[0]
    }
    return new URL(r.headers.get('location')!).searchParams
  }
  const back = (params: URLSearchParams, query = 'code=ok', jar = cookie) => app.request('/movein/callback?state=' + params.get('state') + '&' + query, { headers: { cookie: jar } })
  const claim = (v = verifier, code?: string, jar = cookie) => app.request('/movein/claim', { method: 'POST', headers: { cookie: jar }, body: JSON.stringify({ verifier: v, code }) })
  return { jar: () => cookie, app, start, back, claim, fetch, wait, expire: () => { time += 600001 } }
}

it('uses separate PKCE, one sync, revocation and a single claim', async () => {
  const { start, back, claim, fetch } = setup()
  const p = await start()
  expect(p.get('scope')).toBe('data:read')
  expect(p.get('code_challenge_method')).toBe('S256')
  expect((await claim()).status).toBe(202)
  expect(await (await back(p)).text()).toContain('Done.')
  expect((await back(p)).status).toBe(400)
  const calls = fetch.mock.calls
  expect(digest(new URLSearchParams(String(calls[1][1]?.body)).get('code_verifier')!)).toBe(p.get('code_challenge'))
  expect(calls[2][0]).toMatch(/\/sync$/)
  expect(calls[3][0]).toMatch(/\/revoke$/)
  expect((await claim('z'.repeat(43))).status).toBe(202)
  const result = await claim()
  expect(result.headers.get('cache-control')).toBe('no-store')
  expect(await result.json()).toEqual(expect.objectContaining({ from: 'todoist', items: [expect.not.objectContaining({ private: 'omit' })] }))
  expect((await claim()).status).toBe(202)
  await start()
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('reads TickTick projects and inbox and respects Retry-After', async () => {
  const { start, back, claim, wait, fetch } = setup('ticktick')
  await back(await start())
  expect(wait).toHaveBeenCalledWith(2000)
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/inbox/data'))).toBe(true)
  expect(fetch.mock.calls.at(-1)![0]).toMatch(/oauth\/revoke$/)
  expect(await (await claim()).json()).toMatchObject({ from: 'ticktick', projects: [{ tasks: [{ title: 'Water the plants' }] }, { tasks: [{ title: 'Water the plants' }] }] })
})

it('rejects another audience, expires state and drops old results', async () => {
  const { start, back, claim, expire } = setup()
  const p = await start()
  expect((await back(new URLSearchParams({ state: p.get('state')!.replace('movein', 'connector') }))).status).toBe(400)
  expire()
  expect((await back(p)).status).toBe(400)
  await back(await start())
  expire()
  expect((await claim()).status).toBe(202)
})

it('re-registers a forgotten client and passes on a refusal', async () => {
  const { start, back, claim } = setup()
  const r = await back(await start(), 'code=old')
  expect(r.headers.get('location')).toContain('client_id=public2')
  await back(await start(), 'error=access_denied')
  expect(await (await claim()).text()).toContain('cancelled')
})

it('gates configured clients and follows Google pages', async () => {
  vi.stubEnv('CONNECTOR_GOOGLE_CLIENT_ID', 'test')
  vi.stubEnv('CONNECTOR_GOOGLE_CLIENT_SECRET', 'test')
  vi.stubEnv('GOOGLE_TASKS', '1')
  vi.stubEnv('MICROSOFT_CLIENT_ID', 'fake')
  for (const source of ['google', 'microsoft']) {
    const { app, start, back, claim, fetch } = setup(source)
    expect(await (await app.request('/movein')).text()).toContain(source)
    await back(await start())
    const data = await (await claim()).text()
    expect(data).toContain('Water')
    if (source === 'microsoft') expect(data).toContain('"index":"first"')
    expect(fetch.mock.calls.at(-1)![0]).toContain(source === 'google' ? 'pageToken=two' : '$expand=checklistItems')
  }
})

it('proves itself to Microsoft with a secret where the app there has one, and sends none where it has not', async () => {
  vi.stubEnv('MICROSOFT_CLIENT_ID', 'fake')
  for (const secret of ['', 'hush']) {
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', secret)
    const { start, back, claim, fetch } = setup('microsoft')
    await back(await start())
    expect(await (await claim()).text()).toContain('Water')
    const asked = new URLSearchParams(String(fetch.mock.calls.find(([url]) => String(url).endsWith('/token'))![1]!.body))
    expect([asked.get('client_id'), asked.get('client_secret'), !!asked.get('code_verifier')]).toEqual(['fake', secret || null, true])
  }
})

it('revokes even when a provider sends too much and gives the app a plain error', async () => {
  const { start, back, claim, fetch } = setup('todoist', true)
  await back(await start())
  expect(fetch.mock.calls.at(-1)![0]).toMatch(/revoke$/)
  expect(await (await claim()).text()).toContain('could not be read')
})

it.each(['app', '1024', '65535'])('requires the code returned to the signing device for %s', async (target) => {
  const { start, back, claim } = setup()
  const r = await back(await start(target))
  const url = new URL(r.headers.get('location')!)
  const code = url.searchParams.get('code')!
  expect(code).toMatch(/^[\w-]{43}$/)
  expect(url.href).toBe((target === 'app' ? 'mayorly://movein' : `http://127.0.0.1:${target}/movein`) + '?code=' + code)
  expect((await claim()).status).toBe(202)
  expect((await claim(verifier, 'wrong')).status).toBe(202)
  expect((await claim('z'.repeat(43), code)).status).toBe(202)
  expect(await (await claim(verifier, code)).text()).toContain('Water the plants')
  expect((await claim(verifier, code)).status).toBe(202)
})

it('requires the starting browser at callback and claim, even with the verifier', async () => {
  const { start, back, claim, jar } = setup()
  const p = await start()
  const original = jar()
  expect((await back(p, 'code=ok', '')).status).toBe(400)
  await back(p)
  expect((await claim(verifier, undefined, '')).status).toBe(202)
  await start()
  expect((await claim()).status).toBe(202)
  expect(await (await claim(verifier, undefined, original)).text()).toContain('Water')
})

it('accepts only an app, page or unprivileged port and reports errors without a code', async () => {
  const { app, start, back, claim, fetch } = setup()
  for (const target of ['', '1023', '65536', '3000/path', '001024', '5e3']) {
    expect((await app.request('/movein/todoist/start?c=' + digest(verifier) + '&back=' + target)).status).toBe(400)
  }
  fetch.mockRejectedValueOnce(Error())
  expect((await app.request('/movein/todoist/start?c=' + digest(verifier) + '&back=app')).status).toBe(503)
  expect(await (await claim()).text()).toContain('could not be read')
  await back(await start('3000'), 'error=access_denied')
  expect(await (await claim()).text()).toContain('cancelled')
})
