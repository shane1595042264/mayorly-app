import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type FileRef, type MayorlyState } from '../core/index'
import { FILE_KEEP_MS, FILE_MAX } from './files'
import { FileSync, type FileStore } from './filesync'

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const bytes = (text: string) => new TextEncoder().encode(text)
const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms) }

/** The account's files, as the server has them. */
function server() {
  const w = { files: new Map<string, Uint8Array>(), down: false, route: true, room: 1_000_000, token: 'ann', asked: [] as string[], refuse: 0 }
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const [path, method] = [new URL(url).pathname, init.method ?? 'GET']
    w.asked.push(`${method} ${path.replace(/^(\/files\/.{0,0}).*(.{4})$/, '$1$2')}`)
    if (w.down) throw new TypeError('fetch failed')
    if (!w.route) return new Response('no', { status: 404 })
    if ((init.headers as Record<string, string>).Authorization !== `Bearer ${w.token}`) return new Response('{}', { status: 401 })
    if (w.refuse) return new Response('{}', { status: w.refuse })
    const id = path.split('/')[2]
    const has = [...w.files.values()].reduce((n, b) => n + b.length, 0)
    if (!id) return Response.json({ files: [...w.files].map(([id, b]) => ({ id, bytes: b.length })), bytes: has })
    if (method === 'GET') return w.files.has(id) ? new Response(w.files.get(id) as Uint8Array<ArrayBuffer>) : new Response('{}', { status: 404 })
    expect(init.body).toBeInstanceOf(File)
    const body = new Uint8Array(await (init.body as File).arrayBuffer())
    if (has + body.length > w.room) return Response.json({ full: true }, { status: 413 })
    w.files.set(id, body)
    return Response.json({ ok: true })
  })
  return w
}

function device(token: string | null = 'ann', disk = new Map<string, Uint8Array>()) {
  let since: Record<string, number> = {}
  const store: FileStore = {
    list: async () => [...disk.keys()], read: async (id) => disk.get(id) ?? null, write: async (id, b) => void disk.set(id, b), remove: async (id) => void disk.delete(id),
    loadSince: async () => since, saveSince: async (x) => { since = x },
  }
  let n = 0
  const run = (s: MayorlyState, a: Action) => reduce(s, a, { now: Date.now(), newId: () => `n${++n}`, random: () => 0, device: 'mac' }).state
  const d = {
    disk, token, ended: 0, changes: 0,
    s: run(emptyState(), { type: 'entry/add', title: 'ferns', ledgerId: null, estimateMin: null }),
    act: (a: Action) => { d.s = run(d.s, a); d.sync.look() },
    /** Put on the task, as the strip does it. */
    add: async (text: string, size?: number) => {
      const b = bytes(text)
      const id = await d.sync.keep(b)
      const file: FileRef = { id, name: `${text}.txt`, type: 'text/plain', size: size ?? b.length, at: 0 }
      d.act({ type: 'task/file-add', id: d.s.entries[0].id, file })
      return id
    },
    at: (id: string) => d.sync.stands([id])[id],
    sync: null as unknown as FileSync,
  }
  d.sync = new FileSync({ store, api: 'https://api.test', token: () => d.token, state: () => d.s, sha: async (b) => sha(b), expired: () => { d.ended++; d.token = null; d.sync.session() }, changed: () => void d.changes++ })
  return d
}

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('the bytes of a file', () => {
  it('go up by themselves once a task names them, and come down where the task is looked at', async () => {
    const w = server()
    const [mac, phone] = [device(), device()]
    const id = await mac.add('a picture')
    expect(mac.at(id)).toEqual({ here: true, there: false })
    // One that was here before is not said to be waiting while nobody has asked the account.
    expect(device('ann', new Map([[id, bytes('a picture')]])).at(id)).toEqual({ here: false, there: null })
    await flush(1_500)
    expect([...w.files.keys()]).toEqual([id])
    expect(mac.at(id)).toEqual({ here: true, there: true })
    expect(w.asked).toEqual(['GET /files', `PUT /files/${id.slice(-4)}`])
    // One nobody put on a task stays where it is.
    await mac.sync.keep(bytes('left out'))
    await flush(5_000)
    expect(w.files.size).toBe(1)

    phone.s = mac.s
    const [a, b] = await Promise.all([phone.sync.read(id), phone.sync.read(id)])
    expect([new TextDecoder().decode(a), b]).toEqual(['a picture', a])
    expect(w.asked.filter((x) => x.startsWith('GET /files/'))).toHaveLength(1)
    expect(phone.disk.has(id)).toBe(true)
    w.down = true
    expect(new TextDecoder().decode(await phone.sync.read(id))).toBe('a picture')
  })

  it('wait where there is no network, and go when there is; Try again is at once', async () => {
    const w = server()
    w.down = true
    const mac = device()
    const id = await mac.add('one')
    await flush(1_500)
    expect(w.files.size).toBe(0)
    w.down = false
    await flush(29_000)
    expect(w.files.size).toBe(0)
    await flush(2_000)
    expect(w.files.has(id)).toBe(true)
    w.down = true
    const two = await mac.add('two')
    await flush(1_500)
    w.down = false
    mac.sync.hurry()
    await flush(1)
    expect(w.files.has(two)).toBe(true)
    await expect(device().sync.read('f'.repeat(64))).rejects.toThrow('once the device it was added on has sent it')
    w.down = true
    await expect(device().sync.read(id)).rejects.toThrow('when you are online')
  })

  it('stay here with nobody signed in, and go at the sign-in; a session that ended is said once', async () => {
    const w = server()
    const mac = device(null)
    const id = await mac.add('mine')
    await flush(60_000)
    expect(w.asked).toEqual([])
    await expect(mac.sync.read('e'.repeat(64))).rejects.toThrow('Sign in')
    mac.token = 'ann'
    mac.sync.session()
    await flush(1_500)
    expect(w.files.has(id)).toBe(true)
    w.token = 'other'
    await mac.add('later')
    await flush(1_500)
    expect(mac.ended).toBe(1)
    await flush(60_000)
    expect(mac.ended).toBe(1)
  })

  it('of one that is too big, or that the account has no room for, stay here and say so', async () => {
    const w = server()
    w.room = 6
    const mac = device()
    const big = await mac.add('huge', FILE_MAX + 1)
    const a = await mac.add('12345')
    await flush(1_500)
    const b = await mac.add('6789')
    await flush(1_500)
    expect([...w.files.keys()]).toEqual([a])
    expect([mac.at(big), mac.at(b)]).toEqual([{ here: true, there: false, stays: 'big' }, { here: true, there: false, stays: 'full' }])
    const asked = w.asked.length
    mac.act({ type: 'entry/add', title: 'x', ledgerId: null, estimateMin: null })
    await flush(5_000)
    expect(w.asked).toHaveLength(asked)
    // Room was made meanwhile: known when the account is looked at again.
    w.room = 100
    await flush(6 * 3_600_000)
    mac.sync.look()
    await flush(1_500)
    expect(w.files.has(b)).toBe(true)
  })

  it('that are broken here or on the way are never taken for the file', async () => {
    const w = server()
    const mac = device()
    const id = await mac.add('whole')
    mac.disk.set(id, bytes('half'))
    await flush(1_500)
    expect([w.files.size, mac.disk.has(id)]).toEqual([0, false])
    w.files.set(id, bytes('something else'))
    await expect(mac.sync.read(id)).rejects.toThrow('not the file it should be')
    expect(mac.disk.has(id)).toBe(false)
    w.files.set(id, bytes('whole'))
    expect(new TextDecoder().decode(await mac.sync.read(id))).toBe('whole')
  })

  it('wait an hour for a server that does not know of files', async () => {
    const w = server()
    w.route = false
    const mac = device()
    const id = await mac.add('one')
    await flush(1_500)
    w.route = true
    await flush(30 * 60_000)
    expect(w.files.size).toBe(0)
    await flush(31 * 60_000)
    expect(w.files.has(id)).toBe(true)
  })

  it('go from this device a month after the last task that named them', async () => {
    server()
    const mac = device()
    const id = await mac.add('one')
    mac.act({ type: 'task/file-remove', id: mac.s.entries[0].id, fileId: id })
    expect(await mac.sync.tidy()).toBe(0)
    await flush(FILE_KEEP_MS - 1000)
    expect(await mac.sync.tidy()).toBe(0)
    await flush(1000)
    expect([await mac.sync.tidy(), mac.disk.size, mac.at(id).here]).toEqual([1, 0, false])
  })
})
