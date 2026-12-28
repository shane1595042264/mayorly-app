import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@core/frozen.setup'
import { awaySince, reduce, sampleState, type Action, type HudEvent, type MayorlyState, type Settings } from '@core/index'
import { Engine } from './engine'
import type { Store } from './store'

// The engine through a closed lid, a locked screen, a sleep nobody told of, a crash and a relaunch, on a fake clock.
// Whatever order the system tells of it in, the time comes out the same.

const T0 = Date.parse('2026-12-22T15:00:00Z')
const SEC = 1000
const MIN = 60 * SEC
const HOUR = 60 * MIN
let n = 0

interface Kept { state: MayorlyState; lastBeat: number | null }
/** The save file, in memory: what a relaunch finds. */
class Disk {
  kept: Kept
  constructor(state: MayorlyState) { this.kept = { state, lastBeat: null } }
  load = () => ({ ...this.kept })
  save = (state: MayorlyState, lastBeat: number | null) => { this.kept = { state: JSON.parse(JSON.stringify(state)), lastBeat } }
  written = 0
  flush = () => (this.written++, true)
  backup = () => {}
}

function account(settings: Partial<Settings> = {}) {
  let s: MayorlyState = { ...sampleState(T0 - HOUR, () => `s${++n}`), entries: [], leisure: [], tokens: [], segments: [], sittings: [], supersets: [] }
  const run = (a: Action) => (s = reduce(s, a, { now: T0 - HOUR, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state)
  run({ type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartFocus: true, autoStartRest: true, runWhenClosed: true, ...settings } })
  for (const text of ['legal: Report', 'legal: Dishes']) run({ type: 'entry/capture', text })
  return s
}

const engines: Engine[] = []
function boot(disk: Disk) {
  const engine = new Engine(disk as unknown as Store, { id: 'mac', name: 'MacBook' })
  const heard: HudEvent[] = []
  engine.on((_s, events) => heard.push(...events))
  engine.start()
  engines.push(engine)
  return { engine, heard }
}
/** Awake: the timers run. */
const awake = (ms: number) => vi.advanceTimersByTime(ms)
/** Asleep: time passes and nothing runs. */
const asleep = (ms: number) => vi.setSystemTime(Date.now() + ms)
const minutes = (s: MayorlyState, title: string) => {
  const id = s.entries.find((e) => e.title === title)!.id
  return Math.round(s.segments.filter((x) => x.entryId === id && x.kind === 'focus').reduce((ms, x) => ms + (x.end ?? Date.now()) - x.start, 0) / MIN)
}
const start = (engine: Engine, title = 'Report') => engine.act({ type: 'desk/select', entryId: engine.state.entries.find((e) => e.title === title)!.id })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
})
afterEach(() => {
  for (const e of engines.splice(0)) e.stop()
  vi.useRealTimers()
})

type Told = 'suspend' | 'lock' | 'resume' | 'unlock' | 'sleep' | 'beat'
const orders: Record<string, Told[]> = {
  'sleep, then lock; wake, then unlock': ['suspend', 'lock', 'sleep', 'resume', 'beat', 'unlock'],
  'lock, then sleep': ['lock', 'suspend', 'sleep', 'resume', 'beat', 'unlock'],
  'a lock told only on waking': ['suspend', 'sleep', 'resume', 'lock', 'beat', 'unlock'],
  'heartbeats before the system says it woke': ['suspend', 'sleep', 'beat', 'resume'],
  'wakes in the dark meanwhile': ['suspend', 'lock', 'sleep', 'beat', 'sleep', 'beat', 'sleep', 'resume', 'unlock'],
  'unlocked before it says it woke': ['suspend', 'lock', 'sleep', 'unlock', 'resume'],
  'a sleep nobody told of': ['sleep', 'beat'],
  'locked and never asleep': ['lock', 'beat', 'beat', 'unlock'],
}
function live(engine: Engine, order: Told[], gap: number) {
  for (const x of order) {
    if (x === 'suspend') engine.leave('asleep')
    else if (x === 'lock') engine.leave('locked')
    else if (x === 'resume') engine.back('asleep')
    else if (x === 'unlock') engine.back('locked')
    else if (x === 'sleep') asleep(gap)
    else awake(engine.away && !order.includes('sleep') ? gap : 3 * SEC)
  }
}

describe('closed with the timer left going', () => {
  for (const [name, order] of Object.entries(orders)) {
    it(name, () => {
      const { engine } = boot(new Disk(account()))
      start(engine)
      awake(10 * MIN)
      live(engine, order, 3 * HOUR)
      expect(engine.away).toBe(false)
      expect(minutes(engine.state, 'Report')).toBe(25)
      expect(engine.state.desk).toMatchObject({ status: 'ready', block: { kind: 'focus' } })
      expect(engine.state.desk.away).toBeUndefined()
      expect(engine.takeMissed().map((m) => [m.what, Math.round((m.at - T0) / MIN)])).toEqual([['focus', 25], ['rest', 30]])
      expect(engine.takeMissed()).toEqual([])
    })
    it(`${name}: with the setting off, it stopped as it went`, () => {
      const { engine } = boot(new Disk(account({ runWhenClosed: false })))
      start(engine)
      awake(10 * MIN)
      live(engine, order, 3 * HOUR)
      expect(minutes(engine.state, 'Report')).toBe(10)
      expect(engine.state.desk.status).toBe('paused')
      expect(engine.takeMissed()).toEqual([])
    })
    it(`${name}: a short one leaves the block as it was`, () => {
      const { engine } = boot(new Disk(account()))
      start(engine)
      awake(10 * MIN)
      live(engine, order, 3 * MIN)
      expect(engine.state.desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
      expect(engine.state.desk.away).toBeUndefined()
      expect(engine.takeMissed()).toEqual([])
      awake(25 * MIN)
      expect(engine.state.desk.status).toBe('running')
    })
  }

  it('a pick made with the first key, before the system says a word, starts at that key', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(10 * MIN)
    engine.leave('asleep')
    asleep(5 * HOUR)
    start(engine, 'Dishes')
    awake(2 * MIN)
    engine.back('asleep')
    // What ran out meanwhile is still said, though the pick came first.
    expect(engine.takeMissed().map((m) => m.what)).toEqual(['focus', 'rest'])
    expect(minutes(engine.state, 'Report')).toBe(25)
    expect(minutes(engine.state, 'Dishes')).toBe(2)
    expect(engine.state.desk.status).toBe('running')
  })

  it('and after a sleep nobody told of, with either setting', () => {
    for (const [runWhenClosed, had] of [[true, 25], [false, 10]] as const) {
      const { engine } = boot(new Disk(account({ runWhenClosed })))
      start(engine)
      awake(10 * MIN)
      asleep(5 * HOUR)
      start(engine, 'Dishes')
      awake(2 * MIN)
      expect(minutes(engine.state, 'Report')).toBe(had)
      expect(minutes(engine.state, 'Dishes')).toBe(2)
    }
  })

  it('has nothing to tell of what ended with somebody there', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(40 * MIN)
    expect(engine.state.segments.length).toBeGreaterThan(2)
    expect(engine.takeMissed()).toEqual([])
  })

  it('rings on time while the screen is only locked, and late events carry the time they are from', () => {
    const { engine, heard } = boot(new Disk(account()))
    start(engine)
    heard.length = 0
    awake(10 * MIN)
    engine.leave('locked')
    awake(16 * MIN)
    const rest = heard.find((e) => e.type === 'block')!
    expect(rest).toMatchObject({ block: { kind: 'rest' }, started: true })
    expect(Date.now() - rest.at).toBeLessThan(2 * MIN)
  })

  it('opened and still locked, nobody is there yet: the next block waits', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(10 * MIN)
    engine.leave('asleep')
    engine.leave('locked')
    asleep(5 * MIN)
    engine.back('asleep')
    expect(engine.away).toBe(true)
    awake(HOUR)
    expect(engine.state.desk.status).toBe('ready')
    expect(minutes(engine.state, 'Report')).toBe(25)
    engine.back('locked')
    expect(engine.away).toBe(false)
  })

  it('an unlock nobody told of: somebody at the keys is there, whatever it was gone for', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(10 * MIN)
    engine.leave('asleep')
    engine.leave('locked')
    engine.back()
    expect(engine.away).toBe(false)
    awake(21 * MIN)
    expect(engine.state.desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
  })

  it('dies closed: the next launch finds its block done, and one that still runs goes on', () => {
    const disk = new Disk(account())
    const { engine } = boot(disk)
    start(engine)
    awake(10 * MIN)
    const { written } = disk
    engine.leave('asleep')
    expect(disk.written).toBe(written + 1)
    expect(awaySince(disk.kept.state.desk)).toBe(T0 + 10 * MIN)
    const saved = disk.kept
    engines.splice(0).forEach((e) => e.stop())
    const again = (after: number) => {
      const d = new Disk(saved.state)
      d.kept = saved
      vi.setSystemTime(T0 + 10 * MIN + after)
      return boot(d).engine
    }
    const soon = again(5 * MIN)
    expect(soon.state.desk).toMatchObject({ status: 'running' })
    expect(minutes(soon.state, 'Report')).toBe(15)
    // The launch itself is nobody; the shell says that somebody is there.
    expect(soon.away).toBe(true)
    soon.back()
    expect(soon.state.desk.away).toBeUndefined()
    const late = again(9 * HOUR)
    expect(minutes(late.state, 'Report')).toBe(25)
    expect(late.state.desk.status).toBe('ready')
    late.back()
    expect(late.takeMissed().map((m) => m.what)).toEqual(['focus', 'rest'])
  })

  /** As a build is shipped, or an update installs itself: it quits, and starts again at once. */
  const relaunched = (disk: Disk, engine: Engine) => {
    engine.stop()
    engines.splice(engines.indexOf(engine), 1)
    return boot(disk).engine
  }

  it('started again behind the locked screen, it is still left: one block, and not the night', () => {
    // In the block it was left in, in the rest after it, and once all of that is over.
    for (const after of [5, 17, 40]) {
      vi.setSystemTime(T0)
      const disk = new Disk(account())
      const first = boot(disk).engine
      start(first)
      awake(10 * MIN)
      first.leave('locked')
      awake(after * MIN)
      const engine = relaunched(disk, first)
      awake(9 * HOUR)
      expect(minutes(engine.state, 'Report'), `after ${after} min`).toBe(25)
      expect(engine.state.desk.status).toBe('ready')
      engine.back('locked')
      expect(engine.away).toBe(false)
      expect(engine.state.desk.away).toBeUndefined()
      // And whoever comes back reads all of it, also what ended before it was started again.
      expect(engine.takeMissed().map((m) => [m.what, Math.round((m.at - T0) / MIN)]), `after ${after} min`).toEqual([['focus', 25], ['rest', 30]])
    }
  })

  it('and the couch costs that block', () => {
    const s = account()
    const at = { now: T0 - HOUR, newId: () => `c${++n}`, random: () => 0.5, device: 'mac' }
    const doc = reduce({ ...s, tokens: [{ id: 'gift', at: T0 - HOUR, amount: 30, reason: 'harvest', tomatoes: 30, sittingId: 'old' }] }, { type: 'leisure/add', title: 'Hades' }, at).state
    const disk = new Disk(doc)
    const first = boot(disk).engine
    first.act({ type: 'desk/select', leisureId: doc.leisure[0].id })
    awake(10 * MIN)
    first.leave('locked')
    awake(5 * MIN)
    const engine = relaunched(disk, first)
    awake(9 * HOUR)
    expect(engine.state.tokens.reduce((sum, t) => sum + t.amount, 0)).toBe(29)
  })

  it('what an agent starts after it was started again there runs its block too, once the shell has said the screen is locked', () => {
    const disk = new Disk(account({ runWhenClosed: false }))
    const first = boot(disk).engine
    start(first)
    awake(10 * MIN)
    first.leave('locked')
    awake(5 * MIN)
    const engine = relaunched(disk, first)
    engine.leave('locked')
    const ctx = { now: Date.now(), newId: () => `a${++n}`, random: () => 0.5, device: 'mac' }
    let doc = reduce(JSON.parse(JSON.stringify(engine.state)), { type: 'desk/claim', name: 'MacBook', asked: true }, ctx).state
    doc = reduce(doc, { type: 'desk/select', entryId: engine.state.entries.find((e) => e.title === 'Dishes')!.id }, ctx).state
    engine.dispatch({ type: 'sync/merge', state: doc, syncedAt: T0, agent: 'Claude', computer: true })
    awake(9 * HOUR)
    expect(minutes(engine.state, 'Dishes')).toBe(15)
    expect(engine.state.desk.status).toBe('ready')
  })

  it('says nothing of an end that never was: paused, stood down or switched elsewhere before it', () => {
    for (const does of [{ type: 'desk/pause' }, { type: 'desk/standDown' }, { type: 'desk/select', entryId: 'Dishes' }] as Action[]) {
      vi.setSystemTime(T0)
      const { engine } = boot(new Disk(account()))
      start(engine)
      awake(10 * MIN)
      engine.leave('asleep')
      const ctx = (now: number) => ({ now, newId: () => `p${++n}`, random: () => 0.5, device: 'phone-1' })
      const at = T0 + 13 * MIN
      const a = 'entryId' in does ? { ...does, entryId: engine.state.entries.find((e) => e.title === 'Dishes')!.id } : does
      let phone = reduce(account(), { type: 'sync/replace', state: JSON.parse(JSON.stringify(engine.state)) }, ctx(at - MIN)).state
      for (const x of [{ type: 'desk/claim', name: 'iPhone' }, a] as Action[]) phone = reduce(phone, x, ctx(at)).state
      asleep(4 * HOUR)
      // It catches up with its own clock first, and only then hears.
      engine.back('asleep')
      expect(engine.state.desk.status).toBe('ready')
      engine.dispatch({ type: 'sync/merge', state: JSON.parse(JSON.stringify(phone)), syncedAt: T0, computer: true })
      expect(minutes(engine.state, 'Report'), does.type).toBe(13)
      expect(engine.takeMissed(), does.type).toEqual([])
    }
  })

  it('tells its listeners of a step that only caught up, and not of one that just happened', () => {
    const { engine } = boot(new Disk(account()))
    const steps: [string, boolean][] = []
    engine.on((s, _events, late) => steps.push([s.desk.status, late]))
    const id = engine.state.entries.find((e) => e.title === 'Report')!.id
    engine.act({ type: 'entry/update', id, patch: { estimateMin: 40 } })
    engine.act({ type: 'desk/deploy', mode: 'blitz', entryId: id })
    awake(26 * MIN)
    engine.leave('asleep')
    steps.length = 0
    asleep(3 * HOUR)
    engine.back('asleep')
    // The next block waits, since hours ago: the screen is not hit with it.
    expect(steps).toEqual([['ready', true]])
    expect(engine.takeMissed().map((m) => m.what)).toEqual(['rest'])
    steps.length = 0
    engine.act({ type: 'desk/resume' })
    engine.act({ type: 'desk/pause' })
    expect(steps.map(([, late]) => late)).toEqual([false, false])
  })

  it('leaves another device\'s desk as that one says it is, coming back', () => {
    const phone = (s: MayorlyState, a: Action, min: number) => reduce(s, a, { now: T0 + min * MIN, newId: () => `q${++n}`, random: () => 0.5, device: 'phone-1' }).state
    const doc = account()
    const picked = phone(phone(doc, { type: 'desk/claim', name: 'iPhone' }, 0), { type: 'desk/select', entryId: doc.entries[0].id }, 0)
    const waiting = phone(phone(picked, { type: 'desk/leave', at: T0 + 10 * MIN, on: true }, 10), { type: 'desk/tick' }, 40)
    const { engine } = boot(new Disk(account()))
    engine.leave('locked')
    asleep(41 * MIN)
    engine.dispatch({ type: 'sync/replace', state: waiting, computer: true })
    engine.back('locked')
    expect(engine.state.desk).toMatchObject({ status: 'ready', away: T0 + 10 * MIN, device: { id: 'phone-1' } })
  })

  it('a crash with somebody there still pauses at the last heartbeat', () => {
    const disk = new Disk(account())
    const { engine } = boot(disk)
    start(engine)
    awake(10 * MIN + 2 * SEC)
    const saved = { ...disk.kept }
    engines.splice(0).forEach((e) => e.stop())
    const d = new Disk(saved.state)
    d.kept = saved
    asleep(HOUR)
    const next = boot(d).engine
    expect(next.state.desk.status).toBe('paused')
    expect(minutes(next.state, 'Report')).toBe(10)
  })

  it('what an agent starts here while the screen is locked runs its block, whatever the setting', () => {
    const { engine } = boot(new Disk(account({ runWhenClosed: false })))
    start(engine)
    awake(10 * MIN)
    engine.leave('locked')
    awake(5 * MIN)
    // As the connector does it: a claim in this computer's name, on the document this computer sent.
    const ctx = { now: Date.now(), newId: () => `a${++n}`, random: () => 0.5, device: 'mac' }
    const id = engine.state.entries.find((e) => e.title === 'Dishes')!.id
    let doc = reduce(JSON.parse(JSON.stringify(engine.state)), { type: 'desk/claim', name: 'MacBook', asked: true }, ctx).state
    doc = reduce(doc, { type: 'desk/select', entryId: id }, ctx).state
    engine.dispatch({ type: 'sync/merge', state: doc, syncedAt: T0, agent: 'Claude', computer: true })
    expect(engine.state.desk.status).toBe('running')
    awake(9 * HOUR)
    // It went on from the ten minutes the block had, to its end.
    expect(minutes(engine.state, 'Dishes')).toBe(15)
    expect(engine.state.desk.status).toBe('ready')
    engine.back('locked')
    expect(engine.state.desk.away).toBeUndefined()
  })

  it('awake with its desk waiting, it stops saying that nobody is there, also when an agent wrote that after it closed', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(10 * MIN)
    engine.leave('asleep')
    const ctx = { now: Date.now(), newId: () => `a${++n}`, random: () => 0.5, device: 'mac' }
    asleep(HOUR)
    ctx.now = Date.now()
    let doc = reduce(JSON.parse(JSON.stringify(engine.state)), { type: 'desk/claim', name: 'MacBook', asked: true }, ctx).state
    doc = reduce(doc, { type: 'desk/tick' }, ctx).state
    expect(doc.desk.status).toBe('ready')
    asleep(HOUR)
    engine.back('asleep')
    engine.dispatch({ type: 'sync/merge', state: doc, syncedAt: T0, agent: 'Claude', computer: true })
    expect(engine.state.desk).toMatchObject({ status: 'ready' })
    expect(engine.state.desk.away).toBeUndefined()
  })

  it('what another computer says of itself is not for this one to take back', () => {
    const doc = account()
    const pc = (s: MayorlyState, a: Action, min: number) => reduce(s, a, { now: T0 + min * MIN, newId: () => `q${++n}`, random: () => 0.5, device: 'pc' }).state
    const picked = pc(pc(doc, { type: 'desk/claim', name: 'PC' }, 0), { type: 'desk/select', entryId: doc.entries[0].id }, 0)
    const waiting = pc(pc(picked, { type: 'desk/leave', at: T0 + 10 * MIN }, 10), { type: 'desk/tick' }, 40)
    expect(waiting.desk.status).toBe('ready')
    const { engine } = boot(new Disk(account()))
    asleep(41 * MIN)
    engine.dispatch({ type: 'sync/replace', state: waiting, computer: true })
    awake(5 * SEC)
    expect(engine.state.desk).toMatchObject({ status: 'ready', away: T0 + 10 * MIN, device: { id: 'pc' } })
  })

  it('taken over elsewhere meanwhile, it does not count its own clock as well', () => {
    const { engine } = boot(new Disk(account()))
    start(engine)
    awake(10 * MIN)
    engine.leave('asleep')
    const ctx = (now: number) => ({ now, newId: () => `p${++n}`, random: () => 0.5, device: 'phone-1' })
    const at = T0 + 12 * MIN
    let phone = reduce(account(), { type: 'sync/replace', state: JSON.parse(JSON.stringify(engine.state)) }, ctx(at)).state
    // Somebody pauses it there: their claim and the pause in one step, as the app has it.
    for (const a of [{ type: 'desk/claim', name: 'iPhone' }, { type: 'desk/pause' }] as Action[]) phone = reduce(phone, a, ctx(at + MIN)).state
    asleep(4 * HOUR)
    engine.back('asleep')
    engine.dispatch({ type: 'sync/merge', state: JSON.parse(JSON.stringify(phone)), syncedAt: T0, computer: true })
    expect(minutes(engine.state, 'Report')).toBe(13)
    expect(engine.state.desk).toMatchObject({ status: 'paused', device: { id: 'phone-1' } })
  })
})

it('a rule turned by its own key, away from Settings, and then kept to this computer leaves the others as they were', () => {
  const { engine } = boot(new Disk(account()))
  const rules = (on: boolean) => engine.act({ type: 'settings/update', patch: { autoSwitch: { ...engine.state.settings.autoSwitch, aiPrompt: on } } })
  engine.dispatch({ type: 'settings/scope', key: 'autoSwitch.aiPrompt', scope: 'universal' })
  const was = engine.state.common!['autoSwitch.aiPrompt']
  awake(10 * MIN)
  rules(!was)
  expect(engine.state.common!['autoSwitch.aiPrompt']).toBe(!was)
  awake(MIN)
  engine.dispatch({ type: 'settings/scope', key: 'autoSwitch.aiPrompt', scope: 'device' })
  expect([engine.state.settings.autoSwitch.aiPrompt, engine.state.common!['autoSwitch.aiPrompt']]).toEqual([!was, was])
})

describe('a step that takes long', () => {
  it('is in the log with what it was and how much there is, once a minute at most and with no word of it', () => {
    const { engine } = boot(new Disk(account()))
    const said: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((line: string) => void said.push(line))
    let takes = 0
    engine.on(() => vi.advanceTimersByTime(takes))
    engine.act({ type: 'entry/capture', text: 'legal: Water the ferns' })
    expect(said).toEqual([])
    takes = 80
    engine.act({ type: 'entry/capture', text: 'legal: Call the dentist' })
    engine.act({ type: 'entry/capture', text: 'legal: Sort the towels' })
    expect(said).toEqual(['[slow] entry/capture took 80 ms, 0 of them the rules: 4 entries, 0 intervals'])
    awake(MIN)
    engine.act({ type: 'entry/capture', text: 'legal: Mend the lamp' })
    expect(said).toHaveLength(2)
    warn.mockRestore()
  })
})
