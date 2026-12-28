import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ settled: false, moves: 0, fails: false, up: 120, packaged: true }))
vi.mock('electron', () => ({
  app: {
    get isPackaged() { return h.packaged },
    getPath: () => '/Users/you/Downloads',
    isInApplicationsFolder: () => h.settled,
    moveToApplicationsFolder: () => {
      h.moves++
      if (h.fails) throw new Error('no room')
      return true
    },
  },
}))
vi.mock('node:os', async (real) => ({ ...(await real<typeof import('node:os')>()), uptime: () => h.up }))
vi.mock('./log', () => ({ log: { info: () => {}, warn: () => {} } }))
import { firstAsks, JUST_STARTED_MS, LOGIN_QUESTION, loginDue, placeDue, placeQuestion } from './firstasks'

const NOW = Date.UTC(2026, 11, 28, 9)
const MIN = 60_000

describe('opening at login', () => {
  const x = { asked: {}, fresh: false, on: false, portable: false, upMs: 3 * MIN, now: NOW, lastBeat: NOW - 12 * 60 * MIN }
  it('is asked of somebody who opened it by hand on a computer just started', () => {
    expect(loginDue(x)).toBe(true)
    // An older version kept no heartbeat.
    expect(loginDue({ ...x, lastBeat: null })).toBe(true)
  })
  it('and of nobody else', () => {
    for (const no of [{ asked: { login: NOW } }, { fresh: true }, { on: true }, { portable: true }, { upMs: JUST_STARTED_MS + 1 }, { lastBeat: NOW - MIN }]) expect(loginDue({ ...x, ...no }), JSON.stringify(no)).toBe(false)
  })
})

describe('the move to Applications', () => {
  const x = { asked: {}, bundle: '/Users/you/Downloads/Mayorly.app', downloads: '/Users/you/Downloads', settled: false, writable: true }
  it('is offered where it runs from Downloads, off its disk image, or from where macOS puts one just unpacked', () => {
    expect(placeDue(x)).toBe(true)
    expect(placeDue({ ...x, bundle: '/Volumes/Mayorly 0.1.9/Mayorly.app', writable: false })).toBe(true)
    expect(placeDue({ ...x, bundle: '/private/var/folders/x/T/AppTranslocation/9/d/Mayorly.app', writable: false })).toBe(true)
  })
  it('and never where somebody put it, where it was asked before, or in a run from the code', () => {
    for (const no of [{ settled: true }, { asked: { applications: NOW } }, { bundle: '/Volumes/Work/Apps/Mayorly.app' }, { bundle: '/Users/you/Tools/Mayorly.app' }, { bundle: '/Users/you/Downloads-old/Mayorly.app' }, { bundle: '/Users/you/Downloads/electron' }]) expect(placeDue({ ...x, ...no }), JSON.stringify(no)).toBe(false)
  })
  it('says that the one there goes to the trash, where there is one', () => {
    expect([placeQuestion(true).detail!.includes('trash'), placeQuestion(false).detail!.includes('trash')]).toEqual([true, false])
  })
})

describe('asking', () => {
  let dir = ''
  let exec = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mayorly-asks-'))
    exec = process.execPath
    Object.assign(h, { settled: true, moves: 0, fails: false, up: 120, packaged: true })
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    process.execPath = exec
    rmSync(dir, { recursive: true, force: true })
  })
  const run = (answers: (number | null)[], over: object = {}) => {
    const asked: string[] = []
    const said: string[] = []
    let opens = false
    firstAsks({
      file: join(dir, 'asks.json'), fresh: false, lastBeat: Date.now() - 86_400_000, opens: () => opens,
      ask: async (q) => {
        const a = answers.shift() ?? null
        asked.push(`${q.message}${a === null ? ' (not now)' : ''}`)
        return a
      },
      under: (fn) => fn(), setOpens: () => (opens = true), say: (t) => void said.push(t), ...over,
    })
    return { asked, said, opens: () => opens }
  }
  const kept = () => JSON.parse(readFileSync(join(dir, 'asks.json'), 'utf8')) as object

  it('waits until it is in nobody\'s way, takes a yes, and never asks again', async () => {
    const one = run([null, null, 0])
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(one.asked).toEqual([`${LOGIN_QUESTION.message} (not now)`, `${LOGIN_QUESTION.message} (not now)`, LOGIN_QUESTION.message])
    expect([one.opens(), one.said]).toEqual([true, ['Mayorly opens as you log in']])
    const next = run([0])
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect(next.asked).toEqual([])
  })
  it('takes a no for good', async () => {
    const one = run([1])
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect([one.asked.length, one.opens(), kept()]).toEqual([1, false, { login: expect.any(Number) }])
    expect(run([0]).asked).toEqual([])
  })
  it('asks nothing in a run from the code, or where the file cannot be read and nothing is due', async () => {
    h.packaged = false
    const dev = run([0])
    h.packaged = true
    h.up = 7_200
    writeFileSync(join(dir, 'asks.json'), 'not json')
    const old = run([0])
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect([dev.asked, old.asked]).toEqual([[], []])
  })
  it.runIf(process.platform === 'darwin')('offers the move first, and says so when it does not go', async () => {
    h.settled = false
    h.fails = true
    process.execPath = '/Users/you/Downloads/Mayorly.app/Contents/MacOS/Mayorly'
    const one = run([0, 0])
    await vi.advanceTimersByTimeAsync(5 * MIN)
    expect([one.asked, h.moves, one.said]).toEqual([['Move Mayorly to Applications?'], 1, ['Could not move. Quit Mayorly and drag it to Applications in Finder']])
    expect(kept()).toEqual({ applications: expect.any(Number) })
  })
})
