import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crashReport, type CrashConsent, type CrashReport } from '../shared/crash'
import type { CrashAnswer } from './crashes'

vi.mock('electron', () => ({ app: { on: () => {}, getVersion: () => '0.1.0' }, Notification: class {} }))
const { CRASH_ANSWERS, crashQuestion, faultReport, makeCrashes } = await import('./crashes')

const BUILD = { version: '0.1.300', commit: '4c9a1f3' }
const MIN = 60_000
const DAY = 86_400_000

let dir = ''
let consent: CrashConsent
let answer: CrashAnswer | null
let asked: CrashReport[] = []
let out: CrashReport[] = []
/** What the server says; 0 for no network. */
let status = 200
const file = () => join(dir, 'crashes.json')
const start = (api = 'http://api.test') => makeCrashes({
  file: file(), build: BUILD, platform: 'mac', api, consent: () => consent, setConsent: (c) => void (consent = c),
  ask: async (r) => {
    asked.push(r)
    return answer
  },
})
/** An error out of a function of that name, whose message has a title in it. */
const error = (fn = 'run') => Object.assign(new TypeError('call the dentist'), { stack: `TypeError: call the dentist\n    at ${fn} (file:///Users/pat.fern/index.js:1:2)` })
const broke = (fn?: string) => ({ kind: 'error' as const, error: error(fn), down: true })
const names = (list: CrashReport[]) => list.map((r) => /at (\w+)/.exec(r.stack)?.[1])
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28, 9) })
  dir = mkdtempSync(join(tmpdir(), 'mayorly-crashes-'))
  consent = 'ask'
  answer = null
  asked = []
  out = []
  status = 200
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!status) throw new TypeError('fetch failed')
    expect(url).toBe('http://api.test/crash')
    // Nothing that says who it is.
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    if (status === 200) out.push(JSON.parse(init.body as string) as CrashReport)
    return new Response('{}', { status })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('the first crash', () => {
  it('asks, and sends nothing before that', async () => {
    const c = start()
    c.heard(broke())
    expect(asked).toEqual([])
    await wait(5_000)
    expect(asked).toEqual([crashReport(error(), BUILD, 'mac')])
    expect(out).toEqual([])
    // No moment for it: asked again later on.
    await wait(15 * MIN)
    expect(asked).toHaveLength(2)
  })

  it('answered Always sends it and every later one, and never asks again', async () => {
    answer = 'always'
    const c = start()
    c.heard(broke('run'))
    await wait(5_000)
    expect(consent).toBe('always')
    c.heard(broke('pull'))
    await wait(5_000)
    expect(names(out)).toEqual(['run', 'pull'])
    expect(asked).toHaveLength(1)
    expect(JSON.stringify(out)).not.toMatch(/dentist|pat|fern/)
  })

  it('answered This once sends that one, and asks again a week later at the earliest', async () => {
    answer = 'once'
    const c = start()
    c.heard(broke('run'))
    await wait(5_000)
    c.heard(broke('pull'))
    await wait(6 * DAY)
    expect([names(out), asked.length, consent]).toEqual([['run'], 1, 'ask'])
    await wait(DAY + 15 * MIN)
    expect([names(out), asked.length]).toEqual([['run', 'pull'], 2])
  })

  it('answered No throws away what there was, and nothing is kept from then on', async () => {
    answer = 'no'
    const c = start()
    c.heard(broke('run'))
    await wait(5_000)
    expect(consent).toBe('never')
    expect(readFileSync(file(), 'utf8')).not.toContain('at run')
    c.heard(broke('pull'))
    await wait(30 * DAY)
    expect([out, asked.length]).toEqual([[], 1])
    expect(readFileSync(file(), 'utf8')).not.toContain('at pull')
  })

  it('is one somebody saw: what came back by itself waits for a yes to something else', async () => {
    const c = start()
    c.heard({ ...broke('poll'), down: false })
    c.heard({ kind: 'child', type: 'GPU', reason: 'crashed' })
    await wait(DAY)
    expect(asked).toEqual([])
    answer = 'always'
    c.heard(broke('run'))
    await wait(5_000)
    expect(names(asked)).toEqual(['run'])
    expect(out).toHaveLength(3)
  })
})

describe('what waits', () => {
  it('goes out once there is a network again, also after Mayorly was closed', async () => {
    consent = 'always'
    status = 0
    start().heard(broke())
    await wait(20 * MIN)
    expect(readdirSync(dir)).toEqual(['crashes.json'])
    expect(readFileSync(file(), 'utf8')).not.toMatch(/dentist|pat|fern/)
    vi.clearAllTimers()
    const c = start()
    c.start()
    status = 500
    await wait(MIN)
    expect(out).toEqual([])
    status = 200
    await wait(15 * MIN)
    expect(names(out)).toEqual(['run'])
    // Nothing is left of it but that it went.
    expect(JSON.parse(readFileSync(file(), 'utf8'))).toMatchObject({ waiting: [], sent: [{ at: Date.now() }] })
  })

  it('is not sent again where the server will never take it', async () => {
    consent = 'always'
    status = 400
    const c = start()
    c.heard(broke())
    await wait(5_000)
    status = 200
    await wait(DAY)
    expect(out).toEqual([])
  })

  it('is eight at most, and two weeks', async () => {
    const c = start()
    for (const n of 'abcdefghij') c.heard(broke(n))
    const waiting = () => (JSON.parse(readFileSync(file(), 'utf8')) as { waiting: { report: CrashReport }[] }).waiting.map((w) => w.report)
    expect(names(waiting())).toEqual([...'cdefghij'])
    await wait(14 * DAY + 20 * MIN)
    expect(existsSync(file())).toBe(false)
    expect(out).toEqual([])
  })

  it('is one for each crash a day, and five a day', async () => {
    consent = 'always'
    const c = start()
    for (let i = 0; i < 20; i++) {
      c.heard(broke('run'))
      await wait(10_000)
    }
    expect(out).toHaveLength(1)
    for (const n of 'abcdefg') c.heard(broke(n))
    await wait(MIN)
    expect(names(out)).toEqual(['run', 'a', 'b', 'c', 'd'])
    await wait(DAY)
    expect(names(out)).toEqual(['run', 'a', 'b', 'c', 'd', 'e', 'f', 'g'])
  })

  it('is nothing out of a file that is no list of reports', async () => {
    consent = 'always'
    for (const raw of ['', 'null', '[]', '{"waiting":7,"sent":{}}', JSON.stringify({ waiting: [null, { at: 1 }, { report: { version: 'dishes' }, at: 1 }, { report: { ...BUILD, platform: 'mac', name: 'Call the dentist', stack: 'the ferns' }, at: Date.now(), ask: true }], sent: [], askedAt: 'x' })]) {
      out = []
      writeFileSync(file(), raw)
      const c = start()
      await c.look()
      expect(JSON.stringify(out)).not.toMatch(/dentist|ferns|dishes/)
      expect(out).toHaveLength(raw.includes('ferns') ? 1 : 0)
      rmSync(file(), { force: true })
    }
  })
})

describe('one from a page', () => {
  const report = () => crashReport(error('draw'), BUILD, 'mac')

  it('waits for the card it is on, and the question only comes when nobody sent it there', async () => {
    const c = start()
    expect(await c.crashed(report())).toBe('waits')
    await wait(MIN)
    expect(asked).toEqual([])
    await wait(15 * MIN)
    expect(names(asked)).toEqual(['draw'])
  })

  it('goes out as somebody presses Send, whatever the setting, and asks nothing more', async () => {
    for (const how of ['ask', 'never'] as const) {
      out = []
      rmSync(file(), { force: true })
      consent = how
      const c = start()
      expect(await c.crashed(report())).toBe(how === 'ask' ? 'waits' : 'off')
      expect(await c.crashed(report(), true)).toBe('sent')
      expect(names(out)).toEqual(['draw'])
      expect(await c.crashed(report(), true)).toBe('sent')
      expect(out).toHaveLength(1)
      await wait(DAY)
      expect(asked).toEqual([])
    }
  })

  it('that was sent with no network goes out later', async () => {
    status = 0
    const c = start()
    expect(await c.crashed(report(), true)).toBe('waits')
    status = 200
    await wait(15 * MIN)
    expect(names(out)).toEqual(['draw'])
  })

  it('goes by itself where every one does', async () => {
    consent = 'always'
    const c = start()
    expect(await c.crashed(report())).toBe('sent')
    await wait(5_000)
    expect(names(out)).toEqual(['draw'])
  })

  it('is made again out of what it holds, and is nothing where there is nowhere to send it', async () => {
    consent = 'always'
    const c = start()
    await c.crashed({ ...report(), message: 'call the dentist', stack: `call the dentist\n${report().stack}` })
    await wait(5_000)
    expect(JSON.stringify(out)).not.toMatch(/dentist/)
    expect(await c.crashed('dishes', true)).toBe('off')
    const none = start('')
    expect(await none.crashed(report(), true)).toBe('off')
    none.heard(broke())
    await wait(DAY)
    expect(out).toHaveLength(1)
  })
})

describe('what the shell hears', () => {
  const of = (f: Parameters<typeof faultReport>[0]) => faultReport(f, BUILD, 'windows')
  it('is told by the page and why it went', () => {
    expect(of({ kind: 'page', page: 'hud', reason: 'crashed' })).toEqual({ ask: true, report: { ...BUILD, platform: 'windows', name: 'PageCrashed', stack: 'at page.hud (index.html:1)' } })
    expect(of({ kind: 'page', page: 'drawer', reason: 'launch-failed' })?.report.name).toBe('PageLaunchFailed')
    expect(of({ kind: 'hung', page: 'hud' })?.report.name).toBe('PageHung')
    expect(of({ kind: 'child', type: 'Utility', reason: 'crashed' })).toMatchObject({ ask: false, report: { name: 'UtilityCrashed' } })
  })
  it('is no crash where the person or the system ended it, or where nothing says what it was', () => {
    for (const reason of ['killed', 'clean-exit', 'memory-eviction']) expect(of({ kind: 'page', page: 'hud', reason })).toBeNull()
    expect(of({ kind: 'error', error: 'call the dentist', down: true })).toBeNull()
  })
})

describe('the question', () => {
  it('has all of the report in it, and an answer for each button', () => {
    const q = crashQuestion(crashReport(error(), BUILD, 'mac'))
    expect(q.detail).toContain('Mayorly 0.1.300 (4c9a1f3), macOS\nTypeError\n  at run (index.js:1:2)')
    expect(q.buttons).toHaveLength(CRASH_ANSWERS.length)
    // Esc is no yes.
    expect(CRASH_ANSWERS[q.cancelId]).toBe('no')
    expect(q.message + q.detail).not.toMatch(/\u2014/)
  })
})
