import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { pool } = await import('./db.js')
const { dropUnnamedFiles, filesTaken } = await import('./files.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { FileSync } = await import('../../src/shared/filesync')
const { ACCOUNT_MAX, FILE_MAX } = await import('../../src/shared/files')
const { emptyState } = await import('../../src/core/index')

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const some = (n: number) => new Uint8Array(randomBytes(n))

async function person() {
  const id = await makeUser()
  const token = await issueToken(id, 0)
  const call = (method: string, path: string, body?: Uint8Array) =>
    app.request(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' }, ...(body ? { body: body as Uint8Array<ArrayBuffer> } : {}) })
  const put = async (b: Uint8Array, as = sha(b)) => { const r = await call('PUT', `/files/${as}`, b); return { status: r.status, body: (await r.json()) as any } }
  /** The account's document, with these on a task and these in the trash. */
  const names = (on: Uint8Array[], trashed: Uint8Array[] = []) => {
    const task = (files: Uint8Array[]) => ({ id: 'a', title: 'ferns', files: files.map((b) => ({ id: sha(b), name: 'x', type: 'image/png', size: b.length, at: 0 })) })
    return pool.query(`INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2) ON CONFLICT (user_id) DO UPDATE SET state = EXCLUDED.state`, [id, JSON.stringify({ entries: [task(on)], trash: [task(trashed)] })])
  }
  const have = async () => ((await (await call('GET', '/files')).json()) as any).files.map((f: any) => f.id)
  return { id, token, call, put, names, have }
}

describe('the files on people\'s tasks', () => {
  it('come back to the byte, as something to save, to this account alone', async () => {
    const [a, b] = [await person(), await person()]
    const file = Uint8Array.from({ length: 256 }, (_, i) => i)
    expect((await a.put(file)).status).toBe(200)
    expect((await a.put(file)).status).toBe(200)
    const res = await a.call('GET', `/files/${sha(file)}`)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(file)
    expect([res.headers.get('content-type'), res.headers.get('content-disposition'), res.headers.get('x-content-type-options'), res.headers.get('cache-control')]).toEqual(['application/octet-stream', 'attachment', 'nosniff', 'private, no-store'])
    expect(await (await a.call('GET', '/files')).json()).toEqual({ files: [{ id: sha(file), bytes: 256 }], bytes: 256, most: ACCOUNT_MAX, mostOne: FILE_MAX })
    expect((await b.call('GET', `/files/${sha(file)}`)).status).toBe(404)
    expect(await b.have()).toEqual([])
    expect((await app.request(`${BASE}/files/${sha(file)}`)).status).toBe(401)
    expect((await app.request(`${BASE}/files/${sha(file)}`, { method: 'PUT', body: file })).status).toBe(401)
  })

  it('are what their name says, not empty and not too big', async () => {
    const a = await person()
    expect((await a.put(some(10), sha(some(10)))).status).toBe(400)
    expect((await a.put(some(10), 'mine.png')).status).toBe(400)
    expect((await a.put(new Uint8Array(0))).status).toBe(400)
    const big = await a.put(new Uint8Array(FILE_MAX + 1))
    expect([big.status, big.body.full, big.body.error]).toEqual([413, undefined, 'A file may have up to 10 MB.'])
    expect((await a.call('GET', '/files/..%2F..')).status).toBe(404)
    expect(await a.have()).toEqual([])
  })

  it('come to a hundred megabytes at most, and what was taken off its task makes room', async () => {
    const a = await person()
    const [on, off, more] = [some(50), some(60), some(70)]
    for (const b of [on, off]) await a.put(b)
    await a.names([on])
    // As large as they would have to be, without the bytes.
    await pool.query('UPDATE files SET bytes = $2 WHERE user_id = $1', [a.id, ACCOUNT_MAX / 2])
    const no = await a.put(more)
    expect([no.status, no.body]).toEqual([413, { error: 'The files of an account may come to 100 MB, and yours are 100 MB.', full: true, bytes: ACCOUNT_MAX, most: ACCOUNT_MAX }])
    // Put there a moment ago, it may only be ahead of the document that names it.
    expect(await a.have()).toEqual([sha(on), sha(off)])
    await pool.query("UPDATE files SET created_at = now() - interval '2 days' WHERE user_id = $1", [a.id])
    expect((await a.put(more)).status).toBe(200)
    expect(await a.have()).toEqual([sha(on), sha(more)])
  })

  it('go thirty days after the last task that named them, and with the account', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const [a, b] = [await person(), await person()]
    const [on, trashed, off, back] = [some(5), some(6), some(7), some(8)]
    for (const x of [on, trashed, off, back]) await a.put(x)
    await b.put(on)
    await b.names([on])
    await a.names([on], [trashed])
    await dropUnnamedFiles()
    expect(await a.have()).toHaveLength(4)
    await pool.query("UPDATE files SET unnamed_since = unnamed_since - interval '29 days' WHERE user_id = $1", [a.id])
    // Named again within that time, it starts over; still not named, it keeps its day.
    await a.names([on, back], [trashed])
    await dropUnnamedFiles()
    expect(await a.have()).toHaveLength(4)
    await pool.query("UPDATE files SET unnamed_since = unnamed_since - interval '2 days' WHERE user_id = $1", [a.id])
    await dropUnnamedFiles()
    expect(await a.have()).toEqual([sha(on), sha(trashed), sha(back)])
    expect(log.mock.calls.at(-1)?.[0]).toMatch(/^\[files\] \d+ files, .* of \d+ accounts$/)
    const before = (await filesTaken()).files
    await pool.query('DELETE FROM users WHERE id = $1', [a.id])
    expect((await filesTaken()).files).toBe(before - 3)
    expect(await b.have()).toEqual([sha(on)])
    // A device still signed in with that account puts nothing back.
    expect((await a.put(off)).status).toBe(401)
    log.mockRestore()
  })

  it('go from one device to another by the apps\' own loop', async () => {
    const a = await person()
    const device = () => {
      const disk = new Map<string, Uint8Array>()
      const file = some(3000)
      const s = { ...emptyState(), entries: [{ id: 'a', title: 'ferns', files: [{ id: sha(file), name: 'fern.png', type: 'image/png', size: file.length, at: 0 }] }] } as any
      const sync = new FileSync({
        store: { list: async () => [...disk.keys()], read: async (id) => disk.get(id) ?? null, write: async (id, b) => void disk.set(id, b), remove: async (id) => void disk.delete(id), loadSince: async () => ({}), saveSince: async () => {} },
        api: BASE, token: () => a.token, state: () => s, sha: async (b) => sha(b), changed: () => {},
      })
      return { file, sync }
    }
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => app.request(url, init))
    const [mac, phone] = [device(), device()]
    const id = await mac.sync.keep(mac.file)
    mac.sync.hurry()
    await vi.waitFor(async () => expect(await a.have()).toEqual([id]))
    expect(await phone.sync.read(id)).toEqual(mac.file)
    mac.sync.stop()
    vi.unstubAllGlobals()
  })
})
