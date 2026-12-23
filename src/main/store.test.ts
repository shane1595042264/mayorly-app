import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Engine } from './engine'
import { Store } from './store'
import { Sync } from './sync'

// The save and what the sync last matched the server on (the mark), which speaks of one state and no other:
// a save, a backup and one an older app wrote each say what theirs is.

let dir: string
let revision = 0
let asked: number[] = []
const save = () => join(dir, 'mayorly.json')
const on = (store = new Store(dir)) => ({ store, engine: new Engine(store, { id: 'mac', name: 'mac' }) })
const titles = (e: Engine) => e.state.entries.map((x) => x.title)

/** The revision a computer started on this folder asks the server from: what its mark says it has. */
async function from(engine: Engine): Promise<number> {
  asked = []
  const sync = new Sync(engine, 'http://api.test', dir, () => {})
  sync.setSession('mac')
  await vi.advanceTimersByTimeAsync(3000)
  // Quit, not signed out.
  vi.clearAllTimers()
  return asked[0]
}

describe('the save', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 15) })
    dir = mkdtempSync(join(tmpdir(), 'mayorly-store-'))
    revision = 7
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return new Response(JSON.stringify({ revision: ++revision }), { status: 200 })
      asked.push(Number(new URL(url).searchParams.get('have')))
      return new Response(JSON.stringify({ revision, unchanged: true }), { status: 200 })
    })
    for (const m of ['error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.clearAllTimers()
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('has the mark in it, with the state it speaks of', async () => {
    const { engine } = on()
    expect(engine.mark).toBeNull()
    engine.act({ type: 'entry/capture', text: 'the report' })
    // Nothing on the disk has the line yet: it goes there with the mark, in one write.
    engine.keep({ revision: 7, at: 1, hash: 'h', device: 'd' })
    expect(JSON.parse(readFileSync(save(), 'utf8'))).toMatchObject({ mark: { revision: 7 }, state: { entries: [{ title: 'the report' }] } })
    const again = on().engine
    expect([again.mark, titles(again)]).toEqual([{ revision: 7, at: 1, hash: 'h', device: 'd' }, ['the report']])
    expect(await from(again)).toBe(7)
  })

  it('says so when it could not be written, so the sync does not count on it', () => {
    const { store, engine } = on()
    mkdirSync(`${save()}.tmp`)
    expect(() => engine.keep({ revision: 7 })).toThrow('could not be written')
    // Nor is the mark an older app kept beside it given up before it is in the save.
    const beside = join(dir, 'sync.json')
    writeFileSync(beside, JSON.stringify({ revision: 6, at: 1, hash: 'h6', device: 'd' }))
    store.mark = undefined
    new Sync(engine, 'http://api.test', dir, () => {}).setSession(null)
    expect(existsSync(beside)).toBe(true)
    expect(engine.save()).toBe(false)
    rmSync(`${save()}.tmp`, { recursive: true })
    expect(engine.save()).toBe(true)
  })

  it('goes back to the mark of the backup it came from', async () => {
    const { store, engine } = on()
    engine.act({ type: 'entry/capture', text: 'the report' })
    engine.keep({ revision: 5, at: 1, hash: 'h5', device: 'd' })
    store.backup('before-sync')
    // The day's copy is from this morning, before any of it.
    const day = store.list().find((n) => n.startsWith('mayorly-day-'))!
    utimesSync(join(store.backups, day), new Date(Date.now() - 86_400_000), new Date(Date.now() - 86_400_000))
    engine.act({ type: 'entry/capture', text: 'the letter' })
    engine.keep({ revision: 7, at: 2, hash: 'h7', device: 'd' })
    writeFileSync(save(), '{ half a save')
    const back = on().engine
    expect(back.restoredFrom).toContain('before-sync')
    expect([titles(back), back.mark]).toEqual([['the report'], { revision: 5, at: 1, hash: 'h5', device: 'd' }])
    expect(await from(back)).toBe(5)
  })

  it('reads the mark an older app kept beside its save, and only for a save of its own', async () => {
    const { store, engine } = on()
    engine.act({ type: 'entry/capture', text: 'the report' })
    engine.save()
    store.backup('before-sync')
    // As an older app leaves it: no mark in the save, nor in its backups.
    const old = JSON.stringify({ ...JSON.parse(readFileSync(save(), 'utf8')), mark: undefined })
    const beside = join(dir, 'sync.json')
    writeFileSync(save(), old)
    for (const n of store.list()) writeFileSync(join(store.backups, n), old)
    writeFileSync(beside, JSON.stringify({ revision: 6, at: 1, hash: 'h6', device: 'd' }))
    expect(await from(on().engine)).toBe(6)
    // Matched since, it is in the save and the file is gone.
    expect(existsSync(beside)).toBe(false)
    expect(on().engine.mark).toMatchObject({ revision })
    // A backup without one matched nothing anybody knows of: the file beside it speaks of the save that was lost.
    writeFileSync(beside, JSON.stringify({ revision: 6, at: 1, hash: 'h6', device: 'd' }))
    writeFileSync(save(), 'not a save')
    const back = on().engine
    expect([back.restoredFrom === null, back.mark]).toEqual([false, null])
    expect(await from(back)).toBe(0)
  })

  it('lists the copies by when each was made, and two made at once by name', () => {
    const { store } = on()
    mkdirSync(store.backups, { recursive: true })
    const names = ['mayorly-day-2026-12-22.json', 'mayorly-before-sync-2.json', 'mayorly-before-sync-1.json', 'mayorly-day-2026-12-21.json']
    for (const [i, n] of names.entries()) {
      writeFileSync(join(store.backups, n), '{}')
      const made = new Date(Date.now() - [1, 2, 2, 3][i] * 60_000)
      utimesSync(join(store.backups, n), made, made)
    }
    expect(store.list()).toEqual(names)
  })

  it('that is lost with no backup to go back to starts over, matched to nothing', async () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(save(), 'not a save')
    writeFileSync(join(dir, 'sync.json'), JSON.stringify({ revision: 6, at: 1, hash: 'h6', device: 'd' }))
    const { engine } = on()
    expect(engine.mark).toBeNull()
    expect(await from(engine)).toBe(0)
  })
})
