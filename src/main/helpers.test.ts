import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HELPERS, stopped, stoppedWords, type HelperId } from '../shared/helpers'

// The helper programs in one list, and each one's own way of giving up as that list has it. None is ever run here.

const said: string[] = []
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' }, powerMonitor: {}, systemPreferences: { isTrustedAccessibilityClient: () => true } }))
vi.mock('./agents', () => ({ AGENT_DIR: '/nowhere' }))
vi.mock('./log', () => ({ log: { info: (_: string, t: string) => said.push(t), warn: (_: string, t: string) => said.push(t) } }))
const { helpers, makeHelpers } = await import('./helpers')
const { busyWatch } = await import('./busywatch')
const { keyGuard } = await import('./keyguard')
const { pauser } = await import('./media')
const { muter } = await import('./mute')
const { presser } = await import('./press')
const { speaker } = await import('./speak')
const { makePace } = await import('./pace')
const { madeUp } = await import('./pace.fixture')

const MIN = 60_000
beforeEach(() => {
  said.length = 0
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 15), toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})
afterEach(() => vi.useRealTimers())

describe('the helpers in one list', () => {
  it('tries one that was given up again after half an hour, as the computer wakes, and by hand', () => {
    const all = makeHelpers()
    let tries = 0
    const h = all.known('keys', () => void tries++)
    const stop = all.watch()
    const began = Date.now()
    h.runs()
    h.over('exit 1')
    vi.advanceTimersByTime(29 * MIN)
    expect(tries).toBe(0)
    vi.advanceTimersByTime(2 * MIN)
    expect(tries).toBe(1)
    // It came to nothing once more: since when is since the first time, and it rests as long again.
    h.runs()
    vi.advanceTimersByTime(MIN)
    h.over('exit 1')
    expect(all.list()).toEqual([{ id: 'keys', state: 'over', since: began, why: 'exit 1' }])
    vi.advanceTimersByTime(28 * MIN)
    expect(tries).toBe(1)
    all.again('the computer woke')
    all.again('asked for in Settings', 'keys')
    expect(tries).toBe(3)
    // One that runs, or rests, is nobody's business.
    h.runs()
    all.again('the computer woke')
    vi.advanceTimersByTime(60 * MIN)
    expect(tries).toBe(3)
    stop()
  })

  it('says since when anew once one has held for a while, and tells of what changed alone', () => {
    const all = makeHelpers()
    const told: string[][] = []
    all.onChange((v) => void told.push(stopped(v).map((x) => x.id)))
    const h = all.known('game', () => {})
    h.runs()
    h.over('one')
    h.runs()
    vi.advanceTimersByTime(20 * MIN)
    h.falls('two')
    h.over('two')
    expect(all.list()[0].since).toBe(Date.now())
    expect(told).toEqual([['game'], [], ['game']])
    expect(stoppedWords(all.list()[0], Date.now() + 3 * 60 * MIN)).toBe('Stopped 3 h ago. It is tried again every half hour.')
  })

  it('hears nothing of one whose place another took', () => {
    const all = makeHelpers()
    const old = all.known('apps', () => {})
    old.runs()
    all.known('apps', () => {}).runs()
    old.over('on its way out')
    expect(all.list().map((h) => h.state)).toEqual(['runs'])
  })

  it('has words for each, with no dash longer than it should be', () => {
    for (const h of Object.values(HELPERS)) expect(`${h.name} ${h.without}`).not.toMatch(/[\u2013\u2014]/)
  })
})

/** Helpers that go as soon as they are there, for as long as `bad` is on. */
function programs() {
  const is = { bad: true, started: 0, out: null as PassThrough | null }
  const start = () => {
    is.started++
    const [stdout, stdin] = [new PassThrough(), new PassThrough()]
    const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough(), kill: () => {} })
    stdin.resume()
    is.out = stdout
    if (is.bad) setTimeout(() => child.emit('exit', 1, null), 10)
    return child as never
  }
  return { is, start }
}
const stands = (id: HelperId) => helpers.list().find((h) => h.id === id)?.state

describe('one that keeps falling over', () => {
  it('the shortcuts\' is left alone after six times, and runs again once it is asked to', async () => {
    const { is, start } = programs()
    const at = madeUp()
    const guard = keyGuard({}, start, makePace(() => at.system))
    expect(stands('keys')).toBe('runs')
    await vi.advanceTimersByTimeAsync(10_010)
    expect(stands('keys')).toBe('runs')
    await vi.advanceTimersByTimeAsync(20 * MIN)
    expect([is.started, stands('keys')]).toEqual([6, 'over'])
    // Behind a locked screen it is not started, and is not called well either.
    at.tell('lock-screen')
    expect(stands('keys')).toBe('over')
    at.tell('unlock-screen')
    expect(is.started).toBe(6)
    is.bad = false
    helpers.again('asked for in Settings', 'keys')
    expect([is.started, stands('keys')]).toEqual([7, 'runs'])
    guard.stop()
    expect(stands('keys')).toBe('rests')
  })

  it('and one that never starts says so with an error and no exit, which had left it for running', async () => {
    const at = madeUp()
    let started = 0
    const guard = keyGuard({}, () => {
      started++
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: () => {} })
      setTimeout(() => child.emit('error', new Error('spawn EACCES')), 5)
      return child as never
    }, makePace(() => at.system))
    await vi.advanceTimersByTimeAsync(20 * MIN)
    expect([started, helpers.list().find((h) => h.id === 'keys')]).toMatchObject([6, { state: 'over', why: 'spawn EACCES' }])
    guard.stop()
  })

  it('the call reader is given up for a break, says so after it, and is well once it has read something', async () => {
    const { is, start } = programs()
    const w = busyWatch(start)
    for (let i = 0; i < 8; i++) {
      w.want(true)
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect([is.started, w.blind(), stands('calls')]).toEqual([4, true, 'over'])
    w.want(false)
    expect(stands('calls')).toBe('over')
    is.bad = false
    // Nothing needs it at that moment, so there is nothing to start.
    helpers.again('the computer woke', 'calls')
    expect([is.started, stands('calls')]).toEqual([4, 'rests'])
    w.want(true)
    expect([is.started, stands('calls')]).toEqual([5, 'runs'])
    w.stop()
  })

  it('what pauses a video, what turns the sound off, the voice and what presses keys: each by its own count', async () => {
    const { is, start } = programs()
    const media = pauser(start)
    media.warm()
    await vi.advanceTimersByTimeAsync(20)
    expect(stands('media')).toBe('over')
    media.cool()
    is.bad = false
    media.warm()
    expect(stands('media')).toBe('runs')
    media.cool()
    expect(stands('media')).toBe('rests')

    is.bad = true
    const voice = speaker(start)
    voice.ready(true)
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(20)
      void voice.say(`one ${i}`)
    }
    expect(stands('talk')).toBe('over')
    is.bad = false
    helpers.again('asked for in Settings', 'talk')
    expect(stands('talk')).toBe('runs')
    voice.ready(false)
    expect(stands('talk')).toBe('rests')

    is.bad = true
    const keys = presser({ start, allowed: () => true, mac: false, there: () => true })
    for (let i = 0; i < 4; i++) {
      keys.ready(true)
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(stands('press')).toBe('over')
    is.bad = false
    helpers.again('asked for in Settings', 'press')
    expect(stands('press')).toBe('runs')
    keys.ready(false)
    expect(stands('press')).toBe('rests')
  })

  it('the sound that is off yet is tried for again: that one matters most', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-helpers-'))
    try {
      const note = join(dir, 'mute.txt')
      writeFileSync(note, 'an output')
      const { is, start } = programs()
      muter(note, start, 1000)
      await vi.advanceTimersByTimeAsync(5 * MIN)
      expect([is.started, stands('mute')]).toEqual([4, 'over'])
      is.bad = false
      helpers.again('the computer woke', 'mute')
      expect([is.started, stands('mute')]).toEqual([5, 'runs'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
