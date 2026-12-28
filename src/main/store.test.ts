import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MayorlyState } from '@core/index'
import { Engine } from './engine'
import { lostQuestion, restoredWords, Store } from './store'
import { Sync } from './sync'

// The save and what the sync last matched the server on (the mark), which speaks of one state and no other:
// a save, a backup and one an older app wrote each say what theirs is. And the heartbeat beside it, which says
// until when this computer was known to run.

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
    const { store, engine } = on()
    expect(engine.mark).toBeNull()
    // And it says so, or an empty list would look like a computer nobody has used before.
    expect([engine.fresh, engine.restoredFrom]).toEqual([false, null])
    const parked = readdirSync(dir).find((n) => n.startsWith('mayorly.unreadable-'))!
    expect(readFileSync(join(dir, parked), 'utf8')).toBe('not a save')
    expect(store.trouble).toEqual({ kind: 'damaged', parked, from: null })
    expect(await from(engine)).toBe(0)
    // With nothing done since, nor any of its copies better, it still is no first run.
    rmSync(save(), { force: true })
    rmSync(join(dir, 'beat.json'), { force: true })
    rmSync(store.backups, { recursive: true, force: true })
    const again = on()
    expect([again.engine.fresh, again.store.trouble]).toEqual([false, { kind: 'gone', parked: null, from: null }])
  })

  it('that was never there is a first run, and a good one is no trouble', () => {
    const { store, engine } = on()
    expect([engine.fresh, store.trouble]).toEqual([true, null])
    engine.act({ type: 'entry/capture', text: 'the report' })
    engine.save()
    const again = on()
    expect([again.engine.fresh, again.store.trouble]).toEqual([false, null])
  })

  it('that is empty or gone gives way to the newest copy that can be read, and says from when that is', () => {
    const { store, engine } = on()
    engine.act({ type: 'entry/capture', text: 'the report' })
    engine.save()
    store.backup('before-sync')
    const newest = store.list()[0]
    // As a power cut leaves it: a name with nothing in it.
    writeFileSync(save(), '')
    writeFileSync(join(store.backups, 'mayorly-before-sync-half.json'), '{"state":')
    const at = statSync(join(store.backups, newest)).mtimeMs
    const back = on()
    expect(titles(back.engine)).toEqual(['the report'])
    expect(back.store.trouble).toEqual({ kind: 'damaged', parked: expect.stringMatching(/^mayorly\.unreadable-\d+\.json$/), from: { name: newest, at } })
    rmSync(save(), { force: true })
    const gone = on()
    expect([titles(gone.engine), gone.engine.fresh, gone.store.trouble]).toEqual([['the report'], false, { kind: 'gone', parked: null, from: { name: newest, at } }])
  })

  it('that something else holds for a moment is waited for, and not put aside', () => {
    if (process.platform === 'win32' || process.getuid?.() === 0) return
    const { engine } = on()
    engine.act({ type: 'entry/capture', text: 'the report' })
    engine.save()
    chmodSync(save(), 0)
    // The program that holds it lets go while this waits.
    const wait = vi.spyOn(Atomics, 'wait').mockImplementation(() => {
      if (wait.mock.calls.length === 3) chmodSync(save(), 0o600)
      return 'timed-out'
    })
    const again = on()
    expect([titles(again.engine), again.store.trouble, wait.mock.calls.length]).toEqual([['the report'], null, 3])
  })

  it('says in plain words what became of it', () => {
    const at = new Date(2026, 11, 22, 9, 14).getTime()
    const from = { name: 'mayorly-day-2026-12-22.json', at }
    const damaged = { kind: 'damaged' as const, parked: 'mayorly.unreadable-1.json' }
    expect(restoredWords({ ...damaged, from }, false)).toMatch(/^Your save could not be read, so this is the copy from .*22.*14.*\. The damaged one is kept beside it\.$/)
    expect(restoredWords({ kind: 'gone', parked: null, from }, true)).toMatch(/^Your save was gone, .* What came after it comes back from your account\.$/)
    const lost = lostQuestion({ ...damaged, from: null }, true)
    expect([lost.message, lost.buttons]).toEqual(['Your save is damaged', ['Go on', 'Show the folder', 'Quit']])
    expect(lost.detail).toContain('your tasks come back from your account')
    expect(lost.detail).toContain('mayorly.unreadable-1.json')
    expect(lostQuestion({ kind: 'gone', parked: null, from: null }, false).detail).toContain('sign in again')
    for (const account of [true, false]) for (const t of [damaged, { kind: 'gone' as const, parked: null }]) expect(restoredWords({ ...t, from }, account) + lostQuestion({ ...t, from: null }, account).detail).not.toMatch(/\u2014|undefined|null/)
  })

  // The heartbeat by itself.

  const beats = () => join(dir, 'beat.json')
  const disk = () => JSON.parse(readFileSync(save(), 'utf8')) as { lastBeat: number; state: MayorlyState }
  /** A desk with a block under way, on the disk. */
  function working() {
    const { store, engine } = on()
    engine.start()
    engine.act({ type: 'entry/capture', text: 'the report', start: true })
    vi.advanceTimersByTime(500)
    expect(engine.state.desk.status).toBe('running')
    return { store, engine }
  }
  /** It ends without a word, as at a power cut, and is started again hours later. */
  function crash(hours = 3) {
    vi.clearAllTimers()
    vi.setSystemTime(Date.now() + hours * 3_600_000)
    const { engine } = on()
    vi.clearAllTimers()
    return engine
  }
  const worked = (e: Engine) => e.state.segments.reduce((ms, x) => ms + (x.end! - x.start), 0)

  it('is written when it changed, and while the desk only runs on the heartbeat goes beside it', () => {
    const { engine } = working()
    const was = readFileSync(save(), 'utf8')
    vi.advanceTimersByTime(5 * 60_000)
    expect(readFileSync(save(), 'utf8')).toBe(was)
    expect(statSync(beats()).size).toBeLessThan(100)
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([])
    // Nor by asking for it, as at a lock, when there is nothing new.
    expect(engine.save()).toBe(true)
    expect(readFileSync(save(), 'utf8')).toBe(was)
    engine.act({ type: 'entry/capture', text: 'the letter' })
    vi.advanceTimersByTime(500)
    expect(disk().state.entries).toHaveLength(2)
    // Taken away under it, it is written again.
    rmSync(save())
    engine.save()
    expect(disk().state.entries).toHaveLength(2)
  })

  it('after a crash the desk is paused at the last heartbeat, whichever of the two has it', () => {
    working()
    vi.advanceTimersByTime(5 * 60_000)
    const last = (JSON.parse(readFileSync(beats(), 'utf8')) as { at: number }).at
    expect(Date.now() - last).toBeLessThan(17_000)
    const back = crash()
    expect(back.state.desk.status).toBe('paused')
    expect(back.state.segments[0].end).toBe(last)
    // It is in the save itself from then on, which the day's copy is made of.
    expect(disk().lastBeat).toBe(last)
  })

  it('a change since the last heartbeat has the later word, and so has a clock set back', () => {
    const { engine } = working()
    vi.advanceTimersByTime(60_000)
    const beat = readFileSync(beats(), 'utf8')
    vi.advanceTimersByTime(3000)
    engine.act({ type: 'entry/capture', text: 'the letter' })
    vi.advanceTimersByTime(500)
    // The one beside it is of the save before.
    expect(readFileSync(beats(), 'utf8')).toBe(beat)
    expect(worked(crash())).toBeGreaterThan(62_000)

    rmSync(dir, { recursive: true })
    working()
    vi.advanceTimersByTime(20 * 60_000)
    vi.setSystemTime(Date.now() - 10 * 60_000)
    vi.advanceTimersByTime(60_000)
    const until = Date.now()
    const back = crash()
    expect(until - back.state.segments[0].end!).toBeLessThan(17_000)
  })

  it('a heartbeat of another save, or one that cannot be read, says nothing', () => {
    working()
    vi.advanceTimersByTime(60_000)
    vi.clearAllTimers()
    const own = disk().lastBeat
    for (const other of [JSON.stringify({ at: own + 50_000, after: own - 1 }), JSON.stringify({ at: own + 50_000 }), '{ half', 'null', JSON.stringify({ at: 'x', after: own })]) {
      writeFileSync(beats(), other)
      expect(new Store(dir).load(() => 'id').lastBeat).toBe(own)
    }
    writeFileSync(beats(), JSON.stringify({ at: own + 50_000, after: own }))
    // Nor of a copy that stands in for a save that is lost.
    writeFileSync(save(), '{ half a save')
    const saved = new Store(dir).load(() => 'id')
    expect([saved.restoredFrom === undefined, saved.lastBeat === own + 50_000]).toEqual([false, false])
  })

  it('a copy has the last heartbeat in it, before a sync and at midnight', () => {
    vi.setSystemTime(new Date(2026, 11, 22, 23, 40))
    const { store, engine } = working()
    vi.advanceTimersByTime(10 * 60_000)
    engine.snapshot('before-sync')
    const copied = (part: string) => (JSON.parse(readFileSync(join(store.backups, store.list().find((n) => n.includes(part))!), 'utf8')) as { lastBeat: number }).lastBeat
    expect(Date.now() - copied('before-sync')).toBeLessThan(2000)
    // On through midnight with nothing changed but the time.
    const midnight = new Date(2026, 11, 23).getTime()
    vi.advanceTimersByTime(12 * 60_000)
    expect(store.list().some((n) => n === 'mayorly-day-2026-12-23.json')).toBe(true)
    expect(copied('mayorly-day-2026-12-23') - midnight).toBeGreaterThan(-1000)
    expect(copied('mayorly-day-2026-12-23') - midnight).toBeLessThan(17_000)
  })

  it('that cannot be written is tried again every ten seconds, and it is said once it is no mere moment', () => {
    const { engine } = working()
    // Nothing runs that would write by itself.
    engine.act({ type: 'desk/pause' })
    vi.advanceTimersByTime(500)
    const told: [boolean, string | null][] = []
    engine.onSaved((saved, why) => told.push([saved, why]))
    const change = (text: string) => {
      engine.act({ type: 'entry/capture', text })
      vi.advanceTimersByTime(500)
    }
    // Held for a moment by something else: nobody hears of it.
    mkdirSync(`${save()}.tmp`)
    change('the letter')
    rmSync(`${save()}.tmp`, { recursive: true })
    vi.advanceTimersByTime(10_000)
    expect([told, disk().state.entries.length]).toEqual([[], 2])
    // And for longer.
    mkdirSync(`${save()}.tmp`)
    vi.mocked(console.error).mockClear()
    change('the dishes')
    vi.advanceTimersByTime(60_000)
    expect(told).toEqual([[false, 'the disk says EISDIR']])
    expect(engine.unsaved).toBe('the disk says EISDIR')
    expect(vi.mocked(console.error).mock.calls).toHaveLength(1)
    // What came in the meantime is in the one that gets through, with nothing done for it.
    change('the ferns')
    rmSync(`${save()}.tmp`, { recursive: true })
    vi.advanceTimersByTime(10_000)
    expect(told).toEqual([[false, 'the disk says EISDIR'], [true, null]])
    expect([engine.unsaved, disk().state.entries.length]).toEqual([null, 4])
    expect(Date.now() - disk().lastBeat).toBeLessThan(11_000)
  })
})
