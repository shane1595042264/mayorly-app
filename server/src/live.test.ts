import type { Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { serve } = await import('@hono/node-server')
const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { heldNow, hold, lastHeard, letGo, tell, WAIT_PER_USER } = await import('./live.js')
const { BASE, makeUser } = await import('./test/flow.js')

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** An account with a document at revision 1, and one of its devices' requests. */
async function account() {
  const user = await makeUser()
  await pool.query(`INSERT INTO states (user_id, revision, state, device) VALUES ($1, 1, $2, 'mac')`, [user, JSON.stringify({ schema: 1 })])
  const auth = { Authorization: `Bearer ${await issueToken(user, 0)}`, 'Content-Type': 'application/json' }
  return {
    user,
    wait: async (have: number, device: string) => app.request(`${BASE}/sync/wait?have=${have}&device=${device}`, { headers: auth }),
    put: (baseRevision: number, device: string) => app.request(`${BASE}/sync/state`, { method: 'PUT', headers: auth, body: JSON.stringify({ baseRevision, state: { schema: 1 }, device }) }),
    auth,
  }
}

/** The revision an answer names, or `waiting` when there is none within a moment. */
const answerOf = (res: Promise<Response>) => Promise.race([res.then(async (r) => ((await r.clone().json()) as { revision: number }).revision), pause(120).then(() => 'waiting' as const)])

afterEach(() => expect(heldNow()).toBe(0))

describe('a request held open for the next revision', () => {
  it('answers when another device writes, and never for the device\'s own write', async () => {
    const a = await account()
    const mac = a.wait(1, 'mac')
    const pc = a.wait(1, 'pc')
    expect(await answerOf(mac)).toBe('waiting')
    expect((await a.put(1, 'mac')).status).toBe(200)
    // The PC hears of the Mac's write; the Mac goes on waiting for somebody else's.
    expect(await answerOf(pc)).toBe(2)
    expect(await answerOf(mac)).toBe('waiting')
    await a.put(2, 'pc')
    expect(await answerOf(mac)).toBe(3)
  })

  it('answers at once when there is something newer already, so a write in between is never missed', async () => {
    const a = await account()
    await a.put(1, 'pc')
    expect(await answerOf(a.wait(1, 'mac'))).toBe(2)
  })

  it('says nothing to another account', async () => {
    const [a, b] = [await account(), await account()]
    const theirs = a.wait(1, 'mac')
    await b.put(1, 'pc')
    expect(await answerOf(theirs)).toBe('waiting')
    tell(a.user, 2, null)
    expect(await answerOf(theirs)).toBe(2)
  })

  it('waits when the device is ahead of the server, as after a database is put back from a copy', async () => {
    const a = await account()
    const ahead = a.wait(9, 'mac')
    expect(await answerOf(ahead)).toBe('waiting')
    tell(a.user, 10, null)
    expect(await answerOf(ahead)).toBe(10)
  })

  it('answers with nothing new after its time, holding no more than a few devices an account', async () => {
    const held = hold('someone', 'mac', { ms: 40 })!
    expect(await held.news).toBeNull()
    // Let go of twice, after another has come: that one is told all the same.
    const next = hold('someone', 'pc')!
    held.end()
    tell('someone', 4, 'mac')
    expect(await next.news).toBe(4)
    // One with no name hears of a write by nobody by name.
    const nameless = hold('someone', null)!
    tell('someone', 5, null)
    expect(await nameless.news).toBe(5)
    const many = Array.from({ length: WAIT_PER_USER + 1 }, (_, i) => hold('someone', `d${i}`)!)
    // One past the limit: the one that waited longest is let go, the rest wait on.
    expect(await many[0].news).toBeNull()
    expect(heldNow()).toBe(WAIT_PER_USER)
    tell('someone', 5, null)
    expect(await Promise.all(many.slice(1).map((h) => h.news))).toEqual(Array(WAIT_PER_USER).fill(5))
  })

  it('knows a computer is up while it asks, and when it was last heard from once it stops', async () => {
    vi.useFakeTimers()
    try {
      const t0 = Date.now()
      expect(lastHeard('someone', 'desk-1', t0)).toBeNull()
      const first = hold('someone', 'mac', { computer: 'desk-1' })!
      vi.setSystemTime(t0 + 30_000)
      expect(lastHeard('someone', 'desk-1', Date.now())?.at).toBe(t0 + 30_000)
      // Told of a write: that is our word, not the computer's, which may be asleep and never read it.
      tell('someone', 2, null)
      expect(await first.news).toBe(2)
      expect(lastHeard('someone', 'desk-1', t0 + 60_000)?.at).toBe(t0)
      // It asks again, and lets go: heard from then.
      vi.setSystemTime(t0 + 61_000)
      const second = hold('someone', 'mac', { computer: 'desk-1' })!
      vi.setSystemTime(t0 + 70_000)
      second.end()
      expect(lastHeard('someone', 'desk-1', t0 + 600_000)?.at).toBe(t0 + 70_000)
      // Answered already: letting go of it says nothing new.
      const third = hold('someone', 'mac', { computer: 'desk-1' })!
      tell('someone', 3, null)
      vi.setSystemTime(t0 + 500_000)
      third.end()
      expect(lastHeard('someone', 'desk-1', t0 + 600_000)?.at).toBe(t0 + 70_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('forgets those gone longest when there are very many, and none that is there', () => {
    const heard = (computer: string) => hold('someone', 'pc', { computer })!.end()
    const there = hold('someone else', 'mac', { computer: 'here-all-along' })!
    for (const id of ['long gone', 'back again']) heard(id)
    for (let i = 0; i < 10_000; i++) heard(`first-${i}`)
    heard('back again')
    for (let i = 0; i < 10_000; i++) heard(`then-${i}`)
    const known = ['here-all-along', 'long gone', 'back again', 'first-9999', 'then-9999'].map((id, i) => lastHeard(i ? 'someone' : 'someone else', id, Date.now()) !== null)
    expect(known).toEqual([true, false, true, true, true])
    there.end()
  })

  it('keeps how far a computer\'s clock is off, but for the time a request takes', () => {
    const now = Date.now()
    const ahead = (clock?: number) => {
      hold('someone', 'pc', { computer: 'desk-3', clock })!.end()
      return lastHeard('someone', 'desk-3', now)?.ahead
    }
    expect(ahead(now + 4 * 60_000)).toBeCloseTo(4 * 60_000, -2)
    expect(ahead(now - 4 * 60_000)).toBeCloseTo(-4 * 60_000, -2)
    expect(ahead(now - 900)).toBe(0)
    // An app from before it said, or nonsense.
    expect([ahead(undefined), ahead(NaN), ahead(Infinity)]).toEqual([0, 0, 0])
  })

  it('hears which desk a request is for', async () => {
    const a = await account()
    const asked = app.request(`${BASE}/sync/wait?have=1&device=mac&desk=desk-2&now=${Date.now() - 3_600_000}`, { headers: a.auth })
    await vi.waitFor(() => expect(lastHeard(a.user, 'desk-2', Date.now())?.ahead).toBeCloseTo(-3_600_000, -4))
    tell(a.user, 2, null)
    expect(await answerOf(Promise.resolve(asked))).toBe(2)
  })

  it('wants a session and a revision', async () => {
    const a = await account()
    expect((await app.request(`${BASE}/sync/wait?have=1`)).status).toBe(401)
    expect((await app.request(`${BASE}/sync/wait?device=mac`, { headers: a.auth })).status).toBe(400)
    expect((await app.request(`${BASE}/sync/wait?have=-1&device=mac`, { headers: a.auth })).status).toBe(400)
  })

  it('lets go of a device that went away, and of everyone when the server stops', async () => {
    const a = await account()
    const server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }) as Server
    await vi.waitFor(() => expect(server.address()).toBeTruthy())
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}/sync/wait?have=1&device=`
    const gone = new AbortController()
    const left = fetch(`${at}mac`, { headers: a.auth, signal: gone.signal }).catch(() => 'gone')
    const stays = fetch(`${at}pc`, { headers: a.auth })
    await vi.waitFor(() => expect(heldNow()).toBe(2))
    gone.abort()
    expect(await left).toBe('gone')
    await vi.waitFor(() => expect(heldNow()).toBe(1))
    // A deploy: the one still waiting is answered, so the server can close, and nobody new is held.
    server.close()
    letGo()
    expect(await answerOf(stays)).toBe(1)
    expect((await a.wait(1, 'mac')).status).toBe(503)
    server.closeAllConnections()
  })
})
