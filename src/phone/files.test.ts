import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The app's folder, and the page's own server that gives out what is in it. */
const disk = new Map<string, Uint8Array | string>()
const missing = () => Promise.reject(new Error('File does not exist'))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios', convertFileSrc: (uri: string) => uri.replace('file://', 'capacitor://localhost/_capacitor_file_') } }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' }, Encoding: { UTF8: 'utf8' },
  Filesystem: {
    mkdir: async () => {},
    readdir: async ({ path }: { path: string }) => ({ files: [...disk.keys()].filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/')).map((k) => ({ name: k.slice(path.length + 1), type: 'file', mtime: 0 })) }),
    writeFile: async ({ path, data, encoding }: { path: string; data: string; encoding?: string }) => void disk.set(path, encoding ? data : new Uint8Array(Buffer.from(data, 'base64'))),
    readFile: ({ path }: { path: string }) => (disk.has(path) ? Promise.resolve({ data: disk.get(path) }) : missing()),
    rename: async ({ from, to }: { from: string; to: string }) => { disk.set(to, disk.get(from)!); disk.delete(from) },
    deleteFile: async ({ path }: { path: string }) => void disk.delete(path),
    getUri: async ({ path }: { path: string }) => ({ uri: `file:///app/${path}` }),
  },
}))
vi.mock('./store', () => ({ act: vi.fn(), current: vi.fn() }))
vi.mock('./account', () => ({ sessionToken: () => null, onSessionToken: vi.fn() }))
vi.stubGlobal('__API_URL__', '')
vi.stubGlobal('navigator', { userAgent: 'iPhone', share: vi.fn(), canShare: vi.fn(() => true) })
vi.stubGlobal('FileReader', class {
  result = ''
  onload: (() => void) | null = null
  readAsDataURL(b: Blob) { void b.arrayBuffer().then((a) => { this.result = `data:application/octet-stream;base64,${Buffer.from(a).toString('base64')}`; this.onload?.() }) }
})
vi.stubGlobal('fetch', async (url: string) => {
  const b = disk.get(url.replace('capacitor://localhost/_capacitor_file_/app/', ''))
  return b instanceof Uint8Array ? new Response(b as Uint8Array<ArrayBuffer>) : new Response(null, { status: 404 })
})
const { asShared, phoneStore, share } = await import('./files')

const bytes = Uint8Array.from({ length: 300 }, (_, i) => i % 256)
const id = createHash('sha256').update(bytes).digest('hex')

describe('the files folder on the phone', () => {
  beforeEach(() => disk.clear())

  it('has every byte as it was, whole or not at all', async () => {
    expect([await phoneStore.list(), await phoneStore.read(id)]).toEqual([[], null])
    await phoneStore.write(id, bytes)
    expect([...disk.keys()]).toEqual([`mayorly/files/${id}`])
    expect(await phoneStore.read(id)).toEqual(bytes)
    // What was cut short lies there under another name and is no file.
    disk.set(`mayorly/files/.${'a'.repeat(64)}.tmp`, bytes)
    expect(await phoneStore.list()).toEqual([id])
    await phoneStore.remove(id)
    expect(await phoneStore.read(id)).toBeNull()
  })

  it('is asked for nothing that is not one of its ids', async () => {
    disk.set('mayorly/state.json', '{}')
    expect(await phoneStore.read('../state.json')).toBeNull()
  })

  it('remembers since when one has been without a task', async () => {
    expect(await phoneStore.loadSince()).toEqual({})
    await phoneStore.saveSince({ [id]: 7 })
    expect(await phoneStore.loadSince()).toEqual({ [id]: 7 })
  })
})

describe('handing one on', () => {
  it('goes under a name any app can keep, and thinking better of it is no error', async () => {
    const f = asShared('a/b: fern.png', 'image/png', bytes)
    expect([f.name, f.type, f.size]).toEqual(['a b fern.png', 'image/png', 300])
    expect(await share(f)).toBe(true)
    vi.mocked(navigator.share).mockRejectedValueOnce(Object.assign(new Error('x'), { name: 'AbortError' }))
    expect(await share(f)).toBe(false)
    vi.mocked(navigator.share).mockRejectedValueOnce(new Error('no'))
    await expect(share(f)).rejects.toThrow('no')
  })
})
