import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UiMode } from '../shared/bridge'

// The overlay's class on both platforms with Electron stood in for: windows that keep what was done to
// them, and one display. What it tells the page is what a person sees on Windows, the window on a Mac.

const h = vi.hoisted(() => ({ wins: [] as any[], display: { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 } } }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class Contents extends EventEmitter {
    sent: [string, any][] = []
    send(channel: string, x: any) { this.sent.push([channel, structuredClone(x)]) }
    focus() {}
    sendInputEvent() {}
  }
  class BrowserWindow extends EventEmitter {
    webContents = new Contents()
    visible = false
    b: any
    constructor(public opts: any) {
      super()
      this.b = { x: opts.x, y: opts.y, width: opts.width, height: opts.height }
      h.wins.push(this)
    }
    isDestroyed() { return false }
    isVisible() { return this.visible }
    showInactive() { this.visible = true }
    show() { this.visible = true }
    hide() { this.visible = false }
    setBounds(b: any) { this.b = { ...b } }
    getBounds() { return this.b }
    setIgnoreMouseEvents() {}
    setAlwaysOnTop() {}
    moveTop() {}
    setVisibleOnAllWorkspaces() {}
    setFocusable() {}
    focus() {}
    blur() {}
    close() {}
    loadFile() { return Promise.resolve() }
    loadURL() { return Promise.resolve() }
  }
  const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [h.display], getPrimaryDisplay: () => h.display, getDisplayNearestPoint: () => h.display, getCursorScreenPoint: () => ({ x: 5, y: 5 }) })
  screen.setMaxListeners(0)
  return { app: {}, BrowserWindow, screen, powerSaveBlocker: { start: () => 1, stop: () => {} } }
})

const real = process.platform
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(process, 'platform', { value: real, configurable: true })
})

/** `up`: the window has shown and its page has loaded. */
async function overlay(platform: 'win32' | 'darwin', up = true) {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  vi.resetModules()
  h.wins.length = 0
  const { Overlay } = await import('./overlay')
  const o = new Overlay(mkdtempSync(join(tmpdir(), 'mayorly-overlay-')))
  const win = h.wins[0]
  if (up) {
    win.emit('ready-to-show')
    win.webContents.emit('did-finish-load')
    o.setMode('field')
  }
  /** Whether the chore's card shows: in the last layout the page heard, or in its own window. */
  const card = () => (platform === 'win32' ? win.webContents.sent.filter((x: any) => x[0] === 'mayorly:layout').at(-1)?.[1].chore ?? null : h.wins.find((w) => w.opts.title === 'Mayorly chore' && w.visible)?.b ?? null)
  return { o, win, card }
}

describe.each(['win32', 'darwin'] as const)("the chore's card on %s", (platform) => {
  it('comes with the rest, and once whatever was open as the rest began has closed', async () => {
    const plain = await overlay(platform)
    plain.o.setChore(0)
    expect(plain.card()).toBeTruthy()
    for (const mode of ['plus', 'deck', 'capture', 'find', 'switcher'] as UiMode[]) {
      const { o, card } = await overlay(platform)
      o.setMode(mode)
      o.setChore(0)
      expect(card(), mode).toBeNull()
      o.setMode('field')
      expect(card(), mode).toBeTruthy()
      o.setMode(mode)
      expect(card(), `${mode} again`).toBeNull()
    }
  })

  it('comes when a pet that was hidden as the rest began is shown', async () => {
    const { o, card } = await overlay(platform)
    o.toggleVisible()
    o.setChore(0)
    expect(card()).toBeNull()
    o.toggleVisible()
    expect(card()).toBeTruthy()
  })

  it('comes after a launch in the middle of a rest, whichever is ready first, the page or the window', async () => {
    for (const pageFirst of [true, false]) {
      const { o, win, card } = await overlay(platform, false)
      o.setChore(0)
      const steps = [() => o.setMode('field'), () => win.emit('ready-to-show')]
      for (const step of pageFirst ? steps : steps.reverse()) step()
      win.webContents.emit('did-finish-load')
      expect(card(), pageFirst ? 'the page first' : 'the window first').toBeTruthy()
    }
  })

  it('moves with a pet made bigger', async () => {
    const { o, card } = await overlay(platform)
    o.setChore(0)
    const before = card()
    o.setScale(1.6)
    o.setTextSize(1.6)
    expect(card().width).toBeGreaterThan(before.width)
    expect(card()).not.toEqual(before)
  })
})
