import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { firstRunState, type MayorlyState } from '@core/index'
import { Engine } from './engine'
import { copyKeeper } from './restore'
import { Store } from './store'

// The copies packed: which of them, that nothing is lost on the way, and that whoever reads one reads both kinds.

let dir = ''
const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 28, 15)
const make = (title: string): { lastBeat: null; state: MayorlyState } => {
  let n = 0
  const state = firstRunState(NOW - 9 * DAY, () => `id${++n}`)
  return { lastBeat: null, state: { ...state, entries: [{ id: title, ledgerId: null, title, estimateMin: null, createdAt: NOW - 9 * DAY, doneAt: null, tomatoes: 0, position: 0 } as unknown as MayorlyState['entries'][number]] } }
}
/** Copies of so many days, the last one of yesterday, as an app from before this left them. */
function copies(store: Store, days: string[]) {
  mkdirSync(store.backups, { recursive: true })
  days.forEach((title, i) => {
    const at = new Date(NOW - (days.length - i) * DAY)
    const file = join(store.backups, `mayorly-day-${at.toISOString().slice(0, 10)}.json`)
    writeFileSync(file, JSON.stringify(make(title)))
    utimesSync(file, at, at)
  })
}
const files = () => readdirSync(join(dir, 'backups')).sort()

describe('the copies packed', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    dir = mkdtempSync(join(tmpdir(), 'mayorly-pack-'))
    for (const m of ['error', 'warn', 'info', 'log'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('are the older ones: the newest two stay as an app from before looks for them, and the order is by when they were made', async () => {
    const store = new Store(dir)
    copies(store, ['dishes', 'ferns', 'dentist', 'stamps'])
    const before = store.list()
    const was = readFileSync(join(store.backups, before[3]), 'utf8')
    expect(await store.pack()).toBe(2)
    expect(store.list()).toEqual([before[0], before[1], `${before[2]}.gz`, `${before[3]}.gz`])
    expect(files().filter((n) => n.endsWith('.json'))).toEqual([before[1], before[0]])
    expect(gunzipSync(readFileSync(join(store.backups, `${before[3]}.gz`))).toString()).toBe(was)
    expect(statSync(join(store.backups, `${before[3]}.gz`)).mtimeMs).toBe(NOW - 4 * DAY)
    // Nothing is left to do, and nothing is done again.
    expect(await store.pack()).toBe(0)
  })

  it('are packed a minute after one was made, and not kept waiting for', async () => {
    const store = new Store(dir)
    copies(store, ['dishes', 'ferns', 'dentist'])
    store.save(make('today').state, null)
    store.flush()
    expect(files().filter((n) => n.endsWith('.gz'))).toEqual([])
    vi.advanceTimersByTime(60_000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(files().filter((n) => n.endsWith('.json.gz'))).toHaveLength(2))
    await vi.waitFor(() => expect(files().filter((n) => n.endsWith('.json'))).toHaveLength(2))
  })

  it('stand in for a damaged save as the plain ones do, past any that were cut off', async () => {
    const store = new Store(dir)
    copies(store, ['dishes', 'ferns', 'dentist', 'stamps'])
    await store.pack()
    const [first, second, third] = store.list()
    writeFileSync(join(dir, 'mayorly.json'), '{"state":')
    writeFileSync(join(store.backups, first), '{')
    writeFileSync(join(store.backups, second), '')
    // Half of a packed one has its beginning, and says at its end that it is not whole.
    const at = statSync(join(store.backups, third)).mtime
    writeFileSync(join(store.backups, third), readFileSync(join(store.backups, third)).subarray(0, 300))
    utimesSync(join(store.backups, third), at, at)
    const again = new Store(dir)
    const { state } = again.load(() => 'x')
    expect(state.entries.map((e) => e.title)).toEqual(['dishes'])
    expect(again.trouble).toMatchObject({ kind: 'damaged', from: { at: NOW - 4 * DAY } })
    expect(again.trouble!.from!.name).toMatch(/\.json\.gz$/)
  })

  it('never cost a copy: one that cannot be packed stays, half a one goes, and two of a day are both kept', async () => {
    const store = new Store(dir)
    copies(store, ['dishes', 'ferns', 'dentist', 'stamps', 'letters'])
    const [, , c, d, e] = store.list()
    // An app from before this ran on that day too, and made its own.
    writeFileSync(join(store.backups, `${c}.gz`), gzipSync('{"state":1}'))
    // Stopped after the packed one stood and before the plain one went.
    writeFileSync(join(store.backups, `${d}.gz`), gzipSync(readFileSync(join(store.backups, d))))
    utimesSync(join(store.backups, `${d}.gz`), new Date(NOW - 4 * DAY), new Date(NOW - 4 * DAY))
    writeFileSync(join(store.backups, 'mayorly-day-2026-12-01.json.gz.tmp'), 'half')
    await store.pack()
    expect(files()).toEqual(expect.arrayContaining([c, `${c}.gz`, `${d}.gz`, `${e}.gz`]))
    expect([existsSync(join(store.backups, d)), files().some((n) => n.endsWith('.tmp'))]).toEqual([false, false])
  })

  it('count as the copy of their day, and go when their time has come', async () => {
    const store = new Store(dir)
    store.save(make('today').state, null)
    store.flush()
    const today = store.list()[0]
    for (let i = 1; i < 3; i++) {
      vi.setSystemTime(NOW + i * 1000)
      store.backup('before-sync')
      utimesSync(join(store.backups, store.list().find((n) => n.includes(`15-00-0${i}`))!), new Date(NOW + i * 1000), new Date(NOW + i * 1000))
    }
    utimesSync(join(store.backups, today), new Date(NOW), new Date(NOW))
    await store.pack()
    expect(files()).toContain(`${today}.gz`)
    store.save(make('later').state, null)
    store.flush()
    expect(files()).not.toContain(today)
    // Six of one kind are kept, packed or not.
    for (let i = 3; i < 12; i++) {
      vi.setSystemTime(NOW + i * 1000)
      const name = store.backup('before-sync')!
      utimesSync(join(store.backups, name), new Date(NOW + i * 1000), new Date(NOW + i * 1000))
      await store.pack()
    }
    expect(files().filter((n) => n.includes('before-sync'))).toHaveLength(6)
  })

  it('are listed, looked into and put back by hand like any other, also under the name they had', async () => {
    const store = new Store(dir)
    copies(store, ['dishes', 'ferns', 'dentist'])
    const engine = new Engine(store, { id: 'mac', name: 'mac' })
    const by = copyKeeper({
      backups: store.backups, names: () => store.list(), state: () => engine.state, account: () => false,
      ask: async () => null, keep: () => engine.snapshot('before-restore'), take: (state) => void engine.dispatch({ type: 'sync/replace', state }),
    })
    const plain = (await by.list()).here.at(-1)!
    await store.pack()
    const { here } = await by.list()
    // Its size is of what is in it: a small one would look like a list with little on it.
    expect(here.at(-1)).toMatchObject({ id: `${plain.id}.gz`, why: 'day', tasks: 1, open: 1, bytes: plain.bytes })
    expect((await by.look(plain.id)).back.map((x) => x.title)).toContain('dishes')
    await by.putBack(`${plain.id}.gz`)
    expect(engine.state.entries.map((e) => e.title)).toEqual(['dishes'])
    await expect(by.look('../mayorly.json.gz')).rejects.toThrow('no longer there')
  })
})
