import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What the phone keeps on its disk: the state, and after it the mark of what the sync last matched, which
// must never speak of a state that is not there.

// A disk of texts, as the phone's is: one may be cut off in the middle, or not be handed over at all (`held`).
const disk = vi.hoisted(() => ({ files: {} as Record<string, unknown>, at: {} as Record<string, number>, wrote: [] as string[], slow: 0, broken: '', held: [] as string[], stiff: false }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./google', () => ({ googleIdToken: async () => '' }))
vi.mock('./apple', () => ({ appleCredential: async () => ({}) }))
vi.mock('./platform', () => ({ web: false,
  deviceName: 'Phone', platformName: 'ios', native: false, API_URL: 'http://api.test', hash: (x: string) => String(x.length),
  readText: async (name: string) => {
    if (disk.held.includes(name)) throw new Error('Operation not permitted')
    const f = disk.files[name]
    return f === undefined ? null : typeof f === 'string' ? f : JSON.stringify(f)
  },
  readJson: async (name: string) => {
    const f = disk.held.includes(name) ? undefined : disk.files[name]
    try {
      return typeof f === 'string' ? JSON.parse(f) : f ?? null
    } catch {
      return null
    }
  },
  removeFile: async (name: string) => void delete disk.files[name],
  listFiles: async (folder: string) => {
    const inside = Object.keys(disk.files).filter((n) => n.slice(0, n.lastIndexOf('/') + 1) === (folder && `${folder}/`))
    return inside.map((n) => ({ name: n.slice(n.lastIndexOf('/') + 1), at: disk.at[n] ?? 0 }))
  },
  copyFile: async (from: string, to: string) => {
    if (disk.stiff || disk.held.includes(from)) throw new Error('Operation not permitted')
    disk.files[to] = disk.files[from]
  },
  renameFile: async (from: string, to: string) => {
    if (disk.stiff) throw new Error('Operation not permitted')
    disk.files[to] = disk.files[from]
    delete disk.files[from]
  },
  writeJson: async (name: string, value: unknown) => {
    const text = JSON.stringify(value)
    if (disk.slow) await new Promise((r) => setTimeout(r, disk.slow))
    if (disk.broken === name) throw new Error('disk full')
    disk.files[name] = JSON.parse(text)
    disk.at[name] = Date.now()
    disk.wrote.push(name)
  },
}))

import { startAccount } from './account'
import { PhoneEngine } from './engine'
import { MARK, SaveTrouble, STATE } from './savefile'

const lines = () => (disk.files['state.json'] as { entries: { title: string }[] } | undefined)?.entries.map((e) => e.title)

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 15) })
  vi.stubGlobal('location', { search: '' })
  Object.assign(disk, { files: {}, at: {}, wrote: [], slow: 0, broken: '', held: [], stiff: false })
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
    // The copy of the day comes with its first save, and once.
    expect(disk.wrote).toEqual(['state.json', MARK, 'copies/day-2026-12-22.json', 'state.json'])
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

  it('that does not reach the disk is tried again until it does, and both are said', async () => {
    const engine = await PhoneEngine.boot()
    const said: (string | null)[] = []
    engine.onSaved((x) => said.push(x))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    disk.broken = STATE
    engine.act({ type: 'entry/capture', text: 'the report' })
    await vi.advanceTimersByTimeAsync(500)
    // Once is nobody's business: the next try may do it.
    expect([said, engine.unsaved]).toEqual([[], null])
    await vi.advanceTimersByTimeAsync(10_000)
    expect([said, engine.unsaved]).toEqual([['full'], 'full'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(said).toHaveLength(1)
    // The log has it once, not every ten seconds.
    expect(logged).toHaveBeenCalledTimes(1)
    disk.broken = ''
    engine.act({ type: 'entry/capture', text: 'the letter' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect([said, engine.unsaved, lines()]).toEqual([['full', null], null, ['the report', 'the letter']])
    disk.wrote = []
    await vi.advanceTimersByTimeAsync(60_000)
    expect(disk.wrote).toEqual([])
    vi.restoreAllMocks()
  })

  it('a miss that the next try makes good is said by nobody', async () => {
    const engine = await PhoneEngine.boot()
    const said: (string | null)[] = []
    engine.onSaved((x) => said.push(x))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    disk.broken = STATE
    engine.act({ type: 'entry/capture', text: 'the report' })
    await vi.advanceTimersByTimeAsync(500)
    disk.broken = ''
    await vi.advanceTimersByTimeAsync(10_000)
    expect([said, lines()]).toEqual([[], ['the report']])
    vi.restoreAllMocks()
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
      disk.files = { 'state.json': state, [MARK]: mark, 'session.json': session }
      asked.length = 0
      await startAccount(await PhoneEngine.boot())
      await vi.advanceTimersByTimeAsync(3000)
      expect(asked[0]).toBe(have)
      vi.clearAllTimers()
    }
  })
})

describe('a save that does not open', () => {
  const DAY = 86_400_000
  const titles = (e: PhoneEngine) => e.state.entries.map((x) => x.title)
  const cut = () => { disk.files[STATE] = JSON.stringify(disk.files[STATE]).slice(0, 700) }
  const aside = () => Object.keys(disk.files).filter((n) => n.startsWith('state.unreadable-'))
  const trouble = async (goOn = false) => {
    const boot = PhoneEngine.boot(goOn).then(() => null, (err: unknown) => err)
    await vi.advanceTimersByTimeAsync(2000)
    const err = await boot
    expect(err).toBeInstanceOf(SaveTrouble)
    return err as SaveTrouble
  }
  /** Two days of use, a line and a mark each. */
  const used = async () => {
    const first = await PhoneEngine.boot()
    first.act({ type: 'entry/capture', text: 'water the ferns' })
    await first.keep({ revision: 4 })
    vi.setSystemTime(Date.now() + DAY)
    const second = await PhoneEngine.boot()
    second.act({ type: 'entry/capture', text: 'book the dentist' })
    await second.keep({ revision: 5 })
    // Which sets the clock back to where it began.
    vi.clearAllTimers()
    vi.setSystemTime(Date.UTC(2026, 11, 23, 16))
  }

  it('gives way to its newest copy, with the mark of that copy, and stays under another name', async () => {
    await used()
    cut()
    const bad = disk.files[STATE]
    const engine = await PhoneEngine.boot()
    // Made at the launch of the second day, before that day's line.
    expect([titles(engine), engine.mark, engine.fresh]).toEqual([['water the ferns'], { revision: 4 }, false])
    expect(engine.restored).toEqual({ at: Date.UTC(2026, 11, 23, 15), gone: false })
    expect([aside().length, disk.files[aside()[0]]]).toEqual([1, bad])
    // In its place on the disk already, before anything is done here.
    expect([lines(), disk.files[MARK]]).toEqual([['water the ferns'], { revision: 4 }])
    const again = await PhoneEngine.boot()
    expect([titles(again), again.restored]).toEqual([['water the ferns'], null])
  })

  it('goes on to an older copy when the newest is cut off as well', async () => {
    await used()
    cut()
    disk.files['copies/day-2026-12-23.json'] = '{"at":1,"state":{"schema":1,"entr'
    const engine = await PhoneEngine.boot()
    expect([titles(engine), engine.mark]).toEqual([['water the ferns'], { revision: 4 }])
    expect(engine.restored?.at).toBe(Date.UTC(2026, 11, 22, 15))
    // The damaged one stays too, and that day gets another in its place.
    await engine.keep()
    expect(disk.files['copies/unreadable-day-2026-12-23.json']).toBe('{"at":1,"state":{"schema":1,"entr')
    expect(disk.files['copies/day-2026-12-23.json']).toMatchObject({ at: Date.UTC(2026, 11, 23, 16), mark: { revision: 4 } })
  })

  it('takes the copy made before a sync when that is the newest, one of an older app too', async () => {
    await used()
    const last = disk.files[STATE]
    disk.files['backup-before-sync.json'] = last
    disk.at['backup-before-sync.json'] = Date.now() + 1000
    cut()
    const engine = await PhoneEngine.boot()
    expect([titles(engine), engine.mark]).toEqual([['water the ferns', 'book the dentist'], null])
  })

  it('that is empty, or no save at all, is no first run', async () => {
    for (const text of ['', 'null', '{}', '[1,2]', '{"schema":9}']) {
      await used()
      disk.files[STATE] = text
      expect(titles(await PhoneEngine.boot()), text).toEqual(['water the ferns'])
      Object.assign(disk, { files: {}, at: {} })
      vi.setSystemTime(Date.UTC(2026, 11, 22, 15))
    }
  })

  it('that is gone, with its copies still there, comes back from one', async () => {
    await used()
    delete disk.files[STATE]
    const engine = await PhoneEngine.boot()
    expect([titles(engine), engine.restored?.gone, aside()]).toEqual([['water the ferns'], true, []])
  })

  it('with no copy that can be read is said before anything is written, and kept when somebody goes on', async () => {
    disk.files = { [STATE]: '{"schema":1,"entries":[{"id":"a","title":"water the fer', [MARK]: { revision: 9 }, 'device.json': { id: 'phone-1' } }
    const before = { ...disk.files }
    expect((await trouble()).kind).toBe('broken')
    expect([disk.files, disk.wrote]).toEqual([before, []])
    const engine = await PhoneEngine.boot(true)
    expect([titles(engine), engine.fresh, engine.mark, disk.files[MARK]]).toEqual([[], true, null, undefined])
    expect(disk.files[aside()[0]]).toBe(before[STATE])
  })

  it('knows whether the account has the tasks too', async () => {
    disk.files = { [STATE]: '{', 'session.json': { token: 't' } }
    expect((await trouble()).account).toBe(true)
    disk.files = { [STATE]: '{' }
    expect((await trouble()).account).toBe(false)
  })

  it('that iOS does not hand over is left alone, whatever copies there are: it may well be whole', async () => {
    await used()
    disk.held = [STATE]
    disk.wrote = []
    expect((await trouble()).kind).toBe('closed')
    expect([disk.wrote, aside()]).toEqual([[], []])
    disk.held = []
    expect(titles(await PhoneEngine.boot())).toEqual(['water the ferns', 'book the dentist'])
  })

  it('that opens at the second look is no trouble', async () => {
    await used()
    disk.held = [STATE]
    const boot = PhoneEngine.boot()
    await vi.advanceTimersByTimeAsync(100)
    disk.held = []
    await vi.advanceTimersByTimeAsync(1000)
    expect((await boot).restored).toBeNull()
  })

  it('that cannot be put aside either is not written over', async () => {
    await used()
    cut()
    disk.stiff = true
    disk.wrote = []
    const bad = disk.files[STATE]
    expect((await trouble(true)).kind).toBe('stuck')
    expect([disk.files[STATE], disk.wrote]).toEqual([bad, []])
  })
})

describe('the copies of the days', () => {
  it('are a week of them, one a day, also when the app runs on into the next', async () => {
    const engine = await PhoneEngine.boot()
    for (let i = 0; i < 9; i++) {
      engine.act({ type: 'entry/capture', text: `box ${i}` })
      await engine.keep()
      await engine.keep()
      vi.setSystemTime(Date.now() + 86_400_000)
    }
    const days = Object.keys(disk.files).filter((n) => n.startsWith('copies/')).sort()
    expect([days.length, days[0], days[6]]).toEqual([7, 'copies/day-2026-12-24.json', 'copies/day-2026-12-30.json'])
    expect((disk.files[days[0]] as { state: { entries: unknown[] } }).state.entries).toHaveLength(3)
  })

  it('that cannot be made keep nothing from being saved', async () => {
    const engine = await PhoneEngine.boot()
    disk.broken = 'copies/day-2026-12-22.json'
    engine.act({ type: 'entry/capture', text: 'water the ferns' })
    await engine.keep({ revision: 1 })
    expect([lines(), disk.files[MARK]]).toEqual([['water the ferns'], { revision: 1 }])
  })
})
