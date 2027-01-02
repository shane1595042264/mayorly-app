import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UiMode } from '../shared/bridge'

// The overlay's class on both platforms with Electron stood in for: windows that keep what was done to
// them, and one display. What it tells the page is what a person sees on Windows, the window on a Mac.

const h = vi.hoisted(() => ({ wins: [] as any[], cursor: { x: 5, y: 5 }, display: { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 }, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 } } }))
vi.mock('./pace', () => ({ pace: { away: () => false } }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class Contents extends EventEmitter {
    sent: [string, any][] = []
    send(channel: string, x: any) { this.sent.push([channel, structuredClone(x)]) }
    focus() {}
    made: string[] = []
    sendInputEvent(e: any) { this.made.push(e.type) }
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
    /** Electron takes whole numbers alone here, and what rounding makes of -0.3 is none to it. */
    setPosition(x: number, y: number) {
      for (const [i, n] of [x, y].entries()) if (!Number.isInteger(n) || Object.is(n, -0)) throw new TypeError(`Error processing argument at index ${i}, conversion failure from `)
      this.b = { ...this.b, x, y }
      this.emit('move')
    }
    ignores = false
    setIgnoreMouseEvents(on: boolean) { this.ignores = on }
    setAlwaysOnTop() {}
    moveTop() {}
    setVisibleOnAllWorkspaces() {}
    setFocusable() {}
    held = false
    isFocused() { return this.held }
    focus() { this.held = true }
    blur() { this.held = false }
    close() {}
    loadFile() { return Promise.resolve() }
    loadURL() { return Promise.resolve() }
  }
  const screen = Object.assign(new EventEmitter(), { getAllDisplays: () => [h.display], getPrimaryDisplay: () => h.display, getDisplayNearestPoint: () => h.display, getCursorScreenPoint: () => ({ ...h.cursor }) })
  screen.setMaxListeners(0)
  return { app: new EventEmitter().setMaxListeners(0), BrowserWindow, screen, powerSaveBlocker: { start: () => 1, stop: () => {} } }
})

const real = process.platform
beforeEach(() => {
  vi.useFakeTimers()
  h.cursor = { x: 5, y: 5 }
})
afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(process, 'platform', { value: real, configurable: true })
})

/** `up`: the window has shown and its page has loaded. */
async function overlay(platform: 'win32' | 'darwin' | 'linux', up = true) {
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

describe.each(['win32', 'darwin', 'linux'] as const)("the chore's card on %s", (platform) => {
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

  it('is an alarm: over Immersive and with the HUD hidden too, where it is a window of its own', async () => {
    const { o, card } = await overlay(platform)
    o.toggleVisible()
    o.setChore(0, true)
    expect(!!card()).toBe(platform !== 'win32')
    o.setDark(true)
    expect(card()).toBeNull()
    o.setDark(false)
    // Answered, and a chore after it: that waits like any other.
    o.setChore(0)
    expect(card()).toBeNull()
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

describe("a Mac's tomato carried by the page", () => {
  it('takes the window along, stays held while the hand is still, and is put down where it let go', async () => {
    const { o, win } = await overlay('darwin')
    const before = { ...win.getBounds() }
    const held = () => win.webContents.sent.filter((x: any) => x[0] === 'mayorly:layout').at(-1)?.[1]
    const heard = win.webContents.sent.length
    o.carryBy(-300, -200, false)
    vi.advanceTimersByTime(2000)
    o.carryBy(-400, -250, false)
    expect(win.getBounds()).toEqual({ ...before, x: before.x - 400, y: before.y - 250 })
    const during = held()
    o.carryBy(-400, -250, true)
    vi.advanceTimersByTime(2000)
    expect(win.getBounds()).toEqual({ ...before, x: before.x - 400, y: before.y - 250 })
    expect(held()).not.toEqual(during)
    expect(win.webContents.sent.length).toBeGreaterThan(heard)
    // The next one is counted from where it stands now.
    o.carryBy(10, 0, true)
    expect(win.getBounds().x).toBe(before.x - 390)
  })

  // On 2027-01-02 it got to the very edge with a fraction of a pixel to spare, and the step ended in an error.
  it('goes to the very edge of a screen, whatever fraction of a pixel the hand is at', async () => {
    for (const rest of [0, 0.2, 0.49, 0.5, 0.8]) {
      const { o, win } = await overlay('darwin')
      const { x, y } = win.getBounds()
      o.carryBy(-x - rest, -y - rest, false)
      expect(Object.is(win.getBounds().x, rest > 0.5 ? -1 : 0), String(rest)).toBe(true)
      o.carryBy(-x - rest, -y - rest, true)
      // Put down there, it is carried on from there.
      vi.advanceTimersByTime(2000)
      const at = win.getBounds().x
      o.carryBy(30, 0, true)
      expect(win.getBounds().x).toBe(at + 30)
    }
  })

  it('has the pointer to itself from the press on: a made-up move says no button is down, and let go of it', async () => {
    const { o, win } = await overlay('darwin')
    const made = win.webContents.made
    /** The pointer goes over the tomato for a while, a step at every look the shell takes. */
    const over = (looks: number) => {
      const b = win.getBounds()
      for (let i = 0; i < looks; i++) {
        h.cursor = { x: b.x + b.width - 30 - (i % 7), y: b.y + b.height - 30 }
        vi.advanceTimersByTime(40)
      }
    }
    over(20)
    expect(made).toContain('mouseMove')
    made.length = 0
    o.setHeld(true)
    over(50)
    o.carryBy(-3, 0, false)
    over(50)
    // A hand that has it and holds still for a good while still has it.
    vi.advanceTimersByTime(15_000)
    expect(made).toEqual([])
    expect(win.ignores).toBe(false)
    o.carryBy(-60, 0, false)
    o.carryBy(-60, 0, true)
    o.setHeld(false)
    vi.advanceTimersByTime(1000)
    over(20)
    expect(made).toContain('mouseMove')
    // One whose end never came does not leave the pet deaf to the pointer.
    o.setHeld(true)
    made.length = 0
    vi.advanceTimersByTime(25_000)
    over(20)
    expect(made).toContain('mouseMove')
  })
})

describe('the stats over the tomato', () => {
  it('have room in a Mac\'s window while the eye break is on, and the tomato does not move for it', async () => {
    const { o, win } = await overlay('darwin')
    const before = win.getBounds()
    o.setWorn({ over: true })
    const with_ = win.getBounds()
    expect(with_).toEqual({ ...before, y: before.y - 30, height: before.height + 30 })
    // A bigger pet has bigger ones, and the room goes with them.
    o.setScale(1.5)
    expect(win.getBounds().height).toBe(Math.ceil(102 * 1.5) + 24)
    o.setScale(1)
    o.setWorn({ over: false })
    expect(win.getBounds()).toEqual(before)
  })

  it('and the AI plans\' bars under it have theirs, each by itself', async () => {
    const { o, win } = await overlay('darwin')
    const before = win.getBounds()
    o.setWorn({ under: 4 })
    // It stood 28 from the foot of the screen, 16 of them its own to give: it comes up by the rest.
    expect(win.getBounds()).toEqual({ ...before, y: before.y - 50, height: before.height + 66 })
    o.setWorn({ over: true })
    expect(win.getBounds()).toEqual({ ...before, y: before.y - 80, height: before.height + 96 })
    o.setWorn({ under: 0 })
    o.setWorn({ over: false })
    expect(win.getBounds()).toEqual(before)
  })

  it('are told to the page on Windows at once, which has the room already', async () => {
    const { o, win } = await overlay('win32')
    const bounds = win.getBounds()
    const told = win.webContents.sent.length
    o.setWorn({ over: true })
    expect(win.getBounds()).toEqual(bounds)
    expect(win.webContents.sent.length).toBe(told + 1)
    o.setWorn({ over: true })
    expect(win.webContents.sent.length).toBe(told + 1)
  })

  it('leave what lies beside them on a Mac to be clicked, once the pointer rests there, and never the tomato', async () => {
    const { o, win } = await overlay('darwin')
    o.setWorn({ over: true })
    const b = win.getBounds()
    const rest = async (x: number, y: number) => {
      h.cursor = { x, y }
      await vi.advanceTimersByTimeAsync(400)
      return win.ignores
    }
    // Over the sign's column, higher than anything in it.
    expect(await rest(b.x + 40, b.y + 10)).toBe(true)
    // On its way from there to the tomato the first look at it takes the pointer again.
    h.cursor = { x: b.x + 60, y: b.y + 12 }
    await vi.advanceTimersByTimeAsync(45)
    expect(win.ignores).toBe(false)
    // On the eye, the tomato, the sign, and off the pet.
    expect(await rest(b.x + b.width - 36, b.y + 20)).toBe(false)
    expect(await rest(b.x + b.width - 36, b.y + b.height - 30)).toBe(false)
    expect(await rest(b.x + 60, b.y + b.height - 30)).toBe(false)
    expect(await rest(300, 300)).toBe(false)
    // Without the eye there is no such place.
    o.setWorn({ over: false })
    const plain = win.getBounds()
    expect(await rest(plain.x + 40, plain.y + 10)).toBe(false)
  })
})

describe("voice's board", () => {
  const board = (until: number) => ({ kind: 'choose' as const, says: 'Which one?', options: [{ title: 'Report', where: 'LEG', color: '#fff' }], until, ms: 8000 })
  const heard = (w: any) => w.webContents.sent.filter((x: any) => x[0] === 'mayorly:effect').map((x: any) => x[1].board?.says ?? null)

  it('is drawn by the overlay on Windows, and by a window of its own on a Mac, which stays for as long as there is time to answer', async () => {
    const pc = await overlay('win32')
    pc.o.voice(board(Date.now() + 8000))
    pc.o.voice(null)
    expect([heard(pc.win), h.wins.filter((w) => w.opts.title === 'Mayorly effects').length]).toEqual([['Which one?', null], 0])

    const mac = await overlay('darwin')
    // Nothing up, nothing to end: no window is made for that.
    mac.o.voice(null)
    expect(h.wins.some((w) => w.opts.title === 'Mayorly effects')).toBe(false)
    mac.o.voice(board(Date.now() + 8000))
    const fx = h.wins.find((w) => w.opts.title === 'Mayorly effects')
    expect([heard(mac.win), heard(fx), fx.opts.focusable]).toEqual([[], [], false])
    fx.webContents.emit('did-finish-load')
    expect([heard(fx), fx.visible]).toEqual([['Which one?'], true])
    vi.advanceTimersByTime(7000)
    expect(fx.visible).toBe(true)
    // Answered in time, or not: it goes.
    mac.o.voice(null)
    expect(heard(fx)).toEqual(['Which one?', null])
    vi.advanceTimersByTime(8000)
    expect(fx.visible).toBe(false)
  })

  it('comes up in a window of its own on Windows too while the HUD is hidden, and is never up in both', async () => {
    const { o, win } = await overlay('win32')
    const fx = () => h.wins.find((w) => w.opts.title === 'Mayorly effects')
    o.toggleVisible()
    o.voice(board(Date.now() + 8000))
    expect([heard(win), fx().opts.focusable]).toEqual([[null], false])
    fx().webContents.emit('did-finish-load')
    expect([heard(fx()), fx().visible, win.visible]).toEqual([['Which one?'], true, false])
    // The HUD is shown again with the question still up: the next one is the overlay's, and the window's is over.
    o.toggleVisible()
    o.voice({ ...board(Date.now() + 8000), says: 'Clear Report?' })
    expect([heard(win).at(-1), heard(fx()).at(-1)]).toEqual(['Clear Report?', null])
    // And the other way round. Answered, it is over in both.
    o.toggleVisible()
    o.voice(board(Date.now() + 8000))
    expect([heard(win).at(-1), heard(fx()).at(-1)]).toEqual([null, 'Which one?'])
    o.voice(null)
    expect([heard(win).at(-1), heard(fx()).at(-1)]).toEqual([null, null])
  })

  it('never comes up when it was over before its window had loaded', async () => {
    const { o } = await overlay('darwin')
    o.voice(board(Date.now() + 8000))
    o.voice(null)
    const fx = h.wins.find((w) => w.opts.title === 'Mayorly effects')
    fx.webContents.emit('did-finish-load')
    expect([heard(fx), fx.visible]).toEqual([[], false])
    o.voice(board(Date.now() + 8000))
    expect([heard(fx), fx.visible]).toEqual([['Which one?'], true])
  })
})

describe('lightning', () => {
  const bolt = { moment: 'switch', style: 'lightning', color: '#5aa9ff', kicker: 'Switched to', title: 'Water the ferns' } as const
  const sent = () => h.wins.flatMap((w) => w.webContents.sent).filter((x: any) => x[0] === 'mayorly:effect' && x[1].kind === 'impact').map((x: any) => x[1])

  it('is told how it comes down, another way each time, and where the pointer is', async () => {
    const { o } = await overlay('win32')
    h.cursor = { x: h.display.workArea.x + 40, y: h.display.workArea.y + 60 }
    for (let i = 0; i < 6; i++) o.impact(bolt, true)
    const strikes = sent().map((e: any) => e.strike)
    expect(strikes).toHaveLength(6)
    for (const [i, s] of strikes.entries()) {
      expect(s).toMatchObject({ pointer: { x: 40, y: 60 }, frames: [] })
      if (i) expect(s.kind).not.toBe(strikes[i - 1].kind)
    }
    o.impact({ ...bolt, style: 'fire' }, true)
    expect(sent().at(-1).strike).toBeUndefined()
  })

  it('waits a moment on a Mac to hear where the windows are, and no longer, and keeps the time it was struck at', async () => {
    const { o } = await overlay('darwin')
    const { workArea: r } = h.display
    const began = Date.now()
    o.windowsNow = () => Promise.resolve([{ x: r.x + 100, y: r.y + 80, width: 600, height: 400 }])
    o.impact(bolt, true)
    await vi.advanceTimersByTimeAsync(0)
    for (const w of h.wins) w.webContents.emit('did-finish-load')
    expect(sent()).toHaveLength(1)
    expect(sent()[0].strike.frames).toEqual([{ x: 100, y: 80, width: 600, height: 400 }])
    o.windowsNow = () => new Promise(() => {})
    o.impact(bolt, true)
    await vi.advanceTimersByTimeAsync(60)
    expect(sent()).toHaveLength(2)
    expect(sent()[1]).toMatchObject({ at: began, strike: { frames: [] } })
    await vi.advanceTimersByTimeAsync(500)
    expect(sent()).toHaveLength(2)
  })
})

describe("a Mac's window that effects play in", () => {
  const wave = { moment: 'rest', style: 'water', color: '#5fd3f3', kicker: 'Focus done, rest 5 min', title: 'Water the ferns' } as const
  const fx = () => h.wins.find((w) => w.opts.title === 'Mayorly effects')
  const played = () => fx().webContents.sent.filter((x: any) => x[0] === 'mayorly:effect').map((x: any) => x[1])

  it('begins what it was made for at its beginning, and is there already for the end of a block', async () => {
    const { o } = await overlay('darwin')
    o.impact(wave, true)
    vi.advanceTimersByTime(400)
    expect(played()).toEqual([])
    fx().webContents.emit('did-finish-load')
    expect(played()[0].at).toBe(Date.now())
    const { o: other } = await overlay('darwin')
    other.warmEffects()
    fx().webContents.emit('did-finish-load')
    expect(fx().visible).toBe(false)
    vi.advanceTimersByTime(6000)
    const at = Date.now()
    other.impact(wave, true)
    expect([played()[0].at, fx().visible]).toEqual([at, true])
  })

  it('stays up for one that was on its way as its page said that it was done, and is kept for a while after the last', async () => {
    const { o } = await overlay('darwin')
    o.warmEffects()
    const w = fx()
    w.webContents.emit('did-finish-load')
    let closed = 0
    w.close = () => closed++
    o.impact(wave, true)
    o.impact(wave, true)
    o.effectDone(w.webContents, 1)
    expect(w.visible).toBe(true)
    o.effectDone(w.webContents, 2)
    expect(w.visible).toBe(false)
    vi.advanceTimersByTime(10 * 60_000)
    expect(closed).toBe(0)
    vi.advanceTimersByTime(6 * 60_000)
    expect(closed).toBe(1)
  })
})

describe('the ways the tomato looks and runs', () => {
  const told = (win: any) => win.webContents.sent.filter((x: any) => x[0] === 'mayorly:pet-way').map((x: any) => x[1])

  it.each(['win32', 'darwin', 'linux'] as const)('looks at a pointer that comes near, and away from one that lies still or has gone, on %s', async (platform) => {
    const { win } = await overlay(platform)
    // Its home corner: the pet's window on a Mac says where; on Windows the layout does.
    const pet = platform === 'win32' ? win.webContents.sent.filter((x: any) => x[0] === 'mayorly:layout').at(-1)[1].pet : null
    const b = win.getBounds()
    const mid = pet ? { x: pet.x, y: pet.y - 24 } : { x: b.x + b.width - 12 - 24, y: b.y + b.height - 12 - 24 }
    h.cursor = { x: mid.x - 100, y: mid.y }
    await vi.advanceTimersByTimeAsync(400)
    expect(told(win)).toEqual([{ look: 6 }])
    h.cursor = { x: mid.x - 5, y: mid.y - 100 }
    await vi.advanceTimersByTimeAsync(400)
    expect(told(win).at(-1)).toEqual({ look: 0 })
    await vi.advanceTimersByTimeAsync(3000)
    expect(told(win).at(-1)).toEqual({ look: null })
    h.cursor = { x: mid.x - 80, y: mid.y - 80 }
    await vi.advanceTimersByTimeAsync(400)
    expect(told(win).at(-1)).toEqual({ look: 7 })
    h.cursor = { x: 5, y: 5 }
    await vi.advanceTimersByTimeAsync(400)
    expect(told(win).at(-1)).toEqual({ look: null })
    expect(told(win)).toHaveLength(5)
  })

  it('runs the way its window is dragged on a Mac, told at each step of it', async () => {
    const { win } = await overlay('darwin')
    const drag = (dx: number, dy: number) => {
      const b = win.getBounds()
      win.setBounds({ ...b, x: b.x + dx, y: b.y + dy })
      win.emit('move')
    }
    for (let i = 0; i < 8; i++) drag(-3, 0)
    expect(told(win)).toEqual([{ run: 6 }, { run: 6 }])
    drag(0, -20)
    expect(told(win).at(-1)).toEqual({ run: 0 })
    // It settles, and the next drag begins from where it was left.
    await vi.advanceTimersByTimeAsync(400)
    const n = told(win).filter((w: any) => w.run !== undefined).length
    drag(-2, 0)
    expect(told(win).filter((w: any) => w.run !== undefined)).toHaveLength(n)
  })
})

it('gives Alt+F4 the panel that is open and never the HUD, until Mayorly itself goes', async () => {
  for (const platform of ['win32', 'linux'] as const) {
    const { o, win } = await overlay(platform)
    const { app } = await import('electron')
    const closes = () => {
      let kept = false
      win.emit('close', { preventDefault: () => (kept = true) })
      return [kept, win.webContents.sent.filter((x: any) => x[0] === 'mayorly:command').map((x: any) => x[1])]
    }
    expect(closes(), platform).toEqual([true, []])
    o.setMode('deck')
    expect(closes(), platform).toEqual([true, ['close']])
    app.emit('before-quit')
    expect(closes()[0], platform).toBe(false)
  }
  // A Mac's updater closes the windows first and quits then: kept open, no update would go in.
  const { o, win } = await overlay('darwin')
  o.setMode('deck')
  expect(win.listenerCount('close')).toBe(0)
})

it('uses a small clickable Linux pet, separate panels and click-through effects', async () => {
  const { o, win } = await overlay('linux')
  expect(o.layout().compact).toBe(true)
  expect(win.b.width).toBeLessThan(h.display.workArea.width)
  expect(win.ignores).toBe(false)
  expect(win.opts.type).toBeUndefined()
  expect(win.opts.focusable).toBe(true)
  win.setFocusable = undefined
  o.setMode('capture')
  expect(win.b).toEqual(h.display.workArea)
  o.setMode('field')
  o.toggleDrawer()
  o.toggleSwitchLog()
  o.cashIn(1, 1, false)
  for (const title of ['Mayorly drawer', 'Mayorly switch log']) {
    expect(h.wins.find((w) => w.opts.title === title)?.opts.focusable).toBe(true)
  }
  expect(h.wins.find((w) => w.opts.title === 'Mayorly effects')?.ignores).toBe(true)
})

describe.each(['win32', 'darwin'] as const)('the keyboard, given back by a panel that closes, on %s', (platform) => {
  // The page under it has it again then, and a stream's page would say that somebody came to it: Option+Q with the stream in
  // front put the desk straight back on the stream (streamwatch.ts asks for this moment).
  it('is known by its moment, and not where somebody has gone somewhere else already', async () => {
    vi.useFakeTimers({ now: 5_000_000 })
    const { o, win } = await overlay(platform)
    const { gaveBack } = await import('./keyback')
    const at = () => gaveBack()
    for (const mode of ['switcher', 'plus', 'deck', 'capture', 'find'] as UiMode[]) {
      o.setMode(mode)
      vi.advanceTimersByTime(2_000)
      o.setMode('field')
      expect(at(), mode).toBe(Date.now())
      vi.advanceTimersByTime(2_000)
    }
    // A click into the page beneath takes the keyboard first, and that closes the panel: they came there themselves.
    const last = at()
    o.setMode('deck')
    vi.advanceTimersByTime(2_000)
    win.held = false
    o.setMode('field')
    expect(at()).toBe(last)
    // Nor does a panel that was not open.
    o.setMode('field')
    expect(at()).toBe(last)
  })

  it('is known for the list of a quick Option+Q too, which goes before the system gave it the keyboard', async () => {
    vi.useFakeTimers({ now: 5_000_000 })
    const { o, win } = await overlay(platform)
    const { gaveBack } = await import('./keyback')
    o.setMode('switcher')
    win.held = false
    vi.advanceTimersByTime(90)
    o.setMode('field')
    expect(gaveBack()).toBe(Date.now())
  })
})

it('gives the keyboard back as its own small windows close on a Mac, too', async () => {
  vi.useFakeTimers({ now: 5_000_000 })
  const { o } = await overlay('darwin')
  const { gaveBack } = await import('./keyback')
  for (const [open, close] of [[() => o.toggleDrawer(), () => o.closeDrawer()], [() => o.toggleSwitchLog(), () => o.closeSwitchLog()], [() => o.setMoving(true), () => o.setMoving(false)]]) {
    open()
    vi.advanceTimersByTime(2_000)
    close()
    expect(gaveBack()).toBe(Date.now())
    vi.advanceTimersByTime(2_000)
  }
})
