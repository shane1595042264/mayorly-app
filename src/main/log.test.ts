import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const app = Object.assign(new EventEmitter(), { getVersion: () => '0.1.0', isPackaged: true })
const shown: string[] = []
class Notification {
  static isSupported = () => true
  constructor(private readonly o: { body: string }) {}
  show() { shown.push(this.o.body) }
}
vi.mock('electron', () => ({ app, Notification }))
type Log = typeof import('./log')

const MIN = 60_000
let ids = 0

/** A page of ours, whose reloads are counted and which dies when it is told to. */
class Page extends EventEmitter {
  id = ++ids
  loads = 0
  gone = false
  tools = false
  constructor(private readonly url = 'file:///Applications/Mayorly.app/out/renderer/index.html') {
    super()
    app.emit('web-contents-created', {}, this)
  }
  getURL() { return this.url }
  isDestroyed() { return this.gone }
  isDevToolsOpened() { return this.tools }
  reload() { this.loads++ }
  die(reason = 'crashed') { app.emit('render-process-gone', {}, this, { reason, exitCode: 5 }) }
  forcefullyCrashRenderer() { this.die('killed') }
  destroy() {
    this.gone = true
    this.emit('destroyed')
  }
}

describe('what falls over', () => {
  let dir = ''
  let log: Log
  let faults: unknown[] = []
  const listeners = { caught: process.listeners('uncaughtException'), refused: process.listeners('unhandledRejection') }
  const text = () => readFileSync(join(dir, 'logs', 'mayorly.log'), 'utf8')

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.resetModules()
    dir = mkdtempSync(join(tmpdir(), 'mayorly-log-'))
    app.removeAllListeners()
    shown.length = 0
    faults = []
    for (const m of ['error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {})
    log = await import('./log')
    log.installLog(dir)
  })
  afterEach(() => {
    // Those of the log are the last ones on.
    for (const [on, was] of [['uncaughtException', listeners.caught], ['unhandledRejection', listeners.refused]] as const) {
      for (const l of process.listeners(on as 'uncaughtException')) if (!(was as unknown[]).includes(l)) process.off(on, l)
    }
    vi.restoreAllMocks()
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })
  const listen = () => log.onFault((f) => void faults.push(f))

  it('has a page that dies back at once three times, and then again and again, slower', () => {
    listen()
    const hud = new Page()
    for (let i = 1; i <= 3; i++) {
      hud.die()
      expect(hud.loads).toBe(i)
    }
    expect(shown).toEqual([])
    // The fourth: said once, and tried again in a minute.
    hud.die()
    expect(hud.loads).toBe(3)
    expect(shown).toHaveLength(1)
    vi.advanceTimersByTime(MIN)
    expect(hud.loads).toBe(4)
    for (const wait of [2, 4, 8, 10, 10]) {
      const was = hud.loads
      hud.die()
      vi.advanceTimersByTime(wait * MIN - 1)
      expect(hud.loads).toBe(was)
      vi.advanceTimersByTime(1)
      expect(hud.loads).toBe(was + 1)
    }
    expect(shown).toHaveLength(1)
    expect(faults).toHaveLength(9)
    expect(faults[0]).toEqual({ kind: 'page', page: 'hud', reason: 'crashed' })
  })

  it('counts from none again for one that was well for five minutes, and each page by itself', () => {
    const [hud, drawer] = [new Page(), new Page('file:///x/index.html?drawer=1')]
    for (let i = 0; i < 3; i++) hud.die()
    drawer.die()
    expect(drawer.loads).toBe(1)
    vi.advanceTimersByTime(5 * MIN + 1)
    hud.die()
    expect(hud.loads).toBe(4)
    expect(shown).toEqual([])
  })

  it('leaves alone what closed by itself, and what is no more once its time comes', () => {
    listen()
    const [hud, ask] = [new Page(), new Page('file:///x/index.html?answer')]
    hud.die('clean-exit')
    expect(hud.loads).toBe(0)
    expect(faults).toEqual([])
    for (let i = 0; i < 4; i++) ask.die()
    ask.destroy()
    vi.advanceTimersByTime(MIN)
    expect(ask.loads).toBe(3)
  })

  it('ends a page that hangs and loads it again, unless it comes to by itself', () => {
    listen()
    const hud = new Page()
    hud.emit('unresponsive')
    vi.advanceTimersByTime(10_000)
    hud.emit('responsive')
    vi.advanceTimersByTime(MIN)
    expect(hud.loads).toBe(0)
    hud.emit('unresponsive')
    vi.advanceTimersByTime(15_000)
    expect(hud.loads).toBe(1)
    // Told once, as what it was.
    expect(faults).toEqual([{ kind: 'hung', page: 'hud' }])
    expect(text()).toContain('hud hangs')
    // Somebody looks at it in the developer tools.
    hud.tools = true
    hud.emit('unresponsive')
    vi.advanceTimersByTime(MIN)
    expect(hud.loads).toBe(1)
  })

  it('hands on an error nobody caught, also one from before anybody listened', () => {
    const [thrown, refused] = [new Error('dishes'), new Error('ferns')]
    process.emit('uncaughtException', thrown)
    listen()
    process.emit('unhandledRejection', refused, Promise.resolve())
    app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 1 })
    expect(faults).toEqual([{ kind: 'error', error: thrown, down: true }, { kind: 'error', error: refused, down: false }, { kind: 'child', type: 'GPU', reason: 'crashed' }])
    expect(text()).toMatch(/ fatal uncaughtException Error: dishes/)
  })

  it('goes on when what listens falls over itself', () => {
    log.onFault(() => { throw new Error('no') })
    const hud = new Page()
    hud.die()
    expect(hud.loads).toBe(1)
  })
})

describe('the pages by name', () => {
  it('goes by the word each is opened with', async () => {
    const { pageOf } = await import('./log')
    expect(['file:///x/index.html', 'file:///x/index.html?caption=1', 'http://localhost:5173?drawer', 'file:///x/mic.html', 'file:///x/index.html?Call%20the%20dentist', ''].map(pageOf)).toEqual(['hud', 'caption', 'drawer', 'mic', 'hud', 'hud'])
  })
})
