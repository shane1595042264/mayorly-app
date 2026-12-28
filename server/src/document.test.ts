import { randomBytes, randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { gunzipSync, gzipSync } from 'node:zlib'
import { serve } from '@hono/node-server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { inTurn, STATE_LIMIT, TAKES, unpack } = await import('./document.js')
const { pool } = await import('./db.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { AccountFull, writeNext } = await import('./write.js')
const { emptyState, reduce } = await import('./connector/core.js')
const { SyncClient } = await import('../../src/shared/sync-client')
type Action = Parameters<typeof reduce>[1]

const MB = 1024 * 1024

async function account() {
  const user = await makeUser()
  const auth = { Authorization: `Bearer ${await issueToken(user, 0)}` }
  const at = `${BASE}/sync/state`
  return {
    user,
    get: (have?: number | string, headers: Record<string, string> = {}) => app.request(have === undefined ? at : `${at}?have=${have}`, { headers: { ...auth, ...headers } }),
    put: (body: unknown, headers: Record<string, string> = {}) =>
      app.request(at, { method: 'PUT', headers: { ...auth, 'content-type': 'application/json', ...headers }, body: body instanceof Uint8Array ? new Uint8Array(body) : typeof body === 'string' ? body : JSON.stringify(body) }),
    push: (baseRevision: number, state: unknown) => app.request(at, { method: 'PUT', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ baseRevision, state, device: 'mac-1' }) }),
  }
}
const json = async (res: Response) => (await res.json()) as Record<string, any>
const gz = (body: unknown) => gzipSync(JSON.stringify(body))
const SMALL = { schema: 3, entries: [{ title: 'water the ferns' }] }
/** A document about so long, of words that do not pack to nothing. */
const long = (bytes: number) => ({ schema: 3, notes: randomBytes(Math.ceil(bytes / 2)).toString('hex') })

describe('GET /sync/state', () => {
  it('says how large the account is, how large it may be, and that it reads gzip', async () => {
    const a = await account()
    expect(await json(await a.get())).toEqual({ revision: 0, state: null, updatedAt: null, device: null, takes: TAKES })
    await a.push(0, SMALL)
    expect(await json(await a.get())).toMatchObject({ revision: 1, state: SMALL, device: 'mac-1', bytes: JSON.stringify(SMALL).length, takes: { gzip: true, bytes: 32 * MB } })
  })

  it('does not even read the document for a device that has it', async () => {
    const a = await account()
    await a.push(0, SMALL)
    const asked = vi.spyOn(pool, 'query')
    const same = await json(await a.get(1))
    expect(same).toMatchObject({ revision: 1, unchanged: true, takes: TAKES })
    expect(same).not.toHaveProperty('state')
    expect(asked).toHaveBeenCalled()
    asked.mockRestore()
    for (const have of ['0', '-1', 'dishes', '2', '1.5', '9'.repeat(40)]) expect((await json(await a.get(have))).state).toEqual(SMALL)
  })

  it('packs a long one for whoever reads gzip, and nobody else', async () => {
    const a = await account()
    const doc = long(100_000)
    await a.push(0, doc)
    const packed = await a.get(undefined, { 'accept-encoding': 'gzip, deflate, br' })
    expect(packed.headers.get('content-encoding')).toBe('gzip')
    expect(packed.headers.get('vary')).toBe('Accept-Encoding')
    const bytes = Buffer.from(await packed.arrayBuffer())
    expect(bytes.length).toBeLessThan(70_000)
    expect(JSON.parse(gunzipSync(bytes).toString())).toMatchObject({ revision: 1, state: doc })
    for (const accept of [undefined, 'br', 'gzip;q=0, br', 'identity']) {
      const plain = await a.get(undefined, accept ? { 'accept-encoding': accept } : {})
      expect(plain.headers.get('content-encoding')).toBeNull()
      expect((await json(plain)).state).toEqual(doc)
    }
    // A short answer goes as it is.
    expect((await a.get(1, { 'accept-encoding': 'gzip' })).headers.get('content-encoding')).toBeNull()
  })
})

describe('PUT /sync/state', () => {
  it('takes a packed one as it takes a plain one', async () => {
    const a = await account()
    const doc = { schema: 3, title: '洗碗 🪴', more: 'x'.repeat(200_000) }
    const res = await a.put(gz({ baseRevision: 0, state: doc, device: 'mac-1' }), { 'content-encoding': 'gzip' })
    expect(res.status).toBe(200)
    expect(await json(res)).toMatchObject({ revision: 1, bytes: Buffer.byteLength(JSON.stringify(doc)), takes: TAKES })
    expect((await json(await a.get())).state).toEqual(doc)
  })

  it('answers one that came too late with what won, packed when asked', async () => {
    const a = await account()
    const doc = long(60_000)
    await a.push(0, doc)
    const res = await a.put(gz({ baseRevision: 0, state: SMALL }), { 'content-encoding': 'gzip', 'accept-encoding': 'gzip' })
    expect(res.status).toBe(409)
    expect(JSON.parse(gunzipSync(Buffer.from(await res.arrayBuffer())).toString())).toMatchObject({ error: 'stale', revision: 1, state: doc, device: 'mac-1', takes: TAKES })
    expect(await json(await a.push(1, { ...SMALL, schema: 2 }))).toMatchObject({ error: 'older-schema', revision: 1, state: doc })
  })

  it('says what is wrong with one it cannot read', async () => {
    const a = await account()
    expect((await a.put('{"baseRevision":0', { 'content-encoding': 'gzip' })).status).toBe(400)
    expect((await a.put(gz({ baseRevision: 0, state: SMALL }), { 'content-encoding': 'br' })).status).toBe(415)
    // What an older server makes of a packed one: no JSON.
    expect((await a.put(gz({ baseRevision: 0, state: SMALL }))).status).toBe(400)
    expect((await a.put({ baseRevision: 0 })).status).toBe(400)
    expect((await json(await a.get())).revision).toBe(0)
  })

  it('counts the limit after unpacking, and says it', async () => {
    const a = await account()
    // Past the old limit of 8 MB, and well under this one.
    expect((await a.put(gz({ baseRevision: 0, state: { schema: 3, notes: 'x'.repeat(12 * MB) } }), { 'content-encoding': 'gzip' })).status).toBe(200)
    const over = { baseRevision: 1, state: { schema: 3, notes: 'x'.repeat(STATE_LIMIT) } }
    const packed = gz(over)
    expect(packed.length).toBeLessThan(MB)
    for (const res of [await a.put(packed, { 'content-encoding': 'gzip' }), await a.put(over)]) {
      expect(res.status).toBe(413)
      expect(await json(res)).toEqual({ error: 'too-large', takes: { gzip: true, bytes: STATE_LIMIT } })
    }
    expect((await json(await a.get(1))).revision).toBe(1)
  })

  it('takes a minute\'s worth of writes from an account, and says when to come back with more', async () => {
    const [a, b] = [await account(), await account()]
    const codes: number[] = []
    for (let i = 0; i < 61; i++) codes.push((await a.push(i, SMALL)).status)
    expect(codes.filter((x) => x === 200)).toHaveLength(60)
    const res = await a.put(gz({ baseRevision: 60, state: SMALL }), { 'content-encoding': 'gzip' })
    expect(res.status).toBe(429)
    const wait = Number(res.headers.get('retry-after'))
    expect(wait).toBeGreaterThan(0)
    expect(wait).toBeLessThanOrEqual(60)
    expect(await json(res)).toMatchObject({ error: expect.stringContaining('Try again'), takes: TAKES })
    // It may still read, and nobody else is kept waiting for it.
    expect((await json(await a.get())).revision).toBe(60)
    expect((await b.push(0, SMALL)).status).toBe(200)
    vi.useFakeTimers({ now: Date.now() + wait * 1000 + 1_000, toFake: ['Date'] })
    expect((await a.push(60, SMALL)).status).toBe(200)
    vi.useRealTimers()
  })

  it('stops unpacking at the limit, whatever would have come of it', async () => {
    const bomb = gzipSync(Buffer.alloc(200 * MB))
    expect(bomb.length).toBeLessThan(MB)
    const before = process.memoryUsage().arrayBuffers
    await expect(unpack(bomb, MB)).rejects.toMatchObject({ code: 'ERR_BUFFER_TOO_LARGE' })
    expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(20 * MB)
  })

  it('reads four at a time, and every one in the end', async () => {
    let [now, most] = [0, 0]
    const done = await Promise.allSettled(Array.from({ length: 11 }, (_, i) => inTurn(async () => {
      most = Math.max(most, ++now)
      await new Promise((r) => setTimeout(r, 2))
      now--
      if (i % 3 === 0) throw new Error('this one failed')
      return i
    })))
    expect([most, now]).toEqual([4, 0])
    expect(done.filter((d) => d.status === 'fulfilled')).toHaveLength(7)
    expect(await inTurn(async () => 'free again')).toBe('free again')
  })
})

describe('a write made here', () => {
  const near = STATE_LIMIT - 100_000
  const fill = async (user: string, length: number) =>
    void (await writeNext(user, 'test', () => ({ doc: { schema: 3, notes: 'x'.repeat(length) }, result: null })).catch(async () => {
      await pool.query(`INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2) ON CONFLICT (user_id) DO UPDATE SET revision = states.revision + 1, state = EXCLUDED.state, bytes = NULL`, [user, JSON.stringify({ schema: 3, notes: 'x'.repeat(length) })])
    }))

  it('carries no account past the limit, nor so near it that a device can say nothing more', async () => {
    const a = await account()
    await fill(a.user, near)
    const before = (await json(await a.get(1))).revision
    const refused = writeNext(a.user, 'connector:Claude', (raw) => ({ doc: { ...(raw as object), entry: 'call the dentist' }, result: 'done' }))
    await expect(refused).rejects.toBeInstanceOf(AccountFull)
    await expect(refused).rejects.toThrow(/This account is full: it is 31\.9 MB and Mayorly's server takes 32 MB\. Nothing was changed\./)
    expect((await json(await a.get(1))).revision).toBe(before)
    // What only makes it shorter is the way out, and goes through while it is still over.
    expect(await writeNext(a.user, 'connector:Claude', () => ({ doc: { schema: 3, notes: 'x'.repeat(near - 1_000) }, result: 'emptied' }))).toBe('emptied')
    expect(await writeNext(a.user, 'connector:Claude', () => ({ doc: null, result: 'read' }))).toBe('read')
  })
})

describe('a device and the server, over a real connection', () => {
  it('pack a long document both ways, and it arrives as it was', async () => {
    const user = await makeUser()
    const token = await issueToken(user, 0)
    const seen: { how: string; packed: string | null; bytes: number; answered: string | null }[] = []
    const server = serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: async (r: Request) => {
        const bytes = r.method === 'PUT' ? (await r.clone().arrayBuffer()).byteLength : 0
        const res = await app.fetch(r)
        seen.push({ how: r.method, packed: r.headers.get('content-encoding'), bytes, answered: res.headers.get('content-encoding') })
        return res
      },
    }) as Server
    await vi.waitFor(() => expect(server.address()).toBeTruthy())
    const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`
    const device = (id: string) => {
      const d = { state: emptyState(), deviceId: id, dispatch: (a: Action) => void (d.state = reduce(d.state, a, { now: Date.now(), newId: randomUUID, random: () => 0.5, device: id }).state), snapshot() {}, on: () => () => {} }
      const sync = new SyncClient(d, at, { hash: (t) => t, loadMark: () => null, saveMark: () => {}, newDevice: () => `${id}-sync` }, () => {})
      return Object.assign(d, { sync })
    }
    const [mac, phone] = [device('mac-1'), device('phone-1')]
    try {
      for (let i = 0; i < 80; i++) {
        mac.dispatch({ type: 'entry/capture', text: `洗碗 🪴 ${i}` })
        mac.dispatch({ type: 'entry/note', id: mac.state.entries[i].id, text: randomBytes(700).toString('hex') })
      }
      mac.sync.setSession(token)
      await vi.waitFor(() => expect(mac.sync.current()).toMatchObject({ phase: 'idle', revision: 1 }), { timeout: 5_000 })
      phone.sync.setSession(token)
      await vi.waitFor(() => expect(phone.sync.current()).toMatchObject({ phase: 'idle', revision: 1 }), { timeout: 5_000 })
      expect(phone.state.entries).toEqual(mac.state.entries)
      const [first, push, pull] = seen
      expect([first.how, push.how, pull.how]).toEqual(['GET', 'PUT', 'GET'])
      expect([push.packed, pull.answered]).toEqual(['gzip', 'gzip'])
      const { bytes, limit } = mac.sync.current()
      expect(limit).toBe(STATE_LIMIT)
      expect(bytes).toBeGreaterThan(110_000)
      expect(push.bytes).toBeLessThan(bytes! * 0.7)
      // The one that only took it knows its size as well.
      expect(phone.sync.current().bytes).toBeGreaterThan(110_000)
    } finally {
      for (const d of [mac, phone]) d.sync.setSession(null)
      server.close()
      server.closeAllConnections()
    }
  })
})
