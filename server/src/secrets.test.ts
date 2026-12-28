import { afterEach, describe, expect, it, vi } from 'vitest'
import { SignJWT } from 'jose'

vi.mock('./db.js', () => import('./test/db.js'))

const { pool } = await import('./db.js')
const { app } = await import('./app.js')
const { box, checkSecrets, readSigned, secretsOf } = await import('./secrets.js')
const { hashOf, kept, sealAddresses } = await import('./addresses.js')
const { sealAnew } = await import('./reseal.js')
const { escrow } = await import('./escrow.js')
const { issueToken } = await import('./auth.js')
const { BASE, makeUser } = await import('./test/flow.js')

// The server's secrets: each its own where it has one, changed one at a time with nothing lost (secrets.ts).

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const A = 'a-secret-as-it-was-a-secret-as-it-was-1'
const B = 'another-one-for-what-is-kept-sealed-22'
const C = 'the-one-after-that-the-one-after-that-3'
const session = (secret: string) => new SignJWT({ userId: 'x' }).setProtectedHeader({ alg: 'HS256' }).setIssuer('t').setExpirationTime('1h').sign(new TextEncoder().encode(secret))

describe('the secrets', () => {
  it('are one while only that one is set, as they always were', () => {
    for (const name of ['JWT_SECRET', 'ESCROW_SECRET', 'SEAL_SECRET', 'FLOW_SECRET', 'PUSH_SECRET'] as const) expect(secretsOf(name, { JWT_SECRET: A })).toEqual([A])
    // An empty one is none.
    expect(secretsOf('ESCROW_SECRET', { JWT_SECRET: A, ESCROW_SECRET: '' })).toEqual([A])
  })

  it('open what the one before sealed, and seal under the new one', () => {
    const before = box('ESCROW_SECRET', 'x', { JWT_SECRET: A })
    const blob = before.seal('the ferns')
    // It gets a value of its own: what was under the sessions' secret is still read.
    const own = box('ESCROW_SECRET', 'x', { JWT_SECRET: A, ESCROW_SECRET: B })
    expect(own.open(blob)).toBe('the ferns')
    expect(before.open(own.seal('the dishes'))).toBeNull()
    const again = own.anew(blob)!
    expect([own.open(again), own.anew(again), before.open(again)]).toEqual(['the ferns', null, null])
    // Changed once more, by way of _OLD; without it nothing opens.
    expect(box('ESCROW_SECRET', 'x', { JWT_SECRET: A, ESCROW_SECRET: C, ESCROW_SECRET_OLD: B }).open(again)).toBe('the ferns')
    expect(box('ESCROW_SECRET', 'x', { JWT_SECRET: A, ESCROW_SECRET: C }).open(again)).toBeNull()
    // The sessions' own changed under one that has none.
    expect(box('ESCROW_SECRET', 'x', { JWT_SECRET: C, JWT_SECRET_OLD: A }).open(blob)).toBe('the ferns')
    expect(box('SEAL_SECRET', 'x', { JWT_SECRET: A }).open('nothing of ours')).toBeNull()
  })

  it('take a session of the one before while that is there, and no other of theirs', async () => {
    const keys = (env: Record<string, string>) => secretsOf('JWT_SECRET', env).map((x) => new TextEncoder().encode(x))
    const token = await session(A)
    expect((await readSigned(token, keys({ JWT_SECRET: C, JWT_SECRET_OLD: A }), { issuer: 't' })).userId).toBe('x')
    await expect(readSigned(token, keys({ JWT_SECRET: C }), { issuer: 't' })).rejects.toThrow()
    // The vaults' secret signs nobody in.
    await expect(readSigned(await session(B), keys({ JWT_SECRET: A, ESCROW_SECRET: B, ESCROW_SECRET_OLD: C }), { issuer: 't' })).rejects.toThrow()
    // Nor does one that has run out, whichever signed it.
    const late = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setIssuer('t').setExpirationTime(1).sign(new TextEncoder().encode(C))
    await expect(readSigned(late, keys({ JWT_SECRET: C, JWT_SECRET_OLD: A }), { issuer: 't' })).rejects.toThrow('exp')
  })

  it('keep the server from starting without the first, and only say so of another that is short', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(() => checkSecrets({ NODE_ENV: 'production', JWT_SECRET: 'short' })).toThrow('JWT_SECRET')
    checkSecrets({ NODE_ENV: 'production', JWT_SECRET: A, ESCROW_SECRET: 'short' })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).not.toContain(A)
    checkSecrets({})
  })
})

describe('what is sealed in the database', () => {
  const calendar = (token: string) => app.request(`${BASE}/cal/${token}.ics`, { headers: { 'x-real-ip': '203.0.113.9' } })
  const mine = async (user: string, path = '/cal/feed', method = 'GET') =>
    ((await (await app.request(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${await issueToken(user, 0)}` } })).json()) as { token: string | null }).token
  const row = async (user: string) => (await pool.query('SELECT token, hash, sealed FROM feed_tokens WHERE user_id = $1', [user])).rows[0] as { token: string | null; hash: string | null; sealed: string | null }
  const withPlan = async () => {
    const user = await makeUser()
    await pool.query('INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2)', [user, '{}'])
    return user
  }

  it('is a calendar address by its hash, never as it is, and shown again to whoever is signed in', async () => {
    const user = await withPlan()
    const token = (await mine(user, '/cal/feed', 'POST'))!
    expect((await calendar(token)).status).toBe(200)
    const kept = await row(user)
    expect(kept).toMatchObject({ token: null, hash: hashOf(token) })
    expect(JSON.stringify(kept)).not.toContain(token)
    expect([await mine(user), await mine(user, '/cal/feed', 'POST')]).toEqual([token, token])
    const next = (await mine(user, '/cal/feed/rotate', 'POST'))!
    expect(next).not.toBe(token)
    expect([(await calendar(token)).status, (await calendar(next)).status]).toEqual([404, 200])
    // Neither the hash nor the seal is an address.
    expect((await calendar(kept.hash!.slice(0, 32))).status).toBe(404)
  })

  it('keeps the address an account had from before, plain for one more day', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const user = await withPlan()
    const had = 'A'.repeat(32)
    await pool.query('INSERT INTO feed_tokens (user_id, token) VALUES ($1, $2)', [user, had])
    expect((await calendar(had)).status).toBe(200)
    await sealAddresses()
    expect(await row(user)).toMatchObject({ token: had, hash: hashOf(had) })
    expect([(await calendar(had)).status, await mine(user)]).toEqual([200, had])
    await pool.query("UPDATE feed_tokens SET sealed_at = now() - interval '25 hours' WHERE user_id = $1", [user])
    await sealAddresses()
    expect((await row(user)).token).toBeNull()
    expect([(await calendar(had)).status, await mine(user), await mine(user, '/cal/feed', 'POST')]).toEqual([200, had, had])
    // The older server was back for a while and made another: that one counts, and the one before it is over.
    const other = 'B'.repeat(32)
    await pool.query('UPDATE feed_tokens SET token = $2 WHERE user_id = $1', [user, other])
    await sealAddresses()
    expect([(await calendar(had)).status, (await calendar(other)).status, await mine(user)]).toEqual([404, 200, other])
  })

  it('is sealed again under a new secret, and says what no secret opens', async () => {
    const said: string[] = []
    vi.spyOn(console, 'log').mockImplementation((x) => void said.push(x))
    vi.spyOn(console, 'warn').mockImplementation((x) => void said.push(x))
    const [one, two] = [await makeUser(), await makeUser()]
    for (const u of [one, two]) await pool.query("INSERT INTO key_vaults (user_id, salt, kdf, check_blob) VALUES ($1, 's', '{}', 'c')", [u])
    await pool.query('INSERT INTO vault_escrow (user_id, blob) VALUES ($1, $2), ($3, $4)', [one, 'under the one before', two, 'under none'])
    vi.spyOn(escrow, 'anew').mockImplementation((b) => (b === 'under the one before' ? kept.seal('anew') : null))
    vi.spyOn(escrow, 'open').mockImplementation((b) => (b === 'under none' ? null : 'fine'))
    await sealAnew()
    const { rows } = await pool.query<{ user_id: string; blob: string }>('SELECT user_id, blob FROM vault_escrow WHERE user_id = ANY($1)', [[one, two]])
    expect(kept.open(rows.find((r) => r.user_id === one)!.blob)).toBe('anew')
    expect(rows.find((r) => r.user_id === two)!.blob).toBe('under none')
    expect(said).toEqual(['[secrets] key vaults sealed under the new secret: 1', '[secrets] key vaults no secret opens: 1'])
  })
})
