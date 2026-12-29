import { join } from 'node:path'
import { BrowserWindow, globalShortcut, screen, type Display, type Rectangle, type WebContents } from 'electron'
import { IPC, type EyeShow } from '../shared/bridge'
import { log } from './log'

// The black of an eye break (eyes.ts): one window a screen, over everything, the menu bar, the taskbar
// and full screen apps too. It never takes the keyboard, so what you were typing in keeps its cursor;
// it takes the pointer, so no click lands on what you cannot see. Whatever happens in here or in its
// page, it is gone a few seconds after the break should be, also where nothing may end it early.

const mac = process.platform === 'darwin'
/** How long the black takes to come, and to go. The window's own opacity moves, which costs the system nothing. */
const IN_MS = 900
const OUT_MS = 450
/** After the break: the sound that says so plays in its page, which has to live to finish it. */
const LINGER_MS = 2500
/** Longer than any break. */
const HARD_MS = 26_000

interface Cover {
  win: BrowserWindow
  bounds: Rectangle
  /** The tomato's screen: the one that makes the sound. */
  main: boolean
  fade: NodeJS.Timeout | null
}

export class EyeScreens {
  private covers: Cover[] = []
  private hard: NodeJS.Timeout | null = null
  private esc = false
  private showing: EyeShow | null = null
  /** Esc counts from here on. */
  private full = false

  constructor(
    /** The screen the tomato is on. */
    private readonly tomato: () => Display,
    /** The black came (the pet hides under it), or went. */
    private readonly dark: (on: boolean) => void,
    /** Skip, or Esc. */
    private readonly skip: () => void,
    /** It cannot go on: a screen came or went, or a page of ours fell over. */
    private readonly lost: () => void,
  ) {
    // A screen came, went or moved: windows made for the old ones would leave one lit, or lie across two.
    const moved = () => {
      if (this.showing) this.lost()
      else if (this.covers.length) this.close()
    }
    screen.on('display-added', moved)
    screen.on('display-removed', moved)
    screen.on('display-metrics-changed', (_e, _d, changed) => {
      if (changed.includes('bounds')) moved()
    })
  }

  /** What a page of ours has to show, for one that was still loading when the black came. */
  shows(wc: WebContents): EyeShow | null {
    const c = this.covers.find((x) => !x.win.isDestroyed() && x.win.webContents === wc)
    return c && this.showing ? { ...this.showing, sound: this.showing.sound && c.main } : null
  }

  /** Makes the windows and loads their page, unseen, so the black comes at once when it is time. */
  warm(everyScreen: boolean) {
    const home = this.tomato()
    const displays = everyScreen ? screen.getAllDisplays() : [home]
    const same = this.covers.length === displays.length && displays.every((d) => this.covers.some((c) => !c.win.isDestroyed() && c.main === (d.id === home.id) && sameBox(c.bounds, d.bounds)))
    if (same) return
    this.close()
    this.covers = displays.map((d) => this.make(d.bounds, d.id === home.id))
  }

  /** The screens are black now. */
  get up(): boolean {
    return this.showing !== null
  }

  /** `typing`: it may come over somebody at the keys, as force mode does, and an Esc typed as it grows dark belongs to what they are typing. */
  show(e: EyeShow, everyScreen: boolean, typing: boolean) {
    this.warm(everyScreen)
    this.showing = e
    for (const c of this.covers) {
      const up = () => {
        if (c.win.isDestroyed() || !this.covers.includes(c)) return
        c.win.webContents.send(IPC.eyes, this.shows(c.win.webContents))
        if (process.platform !== 'linux') c.win.setOpacity(0)
        c.win.setBounds(c.bounds)
        c.win.showInactive()
        c.win.moveTop()
        this.fade(c, 1, IN_MS)
      }
      if (c.win.webContents.isLoading()) c.win.webContents.once('did-finish-load', up)
      else up()
    }
    this.dark(true)
    const full = () => {
      if (this.showing !== e) return
      this.full = true
      this.escape(e.skip)
    }
    this.full = false
    if (typing) setTimeout(full, IN_MS)
    else full()
    if (this.hard) clearTimeout(this.hard)
    this.hard = setTimeout(() => {
      log.warn('[eyes]', 'the black outlived its break; taking it down')
      this.lost()
      this.close()
    }, HARD_MS)
  }

  /** Esc is a shortcut of ours only while the screen is black; asked again each second, since a changed setting registers the shortcuts afresh. */
  escape(on: boolean) {
    try {
      if (on && this.full && !globalShortcut.isRegistered('Escape')) this.esc = globalShortcut.register('Escape', () => this.skip())
      else if (!on && this.esc) {
        globalShortcut.unregister('Escape')
        this.esc = false
      }
    } catch {
      // Another app holds it: Skip on the screen still works.
    }
  }

  /** The black goes. `done`: its 20 seconds are over, which the page says with a sound. */
  hide(done: boolean) {
    this.escape(false)
    this.dark(false)
    if (this.hard) clearTimeout(this.hard)
    this.hard = null
    const going = this.covers
    this.covers = []
    this.showing = null
    for (const c of going) {
      if (c.win.isDestroyed()) continue
      if (done) c.win.webContents.send(IPC.eyes, null)
      // The pointer is the person's again at once.
      c.win.setIgnoreMouseEvents(true)
      this.fade(c, 0, OUT_MS)
      setTimeout(() => {
        if (!c.win.isDestroyed()) c.win.destroy()
      }, done && c.main ? LINGER_MS : OUT_MS + 100)
    }
  }

  close() {
    this.escape(false)
    this.dark(false)
    if (this.hard) clearTimeout(this.hard)
    this.hard = null
    for (const c of this.covers) {
      if (c.fade) clearInterval(c.fade)
      if (!c.win.isDestroyed()) c.win.destroy()
    }
    this.covers = []
    this.showing = null
  }

  private fade(c: Cover, to: number, ms: number) {
    if (c.fade) clearInterval(c.fade)
    // Opacity is a no-op on Linux. Hide at once while the page finishes its sound.
    if (process.platform === 'linux') {
      if (!to) c.win.hide()
      return
    }
    const from = c.win.getOpacity()
    const t0 = Date.now()
    const step = () => {
      if (c.win.isDestroyed()) return c.fade && clearInterval(c.fade)
      const k = Math.min(1, (Date.now() - t0) / ms)
      c.win.setOpacity(from + (to - from) * k * k * (3 - 2 * k))
      if (k >= 1 && c.fade) {
        clearInterval(c.fade)
        c.fade = null
      }
    }
    c.fade = setInterval(step, 16)
  }

  private make(bounds: Rectangle, main: boolean): Cover {
    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      backgroundColor: '#000000',
      opacity: process.platform === 'linux' ? 1 : 0,
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      // Without it macOS pushes a window down from under the menu bar.
      enableLargerThanScreen: true,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      focusable: false,
      acceptFirstMouse: true,
      alwaysOnTop: true,
      ...(mac ? { type: 'panel' as const } : {}),
      title: 'Mayorly eye break',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    win.setBounds(bounds)
    win.webContents.on('render-process-gone', () => this.showing && this.lost())
    const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?eyes` : null
    if (page) void win.loadURL(page)
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { eyes: '1' } })
    return { win, bounds, main, fade: null }
  }
}

const sameBox = (a: Rectangle, b: Rectangle) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
