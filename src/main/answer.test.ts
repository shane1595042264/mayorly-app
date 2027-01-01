import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC } from '../shared/bridge'

// The window of Ask AI with Electron stood in for: one that keeps what was done to it, on one display. What its page says of
// its height is said here by hand.

const h = vi.hoisted(() => ({ wins: [] as any[], on: {} as Record<string, (...a: any[]) => void>, still: false }))
vi.mock('./log', () => ({ log: { info() {}, warn() {}, error() {} } }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { sent: [] as any[], send(channel: string, x: unknown) { this.sent.push([channel, structuredClone(x)]) }, focus() {}, setWindowOpenHandler() {} })
    seen = false
    held = false
    gone = false
    b: any
    constructor(public opts: any) {
      super()
      this.b = { x: opts.x, y: opts.y, width: opts.width, height: opts.height }
      h.wins.push(this)
    }
    isDestroyed() { return this.gone }
    destroy() { this.gone = true; this.emit('closed') }
    isVisible() { return this.seen }
    isFocused() { return this.held }
    showInactive() { this.seen = true }
    show() { this.seen = true }
    focus() { this.held = true }
    hide() { this.seen = this.held = false }
    setBounds(b: any) { this.b = { ...b }; this.emit('resize') }
    getBounds() { return this.b }
    setAlwaysOnTop() {}
    moveTop() {}
    setVisibleOnAllWorkspaces() {}
    loadFile() { return Promise.resolve() }
    loadURL() { return Promise.resolve() }
  }
  const area = { x: 0, y: 33, width: 1280, height: 799 }
  return {
    BrowserWindow,
    clipboard: { writeText() {} }, shell: { openExternal() {} },
    screen: Object.assign(new EventEmitter(), { getAllDisplays: () => [{ workArea: area }] }),
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: h.still }) },
    ipcMain: { handle() {}, on: (channel: string, f: (...a: any[]) => void) => (h.on[channel] = f) },
  }
})
import { makeAnswers } from './answer'

const AREA = { x: 0, y: 33, width: 1280, height: 799 }
function up(place: 'window' | 'panel' = 'window') {
  const dataDir = mkdtempSync(join(tmpdir(), 'mayorly-answer-'))
  const heard: boolean[] = []
  let end: (r: any) => void = () => {}
  let tell: (b: any) => void = () => {}
  const w = makeAnswers({
    dataDir, home: () => AREA, free: () => 'left', tz: () => 'UTC', how: () => ({ web: true, screen: false }), look: async () => 'no screen in a test',
    answer: (_q, t) => ((tell = t), new Promise((r) => (end = r))),
    about: () => ({ canSay: false, hears: true, text: 1, sound: false, who: { pick: '', with: 'better', plans: [], keys: [], screen: 'off', sees: null, place, round: [], by: 'order', next: null } }),
    listen: (on) => heard.push(on), set() {}, check() {}, letSee() {}, setUp() {}, read: () => null, reads: () => false, keys() {}, changed() {}, tell() {}, covered: () => false, dark: () => false, immersive: () => false, under() {},
  })
  const win = () => h.wins.at(-1)
  return {
    w, dataDir, heard, win,
    fits: (height: number) => h.on[IPC.askFit]({ sender: win().webContents }, height),
    does: (what: string) => h.on[IPC.askDo]({}, what),
    types: (text: string) => h.on[IPC.askText]({}, text),
    writes: (text: string) => tell({ kind: 'text', text }),
    ends: () => end({ model: 'x', ms: 1, inputTokens: 1, outputTokens: 1, searches: 0, end: 'whole' }),
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 29, 12) })
  h.wins.length = 0
  h.still = false
})
afterEach(() => vi.useRealTimers())

describe('the window of Ask AI', () => {
  it('comes up as one line with the cursor in it, and grows with the answer from where it is', async () => {
    const a = up()
    a.w.open()
    await vi.advanceTimersByTimeAsync(20)
    expect(a.win().seen).toBe(false)
    a.fits(58)
    expect([a.win().seen, a.win().held, a.win().b]).toEqual([true, true, { x: 340, y: 177, width: 600, height: 58 }])
    a.types('how far is the sun')
    a.fits(150)
    const heights: number[] = []
    for (let i = 0; i < 14; i++) {
      await vi.advanceTimersByTimeAsync(17)
      heights.push(a.win().b.height)
    }
    expect(heights[0]).toBeGreaterThan(58)
    expect(heights[0]).toBeLessThan(150)
    expect(heights).toEqual([...heights].sort((x, y) => x - y))
    expect(a.win().b).toEqual({ x: 340, y: 177, width: 600, height: 150 })
    // A long answer: most of the screen, and the rest is scrolled to.
    a.fits(4000)
    await vi.advanceTimersByTimeAsync(400)
    expect(a.win().b).toMatchObject({ y: 177, height: 527 })
    // None of that was anybody's doing, so nothing is kept of it.
    expect(() => readFileSync(join(a.dataDir, 'answer.json'))).toThrow()
  })

  it('jumps where somebody wants no motion', async () => {
    h.still = true
    const a = up()
    a.w.open()
    a.fits(58)
    a.fits(220)
    expect(a.win().b.height).toBe(220)
  })

  it('says when it gives the keyboard back, and not where a click somewhere else took it before', async () => {
    const { gaveBack } = await import('./keyback')
    const a = up()
    const open = async () => {
      a.w.open()
      a.fits(58)
      await vi.advanceTimersByTimeAsync(1000)
    }
    await open()
    a.w.close()
    const at = gaveBack()
    expect(at).toBe(Date.now())
    await open()
    a.win().held = false
    a.w.close()
    expect(gaveBack()).toBe(at)
  })

  it('goes when it is left with nothing written and nothing asked, and stays with either', async () => {
    const a = up()
    const open = async () => {
      a.w.open()
      a.fits(58)
      await vi.advanceTimersByTimeAsync(1000)
    }
    await open()
    a.win().emit('blur')
    expect([a.win().seen, a.heard.at(-1)]).toEqual([false, false])
    await open()
    a.does('writes')
    a.win().emit('blur')
    expect(a.win().seen).toBe(true)
    // All of it taken out again.
    a.does('empty')
    a.win().emit('blur')
    expect(a.win().seen).toBe(false)
    await open()
    a.types('how far is the sun')
    a.win().emit('blur')
    expect(a.win().seen).toBe(true)
    // The keyboard coming and going as it comes up is no leaving.
    a.w.close()
    a.w.open()
    a.fits(58)
    a.win().emit('blur')
    expect(a.win().seen).toBe(true)
  })

  it('stays where it was put, also in the middle of growing, and the line keeps its height', async () => {
    const a = up()
    a.w.open()
    a.fits(58)
    await vi.advanceTimersByTimeAsync(500)
    a.win().setBounds({ x: 100, y: 500, width: 700, height: 300 })
    await vi.advanceTimersByTimeAsync(400)
    expect(JSON.parse(readFileSync(join(a.dataDir, 'answer.json'), 'utf8'))).toEqual({ x: 100, y: 500, width: 700, height: null })
    a.types('how far is the sun')
    a.fits(200)
    await vi.advanceTimersByTimeAsync(400)
    expect(a.win().b).toEqual({ x: 100, y: 500, width: 700, height: 200 })
    a.fits(260)
    await vi.advanceTimersByTimeAsync(50)
    a.win().setBounds({ ...a.win().b, x: 40 })
    await vi.advanceTimersByTimeAsync(600)
    expect(a.win().b).toEqual({ x: 40, y: 500, width: 700, height: 260 })
    // Closed and opened again it is the line again, there.
    a.w.close()
    a.fits(58)
    a.w.open()
    a.fits(58)
    await vi.advanceTimersByTimeAsync(400)
    expect(a.win().b).toEqual({ x: 40, y: 500, width: 700, height: 58 })
  })

  it('asked out loud it takes no keyboard and never goes by itself', async () => {
    const a = up()
    a.w.ask('how far is the sun', null)
    a.fits(150)
    await vi.advanceTimersByTimeAsync(1000)
    expect([a.win().seen, a.win().held]).toEqual([true, false])
    a.win().emit('blur')
    a.writes('About 150 million km.')
    a.ends()
    await vi.advanceTimersByTimeAsync(100)
    expect(a.win().seen).toBe(true)
  })

  it('down the side it is as tall as the screen, whatever is in it, and stays when it is left', async () => {
    const a = up('panel')
    a.w.open()
    a.fits(120)
    await vi.advanceTimersByTimeAsync(1000)
    expect(a.win().b).toEqual({ x: 0, y: 33, width: 430, height: 799 })
    a.win().emit('blur')
    expect(a.win().seen).toBe(true)
  })
})
