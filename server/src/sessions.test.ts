import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { issueToken, JWT_SECRET, userFromHeader } = await import('./auth.js')
const { hashOf } = await import('./addresses.js')
const { deviceOf, dropOldSessions } = await import('./sessions.js')
const { BASE, makeUser, signedIn: agentIn } = await import('./test/flow.js')

interface Listed { devices: { id: string; name: string | null; system: string | null; since: string; seen: string; here: boolean }[]; assistants: { id: string; name: string }[] }

const ask = (path: string, token: string, method = 'GET', device?: string) =>
  app.request(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(device ? { 'x-mayorly-device': device } : {}) } })
const listed = async (token: string) => (await (await ask('/auth/sessions', token)).json()) as Listed
/** A token as they were made before a session had an id. */
const old = (userId: string) => new SignJWT({ userId, v: 0 }).setProtectedHeader({ alg: 'HS256' }).setIssuer('mayorly-api').setIssuedAt().setExpirationTime('30d').sign(JWT_SECRET)

afterEach(() => void vi.restoreAllMocks())

describe('who is signed in', () => {
  it('is a list of the devices heard of, by the name each has, with the one that asks marked', async () => {
    const user = await makeUser()
    const [mac, phone] = [await issueToken(user, 0), await issueToken(user, 0)]
    await ask('/sync/state', mac, 'GET', 'darwin;Kitchen%20Mac')
    await ask('/sync/state', phone, 'GET', 'ios;iPhone')
    // A request of the app's that says nothing of the device leaves what is known.
    await ask('/auth/me', phone)
    const { devices, assistants } = await listed(mac)
    expect(devices.map((d) => [d.name, d.system, d.here]).sort()).toEqual([['Kitchen Mac', 'mac', true], ['iPhone', 'ios', false]])
    expect(assistants).toEqual([])
    // Nobody else's are on it.
    expect((await listed(await issueToken(await makeUser(), 0))).devices).toMatchObject([{ here: true, name: null, system: null }])
  })

  it('ends one of them, and no other', async () => {
    const user = await makeUser()
    const [mac, phone] = [await issueToken(user, 0), await issueToken(user, 0)]
    await ask('/auth/me', phone, 'GET', 'ios')
    const id = (await listed(mac)).devices.find((d) => !d.here)!.id
    // Somebody else cannot, and neither can a made-up id.
    const other = await issueToken(await makeUser(), 0)
    expect((await ask(`/auth/sessions/${id}`, other, 'DELETE')).status).toBe(404)
    expect((await ask(`/auth/sessions/${randomUUID()}`, mac, 'DELETE')).status).toBe(404)
    expect((await ask('/auth/sessions/nothing', mac, 'DELETE')).status).toBe(404)
    expect((await ask('/auth/me', phone)).status).toBe(200)
    expect((await ask(`/auth/sessions/${id}`, mac, 'DELETE')).status).toBe(200)
    expect((await ask('/auth/me', phone)).status).toBe(401)
    expect(await userFromHeader(`Bearer ${phone}`)).toBeNull()
    expect((await ask('/auth/me', mac)).status).toBe(200)
    expect((await listed(mac)).devices).toHaveLength(1)
  })

  it('keeps a session its id as its token is renewed, so ending it ends the renewed one', async () => {
    const user = await makeUser()
    const first = await issueToken(user, 0)
    const { token } = (await (await ask('/auth/refresh', first, 'POST')).json()) as { token: string }
    expect((await listed(token)).devices).toHaveLength(1)
    expect((await ask('/auth/signout', first, 'POST')).status).toBe(200)
    expect((await ask('/auth/me', token)).status).toBe(401)
  })

  it('goes on taking a token from before, which gets an id as it is renewed', async () => {
    const user = await makeUser()
    const before = await old(user)
    expect((await ask('/auth/me', before)).status).toBe(200)
    expect((await listed(before)).devices).toEqual([])
    expect((await ask('/auth/signout', before, 'POST')).status).toBe(200)
    const { token } = (await (await ask('/auth/refresh', before, 'POST')).json()) as { token: string }
    expect((await listed(token)).devices).toMatchObject([{ here: true }])
  })

  it('signs nobody out whose row is missing, as after a backup is put back', async () => {
    const user = await makeUser()
    const token = await issueToken(user, 0)
    await ask('/auth/me', token)
    await pool.query('DELETE FROM sessions WHERE user_id = $1', [user])
    expect((await ask('/auth/me', token)).status).toBe(200)
    expect((await listed(token)).devices).toHaveLength(1)
  })

  it('refuses nothing because it could not write one down, and says 503 when it cannot look', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = await makeUser()
    const query = pool.query.bind(pool)
    const fails = (what: string) => vi.spyOn(pool, 'query').mockImplementation(((sql: string, args: unknown[]) => (sql.includes(what) ? Promise.reject(new Error('disk full')) : query(sql, args))) as typeof pool.query)
    const spy = fails('INSERT INTO sessions')
    expect((await ask('/auth/me', await issueToken(user, 0))).status).toBe(200)
    spy.mockRestore()
    fails('token_version')
    expect((await ask('/auth/me', await issueToken(user, 0))).status).toBe(503)
  })

  it('writes one down once an hour, and at once when the device goes by another name', async () => {
    const user = await makeUser()
    const token = await issueToken(user, 0)
    const wrote = vi.spyOn(pool, 'query')
    const writes = () => wrote.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO sessions')).length
    for (let i = 0; i < 3; i++) await ask('/auth/me', token, 'GET', 'darwin;Mac')
    expect(writes()).toBe(1)
    await ask('/auth/me', token, 'GET', 'darwin;Study%20Mac')
    await ask('/auth/me', token)
    expect(writes()).toBe(2)
    await pool.query(`UPDATE sessions SET seen_at = now() - interval '2 hours' WHERE user_id = $1`, [user])
    await ask('/auth/me', token)
    expect(writes()).toBe(3)
    expect((await listed(token)).devices).toMatchObject([{ name: 'Study Mac', system: 'mac' }])
  })

  it('has the assistants too, each of which can be let go of', async () => {
    const user = await makeUser()
    const token = await issueToken(user, 0)
    const agent = await agentIn(user)
    const { assistants } = await listed(token)
    expect(assistants).toMatchObject([{ name: 'Claude' }])
    const other = await issueToken(await makeUser(), 0)
    expect((await ask(`/auth/sessions/${assistants[0].id}`, other, 'DELETE')).status).toBe(404)
    expect((await ask(`/auth/sessions/${assistants[0].id}`, token, 'DELETE')).status).toBe(200)
    expect((await listed(token)).assistants).toEqual([])
    expect((await ask('/mcp', agent.access, 'POST')).status).toBe(401)
  })

  it('is empty but for the next sign-in after a sign out everywhere, and forgets who has not been there for a month', async () => {
    const user = await makeUser()
    const [mac, phone] = [await issueToken(user, 0), await issueToken(user, 0)]
    for (const t of [mac, phone]) await ask('/auth/me', t)
    await agentIn(user)
    // The calendar address is a way in too.
    const feed = ((await (await ask('/cal/feed', mac, 'POST')).json()) as { token: string }).token
    const others = await issueToken(await makeUser(), 0)
    const kept = ((await (await ask('/cal/feed', others, 'POST')).json()) as { token: string }).token
    await ask('/auth/signout-all', mac, 'POST')
    expect((await ask('/auth/me', phone)).status).toBe(401)
    const next = await issueToken(user, 1)
    expect(await (await ask('/cal/feed', next)).json()).toEqual({ token: null })
    expect((await pool.query('SELECT hash FROM feed_tokens WHERE hash = ANY($1)', [[hashOf(feed), hashOf(kept)]])).rows).toEqual([{ hash: hashOf(kept) }])
    expect(await listed(next)).toMatchObject({ devices: [{ here: true }], assistants: [] })
    await pool.query(`UPDATE sessions SET seen_at = now() - interval '32 days' WHERE user_id = $1`, [user])
    await dropOldSessions()
    expect((await pool.query('SELECT id FROM sessions WHERE user_id = $1', [user])).rows).toEqual([])
  })
})

describe('what a device says it is', () => {
  it('is read with care', () => {
    expect(deviceOf('darwin;K%C3%BCche%3B%20%E8%8A%B1')).toEqual({ system: 'mac', name: 'Küche; 花' })
    expect(deviceOf('android;Android')).toEqual({ system: 'android', name: 'Android' })
    expect(deviceOf('win32')).toEqual({ system: 'windows', name: null })
    expect(deviceOf(undefined)).toEqual({ system: null, name: null })
    // No letters nobody can see, nothing longer than a name, and half an emoji is no name.
    expect(deviceOf('toaster;a%00b%0Ac%E2%80%AE')).toEqual({ system: null, name: 'abc' })
    expect(deviceOf(`ios;${encodeURIComponent('🪴'.repeat(200))}`).name).toBe('🪴'.repeat(80))
    expect(deviceOf('ios;%ED%A0%BE')).toEqual({ system: 'ios', name: null })
  })
})
