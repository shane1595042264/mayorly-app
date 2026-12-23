import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What the phone keeps on its disk: the state, and after it the mark of what the sync last matched, which
// must never speak of a state that is not there.

const disk = vi.hoisted(() => ({ files: {} as Record<string, unknown>, wrote: [] as string[], slow: 0, broken: '' }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./google', () => ({ googleIdToken: async () => '' }))
vi.mock('./apple', () => ({ appleCredential: async () => ({}) }))
vi.mock('./platform', () => ({
  deviceName: 'Phone', platformName: 'ios', native: false, API_URL: 'http://api.test', hash: (x: string) => String(x.length),
  readJson: async (name: string) => disk.files[name] ?? null,
  removeFile: async (name: string) => void delete disk.files[name],
  writeJson: async (name: string, value: unknown) => {
    const text = JSON.stringify(value)
    if (disk.slow) await new Promise((r) => setTimeout(r, disk.slow))
    if (disk.broken === name) throw new Error('disk full')
    disk.files[name] = JSON.parse(text)
    disk.wrote.push(name)
  },
}))

import { startAccount } from './account'
import { MARK, PhoneEngine } from './engine'

const lines = () => (disk.files['state.json'] as { entries: { title: string }[] } | undefined)?.entries.map((e) => e.title)

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 15) })
  vi.stubGlobal('location', { search: '' })
  Object.assign(disk, { files: {}, wrote: [], slow: 0, broken: '' })
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the phone\'s save', () => {
  it('is written before the mark that speaks of it, one write after another', async () => {
    const engine = await PhoneEngine.boot()
    disk.wrote = []
    disk.slow = 50
    engine.act({ type: 'entry/capture', text: 'the report' })
    const first = engine.keep({ revision: 1 })
    engine.act({ type: 'entry/capture', text: 'the letter' })
    const second = engine.keep()
    await vi.advanceTimersByTimeAsync(60)
    expect([lines(), disk.files[MARK]]).toEqual([['the report', 'the letter'], undefined])
    await vi.advanceTimersByTimeAsync(200)
    await Promise.all([first, second])
    expect(disk.wrote).toEqual(['state.json', MARK, 'state.json'])
    expect(disk.files[MARK]).toEqual({ revision: 1 })
  })

  it('takes no mark when it could not be written itself, and goes on after', async () => {
    const engine = await PhoneEngine.boot()
    engine.act({ type: 'entry/capture', text: 'the report' })
    disk.broken = 'state.json'
    await expect(engine.keep({ revision: 2 })).rejects.toThrow('disk full')
    expect(disk.files[MARK]).toBeUndefined()
    disk.broken = ''
    await engine.keep({ revision: 3 })
    expect([lines(), disk.files[MARK]]).toEqual([['the report'], { revision: 3 }])
  })

  it('that is lost takes its mark with it: the server\'s copy is asked for whole', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(new URL(url).searchParams.get('have')!)
      return new Response(JSON.stringify({ revision: 9, unchanged: true }), { status: 200 })
    })
    const mark = { revision: 9, syncedAt: 1, hash: 'h', device: 'ios-1' }
    const session = { token: 't', user: { email: 'a@b.c', name: 'A', avatarUrl: null } }
    const kept = await PhoneEngine.boot()
    await kept.keep(mark)
    for (const [state, have] of [[disk.files['state.json'], '9'], [undefined, '0']] as const) {
      disk.files = { ...disk.files, 'state.json': state, [MARK]: mark, 'session.json': session }
      asked.length = 0
      await startAccount(await PhoneEngine.boot())
      await vi.advanceTimersByTimeAsync(3000)
      expect(asked[0]).toBe(have)
      vi.clearAllTimers()
    }
  })
})
