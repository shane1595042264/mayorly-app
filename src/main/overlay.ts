import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, powerSaveBlocker, screen, type Display, type Rectangle, type WebContents } from 'electron'
import { IPC, type CaptionStyle, type Effect, type Layout, type UiMode, type VoiceBoard } from '../shared/bridge'
import { CAPTION, DRAWER, LOG, TASKBAR, LOOK, TOMATO, anchorInBox, besideStats, captionBox, carryStep, choreBox, clampAnchor, cornerAnchor, drawerBox, homeAnchor, lineBox, lookAt, nearPet, overlaps, panelBox, petBox, sideOf, type Carry, type PanelWhere, type Side, type Worn } from '../shared/pet'
import { lettingGo } from './keyback'
import { pace } from './pace'
import { framesOn, nextStrike, reachOf, sweepOf, wallsOf, type Conductors, type Impact, type Strike } from '../shared/impact'

/** Windows: the panels drawn beside the pet in the click-through overlay, where only they and the pet take the pointer. */
const besidePet = (mode: UiMode) => mode === 'drawer' || mode === 'switchLog'

// One transparent, always-on-top, frameless window.
//
// Windows: it covers the work area. In field mode it ignores the mouse (with move
// events forwarded so the HUD can react to hover) and can never take focus, so it
// never steals a keystroke from the app you are working in. The other modes take
// focus until closed.
//
// macOS: in field mode the window is only as big as the pet, sits where the tomato was dragged, and takes clicks like any
// small floating window. Nothing is click-through. The tomato is a native drag
// region, so the window server moves the window itself; when the move settles the
// window is hung off the tomato again on the side it now favours. Plus, deck and
// capture grow it to the work area. It is a panel, so it can take typing without
// activating Mayorly, and closing them leaves the app you were in active.

const mac = process.platform === 'darwin'
const linux = process.platform === 'linux'
const petWindow = process.platform !== 'win32'
const debug = process.env.MAYORLY_DEBUG ? (...a: unknown[]) => console.error('[overlay]', ...a) : () => {}

// The pet's sizes, and the rules for where it, its caption and the drawer sit, are in
// src/shared/pet.ts, shared with the page, which draws the same boxes in the Windows overlay.
/** Windows: how long after the system moved the overlay it is put back on its display. */
const REFIT_SETTLE_MS = 250
/** As Electron takes a place: it refuses a fraction, and -0, which is what rounding makes of -0.3. */
const whole = (n: number) => Math.round(n) || 0
/** How long lightning waits to be told where the windows are: a few milliseconds mostly, and its first dark beat is longer than this. */
const WINDOWS_MS = 45
/** How often the cursor is sampled near the pet: on macOS for hover, on Windows to take the pointer. */
const HOVER_POLL_MS = 40
/** Windows: how far off the pet the pointer must go before the window lets go of it. */
const PET_NEAR_PX = 24
/** Windows: the poll rate while the pointer is far from the pet, so it is taken the moment it arrives. */
const TAKE_IDLE_MS = 100
/** Windows: the page hearing nothing this long while the pointer moves on the pet is worth a line in the log. */
const DEAF_MS = 800
/** How often a held tomato checks which display the pointer is on. */
const HELD_POLL_MS = 16
/** macOS: a press on the pet that nothing was heard of for so long is over, wherever its end went. */
const HOLD_MAX_MS = 20_000
/** The poll rate while the pointer is far from the pet: enough to notice it coming. */
const HOVER_IDLE_MS = 250
const HOVER_AWAY_MS = 1000
const HOVER_NEAR_PX = 160
/** How long an effects window is kept after its last effect: one made for an effect takes a third of a second, which was the beginning of it. */
const EFFECTS_KEPT_MS = 15 * 60_000
/** A window move with no further movement for this long has settled. */
const MOVE_SETTLE_MS = 180

/** The tomato's bottom centre, in screen points. The side it favours decides how the window hangs off it. */
interface Anchor {
  x: number
  y: number
}

export class Overlay {
  win: BrowserWindow
  mode: UiMode = 'field'
  private hit = false
  private displayId: number
  private hoverTimer: NodeJS.Timeout | null = null
  private cursor = { x: NaN, y: NaN, inside: false }
  /** Windows: the pointer was over the pet at the last poll, when it arrived, when the page last heard a mouse event, and the last deaf report. */
  private over = false
  /** The pet's right-click menu is open: it holds the mouse meanwhile. */
  menuOpen = false
  private overAt = 0
  private heardAt = 0
  private deafAt = 0
  private anchor: Anchor | null = null
  private scale = 1
  private text = 1
  /** The eye break's stat stands over the tomato, the AI plans' bars under it. */
  private worn: Worn = {}
  /** macOS: the pointer rests beside that stat, where the pet's window is empty, and is let through. */
  private through = false
  private drawer: BrowserWindow | null = null
  /** macOS: the switch log's own window under the pet, like the drawer's. */
  private switchLog: BrowserWindow | null = null
  /** macOS: the chore a rest asks for, its own window beside the pet (setChore). */
  private chore: BrowserWindow | null = null
  /** A chore is to show: 0 for the one asked for, else how many there are to pick from; null for none. */
  private choreAsks: number | null = null
  /** What the card is for is an alarm: on a Mac, where it is a window of its own, it comes over Immersive too and with the HUD hidden. */
  private choreMust = false
  private choreLeaves: NodeJS.Timeout | null = null
  private immersive: BrowserWindow | null = null
  /** An eye break has the screens black. */
  private dark = false
  private wakeLock: number | null = null
  private switchLogShownAt = 0
  private drawerShownAt = 0
  private dragging = false
  private caption: BrowserWindow | null = null
  private captionText: string | null = null
  private captionStyle: CaptionStyle | undefined
  /** One effects window per display it has played on, by display id. */
  private effects = new Map<number, EffectsWindow>()
  /** Impacts play on every screen: the other screens' windows stay up, warm, so a wave reaches them on time. */
  private everyScreen = false
  private fitting = false
  private settle: NodeJS.Timeout | null = null
  private heldTimer: NodeJS.Timeout | null = null
  private readonly anchorFile: string
  /** The user has put the pet somewhere (a saved place); a first run takes its side from the settings instead. */
  private placed = false
  /** Every layout change, so the shell can keep `hudSide` true to where the pet is. */
  onLayout: ((layout: Layout) => void) | null = null

  constructor(dataDir: string) {
    this.anchorFile = join(dataDir, 'hud.json')
    // A small pet window moves to the saved spot. Windows draws the pet there inside its overlay.
    this.anchor = this.loadAnchor()
    this.placed = this.anchor !== null
    const display = this.anchor ? screen.getDisplayNearestPoint(this.anchor) : screen.getPrimaryDisplay()
    this.displayId = display.id
    this.win = new BrowserWindow({
      ...(petWindow ? this.fieldBounds(display) : display.workArea),
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      // macOS: the tomato is a drag region (hud.css), so the window must be movable.
      movable: petWindow,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      // Linux cannot change focusability later. This window must take typing when it grows into a panel.
      focusable: linux,
      alwaysOnTop: true,
      // The type cannot change after construction.
      ...(mac ? { type: 'panel' as const } : {}),
      title: 'Mayorly',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    this.pin()
    if (mac) {
      // The process is already a UI element (accessory policy), so skip the transform
      // that would otherwise blink the window.
      this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    } else if (linux) {
      this.win.setVisibleOnAllWorkspaces(true)
    } else {
      this.win.setIgnoreMouseEvents(true, { forward: true })
    }
    // showInactive, never show: show() would activate the app or make the panel key.
    this.win.once('ready-to-show', () => {
      this.win.showInactive()
      // A rest was already asking for a chore when we launched.
      this.syncChore()
    })
    // Alt+F4, or a window manager's own way, is for the panel that is open. The HUD itself goes with Mayorly alone, which
    // would run on with nothing to be seen of it. A Mac has no such key, and closes its windows by itself for an update.
    if (!mac) {
      let goes = false
      app.on('before-quit', () => (goes = true))
      this.win.on('close', (e) => {
        if (goes) return
        e.preventDefault()
        if (this.mode !== 'field') this.win.webContents.send(IPC.command, 'close')
      })
    }
    this.win.webContents.on('did-finish-load', () => this.sendLayout())
    // What the page hears: the pet's deaf check compares it with where the cursor is.
    this.win.webContents.on('input-event', (_e, ev) => {
      if (ev.type.startsWith('mouse')) this.heardAt = Date.now()
    })
    if (process.env.MAYORLY_DEBUG) {
      let lastMove = 0
      this.win.webContents.on('input-event', (_e, ev) => {
        if (!ev.type.startsWith('mouse')) return
        if (ev.type === 'mouseMove') {
          if (Date.now() - lastMove < 400) return
          lastMove = Date.now()
        }
        debug('input', ev.type)
      })
    }
    if (mac) {
      this.win.on('will-move', () => this.onMoving())
      this.win.on('move', () => this.onMoving())
    }
    this.startHoverPoll()

    screen.on('display-metrics-changed', () => this.fit())
    screen.on('display-added', () => this.fit())
    // Windows: the overlay is exactly the work area of the pet's display. Windows moves windows on
    // its own when a monitor sleeps, wakes or is rearranged, and left the overlay straddling two
    // displays, with every panel centred across the border. Whatever moved it, it goes back.
    if (!petWindow) {
      let check: NodeJS.Timeout | null = null
      const later = () => {
        if (this.fitting) return
        if (check) clearTimeout(check)
        check = setTimeout(() => {
          check = null
          this.ensureFit()
        }, REFIT_SETTLE_MS)
      }
      this.win.on('move', later)
      this.win.on('resize', later)
    }
    // The pet's display went away: it moves to the primary one, at its default spot there.
    screen.on('display-removed', (_e, d) => {
      if (d.id === this.displayId) {
        this.displayId = screen.getPrimaryDisplay().id
        this.anchor = null
        this.saveAnchor()
      }
      this.fit()
    })
  }

  load() {
    if (process.env.ELECTRON_RENDERER_URL) void this.win.loadURL(process.env.ELECTRON_RENDERER_URL)
    else void this.win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }

  /**
   * The hover caption lives in its own small window beside the pet, always
   * click-through, so the pet window can be exactly the pet. It shows the same
   * renderer in caption mode and gets its text over IPC.
   */
  setCaption(text: string | null, style?: CaptionStyle) {
    if (!petWindow || this.win.isDestroyed()) return
    if (this.petHidden()) text = null
    this.captionText = text
    this.captionStyle = style
    if (!text) {
      this.caption?.hide()
      return
    }
    if (!this.caption) {
      this.caption = new BrowserWindow({
        ...CAPTION,
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hiddenInMissionControl: true,
        focusable: false,
        alwaysOnTop: true,
        ...(mac ? { type: 'panel' as const } : {}),
        title: 'Mayorly caption',
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/index.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          spellcheck: false,
        },
      })
      this.caption.setAlwaysOnTop(true, 'screen-saver')
      if (mac) this.caption.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      // Display only: every click falls through to whatever is beneath.
      this.caption.setIgnoreMouseEvents(true)
      const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?caption` : null
      if (page) void this.caption.loadURL(page)
      else void this.caption.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { caption: '1' } })
      this.caption.webContents.on('did-finish-load', () => this.pushCaption())
      this.caption.on('closed', () => { this.caption = null })
    }
    this.placeCaption()
    this.pushCaption()
    if (!this.caption.isVisible()) this.caption.showInactive()
  }

  /**
   * macOS: coins paid out fly from the tomato to a counter in the top right of the screen.
   * The pet window is too small for that, so a display-only window the size of the work
   * area appears for the animation and ignores the mouse throughout.
   */
  cashIn(amount: number, balance: number, sound: boolean, out = false) {
    if (!petWindow || this.win.isDestroyed()) return
    const wa = this.display().workArea
    const a = this.anchor ?? this.defaultAnchor(wa)
    const effect: Effect = { kind: 'cashin', amount, balance, from: { x: a.x - wa.x, y: a.y - (TOMATO / 2) * this.scale - wa.y }, out, sound }
    this.effectsOn(this.display()).play(effect)
  }

  /**
   * Something happened on the desk and it hits the screen: on the tomato's display, drawn by the
   * overlay itself on Windows and by an effects window on a Mac (the pet's window is too small), and
   * with every screen on, by an effects window on each other display. All of them get one start time
   * and the distance to the farthest corner of them all, with the tomato in their own pixels, so a
   * tsunami from the tomato runs off one screen and on into the next. The words show on the tomato's.
   * Lightning is told how it comes down this time, and where the pointer and, on a Mac, the windows
   * are that it can hit; it waits a moment for the windows, which its first dark beat has room for.
   */
  impact(impact: Impact, words: boolean, sounds = false) {
    const at = Date.now()
    const strike = impact.style === 'lightning' ? (this.lastStrike = nextStrike(this.lastStrike, Math.random)) : null
    if (!strike || !this.windowsNow) return this.strikes(impact, words, sounds, at, strike, [])
    let sent = false
    const send = (windows: Rectangle[]) => {
      if (!sent) this.strikes(impact, words, sounds, at, strike, windows)
      sent = true
    }
    setTimeout(() => send([]), WINDOWS_MS)
    this.windowsNow().then(send, () => send([]))
  }
  private lastStrike: Strike | null = null
  /** The windows on the screens now, the one in front first: a Mac's helper says (keyguard.ts). Frames only. */
  windowsNow: (() => Promise<Rectangle[]>) | null = null

  private strikes(impact: Impact, words: boolean, sounds: boolean, at: number, strike: Strike | null, windows: Rectangle[]) {
    if (this.win.isDestroyed()) return
    const own = this.display()
    const displays = this.everyScreen ? screen.getAllDisplays() : [own]
    const a = this.anchor ?? this.defaultAnchor(own.workArea)
    const origin = { x: a.x, y: a.y - (TOMATO / 2) * this.scale }
    const areas = displays.map((d) => d.workArea)
    const reach = reachOf(origin, areas)
    const sweep = sweepOf(origin, areas)
    const cursor = strike ? screen.getCursorScreenPoint() : null
    debug('impact', impact.moment, impact.style, `${displays.length} screen(s)`, `reach ${reach}`)
    // Where screens touch the wave runs on; everywhere else it crashes into the edge.
    const bounds = displays.map((d) => d.bounds)
    for (const [i, d] of displays.entries()) {
      const r = d.workArea
      const walls = wallsOf(bounds[i], bounds)
      const home = { ...own.workArea, x: own.workArea.x - r.x, y: own.workArea.y - r.y }
      const things: Conductors = {
        pointer: cursor && cursor.x >= r.x && cursor.x < r.x + r.width && cursor.y >= r.y && cursor.y < r.y + r.height ? { x: cursor.x - r.x, y: cursor.y - r.y } : null,
        frames: framesOn(windows, r).map((w) => ({ ...w, x: w.x - r.x, y: w.y - r.y })),
      }
      const e: Effect = { kind: 'impact', impact, origin: { x: origin.x - r.x, y: origin.y - r.y }, reach, sweep, walls, home, ...(strike ? { strike: { ...strike, ...things } } : {}), at, words: words && d.id === own.id, sounds: sounds && d.id === own.id }
      if (!petWindow && d.id === own.id) this.win.webContents.send(IPC.effect, e)
      else this.effectsOn(d).play(e)
    }
  }

  /**
   * Voice's board in the middle of the tomato's screen: choices, a question, an answer in a line; null: it is over.
   * The overlay draws it itself on Windows, an effects window on a Mac and on Windows while the HUD is hidden, and
   * neither takes a click for it. Everywhere else hears that it is over: the HUD may have been hidden, shown or moved
   * to another screen since the last one.
   */
  voice(board: VoiceBoard | null) {
    if (this.win.isDestroyed()) return
    const here = !petWindow && this.win.isVisible()
    const there = board && !here ? this.effectsOn(this.display()) : null
    const e = (up: boolean): Effect => ({ kind: 'voice', board: up ? board : null })
    if (!petWindow) this.win.webContents.send(IPC.effect, e(here))
    for (const w of this.effects.values()) w.play(e(w === there))
  }

  /**
   * Impacts on every screen or only the tomato's. With every screen, each other display's window is
   * made now and kept, so the first wave after a launch is not lost while its page loads.
   */
  setEveryScreen(on: boolean) {
    if (this.everyScreen === on) return
    this.everyScreen = on
    this.dropGoneDisplays()
    if (!on) return
    const own = this.display().id
    for (const d of screen.getAllDisplays()) if (petWindow || d.id !== own) this.effectsOn(d).warm()
  }

  private effectsOn(d: Display): EffectsWindow {
    this.dropGoneDisplays()
    let w = this.effects.get(d.id)
    if (!w) {
      w = new EffectsWindow(d.id, () => this.everyScreen)
      this.effects.set(d.id, w)
    }
    return w
  }

  /** A display unplugged takes its effects window with it. */
  private dropGoneDisplays() {
    const live = new Set(screen.getAllDisplays().map((d) => d.id))
    for (const [id, w] of this.effects) {
      if (live.has(id)) continue
      w.close()
      this.effects.delete(id)
    }
  }

  /** An effects page says it has finished, having heard of so many: its window hides. */
  effectDone(from: WebContents, heard?: number) {
    debug('effect done')
    for (const w of this.effects.values()) if (w.owns(from)) w.done(heard)
  }

  /** Something will play in a moment, a block's end: where effects have a window of their own, it is ready for that. */
  warmEffects() {
    if (petWindow && !this.win.isDestroyed()) this.effectsOn(this.display()).warm()
  }

  private pushCaption() {
    if (!this.caption || this.caption.isDestroyed()) return
    this.caption.webContents.send(IPC.caption, { text: this.captionText ?? '', side: this.layout().side, style: this.captionStyle })
  }

  /** Just above the tomato, starting at its outer edge and running over the sign's column; below it when the screen's top is in the way. */
  private placeCaption() {
    if (!this.caption) return
    const wa = this.display().workArea
    const a = this.anchor ?? this.defaultAnchor(wa)
    // A notice, the schedule's line and what a plan's bar says sit clear of the task's name: under the tomato, or over the
    // whole pet; and clear of an open drawer or switch log window, or not at all while one is open.
    const side = this.layout().side
    const must = this.captionStyle === 'must' || this.captionStyle === 'eyes' || this.captionStyle === 'away'
    const lineUp = this.captionStyle !== undefined
    const open = [this.drawer, this.switchLog].find((w) => w && !w.isDestroyed() && w.isVisible())?.getBounds() ?? null
    const card = open ? null : this.chorePlace()
    const hover = captionBox(a, wa, side, this.scale, 'above', this.text, this.worn)
    const fit = lineUp ? lineBox(a, wa, side, this.scale, this.text, open ?? card, !!card, this.worn, must) : open && overlaps(hover, open) ? null : hover
    if (!fit) {
      this.caption.hide()
      return
    }
    const { below, ...box } = fit
    debug('caption', { ...box, below, anchor: a })
    this.caption.setBounds(box)
  }

  /** Re-assert topmost. Some focus changes on Windows quietly drop the level. 'screen-saver' is also the right macOS level: above the Dock and menu bar. */
  private pin() {
    for (const w of [this.win, this.chore]) {
      if (!w || w.isDestroyed()) continue
      if (this.yielding) w.setAlwaysOnTop(false)
      else w.setAlwaysOnTop(true, 'screen-saver')
    }
  }

  /** Another window of ours has come up. Windows has the last one on top of the others: the pet goes back over it. */
  stayOver() {
    if (!petWindow && this.mode === 'field' && !this.dark && !this.win.isDestroyed()) this.pin()
  }

  /** Immersive is on. */
  get immersed(): boolean {
    return !!this.immersive && !this.immersive.isDestroyed()
  }
  /** Told as it comes up, and as it is closed. */
  onImmersive: () => void = () => {}

  /**
   * A native dialog of ours is up (the update prompt on a Mac). It is app-modal: until it is
   * answered no window of ours takes a click, so this window must never sit above it, or neither
   * could be clicked. While yielding the window keeps an ordinary level, under the dialog.
   */
  private yielding = false
  yieldTo(on: boolean) {
    this.yielding = on
    if (!this.win.isDestroyed()) this.pin()
  }

  setMode(mode: UiMode) {
    if (this.win.isDestroyed()) return
    debug('mode', mode)
    this.mode = mode
    if (mode !== 'field') this.setCaption(null)
    this.syncChore()
    if (mode === 'field') {
      lettingGo(this.win, this.tookAt)
      this.tookAt = -Infinity
      this.win.blur()
      if (!linux) this.win.setFocusable(false)
      if (petWindow) this.fit()
      this.fieldMouse()
      this.startHoverPoll()
    } else {
      // A panel opens in the middle of the pet's display, all of it on that display.
      this.ensureFit()
      // Windows, the quick drawer and the switch log: the pet and the panel still take the pointer through the click-through overlay.
      if (petWindow || !besidePet(mode)) this.stopHoverPoll()
      else this.startHoverPoll()
      if (petWindow) this.fit()
      if (!this.win.isVisible()) this.win.showInactive()
      // Windows, the quick drawer: like the Mac's small drawer window, only the drawer and the pet take
      // the pointer; a click anywhere else reaches the app beneath, and the blur that follows closes it.
      if (!petWindow && besidePet(mode)) this.win.setIgnoreMouseEvents(!this.hit, { forward: true })
      else this.win.setIgnoreMouseEvents(false)
      if (!linux) this.win.setFocusable(true)
      this.tookAt = Date.now()
      this.win.focus()
      this.win.webContents.focus()
    }
    this.pin()
  }
  /** When this window last asked for the keyboard. */
  private tookAt = -Infinity

  /** Windows field mode: the pointer is over a HUD control, so stop ignoring the mouse. */
  setHit(hit: boolean) {
    debug('hit', hit)
    this.hit = hit
    if (petWindow) return
    if (this.mode === 'field') this.fieldMouse()
    else if (besidePet(this.mode) && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(!hit, { forward: true })
  }

  /** The HUD scale setting: the pet window grows with it so nothing is clipped. */
  setScale(scale: number) {
    const next = Math.min(1.6, Math.max(0.7, Number(scale) || 1))
    if (next === this.scale) return
    this.scale = next
    if (!petWindow) this.sendLayout()
    else if (this.mode === 'field') this.fit()
  }

  /** The pet's text size (settings.text.pet): the window gets the extra height two bigger task lines need. */
  setTextSize(factor: number) {
    const next = Math.min(1.6, Math.max(0.8, Number(factor) || 1))
    if (next === this.text) return
    this.text = next
    if (!petWindow) this.sendLayout()
    else if (this.mode === 'field') this.fit()
  }

  /** What the pet wears: the eye break's stat over the tomato, the AI plans' bars under it. Its box, a Mac's window with it, has room for each only then. */
  setWorn(worn: Worn) {
    const next = { ...this.worn, ...worn }
    if (next.over === this.worn.over && next.under === this.worn.under) return
    this.worn = next
    if (!petWindow) this.sendLayout()
    else if (this.mode === 'field') this.fit()
  }

  /** Keyboard move: the pet window takes the keyboard while the user nudges it, and gives it back after. */
  setMoving(on: boolean) {
    if (this.win.isDestroyed() || this.mode !== 'field') return
    if (on) {
      if (!linux) this.win.setFocusable(true)
      this.win.focus()
      this.win.webContents.focus()
    } else {
      lettingGo(this.win)
      this.win.blur()
      if (!linux) this.win.setFocusable(false)
    }
  }

  /** Move the tomato by this much. */
  nudge(dx: number, dy: number) {
    const wa = this.display().workArea
    const a = this.anchor ?? this.defaultAnchor(wa)
    this.place({ x: a.x + dx, y: a.y + dy })
  }

  /** Put the tomato in a corner of the work area it is on. */
  snap(corner: 1 | 2 | 3 | 4) {
    const wa = this.display().workArea
    this.place(cornerAnchor(wa, corner, this.scale, this.taskbarReserve(wa)))
  }

  /**
   * Windows: the tomato is being carried. The overlay covers one display, so it goes to whichever
   * one the pointer is on: the tomato crosses as a window would, and the pointer is always over
   * this window, so its release arrives even if the mouse capture slipped at the border.
   */
  setHeld(held: boolean) {
    debug('held', held)
    if (petWindow) {
      this.holding = held ? Date.now() : 0
      return
    }
    if (this.heldTimer) clearInterval(this.heldTimer)
    this.heldTimer = held ? setInterval(() => this.followPointer(), HELD_POLL_MS) : null
  }

  private pointerDisplay(): Display {
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  }

  private followPointer() {
    if (this.win.isDestroyed()) return
    const under = this.pointerDisplay()
    if (under.id === this.displayId) return
    this.displayId = under.id
    this.fit()
  }

  /**
   * Windows: the tomato was let go. The desktop point says where, and the pointer says on which
   * display: the tomato can hang a few pixels over a border the pointer has already crossed.
   */
  placeAt(x: number, y: number, screenX: number, screenY: number) {
    if (petWindow) return
    this.setHeld(false)
    if (Number.isFinite(screenX) && Number.isFinite(screenY)) {
      this.place({ x: screenX, y: screenY }, this.pointerDisplay())
      return
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    const wa = this.display().workArea
    this.place({ x: wa.x + x, y: wa.y + y })
  }

  /** Windows, first run: no saved place yet, so the pet starts in the bottom corner of the side the settings name. */
  adoptSide(side: Side) {
    if (petWindow || this.placed) return
    this.anchor = this.defaultAnchor(this.display().workArea, side)
    this.sendLayout()
  }

  /** The tomato's new place, by keyboard or a drag: hang the window around it, remember it, tell the page. */
  private place(a: Anchor, on?: Display) {
    if (this.settle) {
      clearTimeout(this.settle)
      this.settle = null
    }
    const nearest = on ?? screen.getDisplayNearestPoint(a)
    this.displayId = nearest.id
    this.anchor = this.clampAnchor(a, nearest.workArea)
    this.placed = true
    debug('place', this.anchor)
    this.fit()
    this.saveAnchor()
    this.sendLayout()
    this.pushCaption()
  }

  /** The user is dragging the window by the tomato. Drop the caption, pause hover, wait for it to settle. */
  private onMoving() {
    if (this.fitting || this.mode !== 'field') return
    if (!this.dragging) {
      this.dragging = true
      this.stopHoverPoll()
      this.setCaption(null)
      this.syncChore()
      this.sendLayout()
    }
    // The tomato runs the way it is carried: the page hears of each step.
    const step = carryStep(this.carry, this.win.getBounds())
    if (step !== this.carry && step.way !== null) this.win.webContents.send(IPC.petWay, { run: step.way })
    this.carry = step
    if (this.settle) clearTimeout(this.settle)
    this.settle = setTimeout(() => this.onMoved(), MOVE_SETTLE_MS)
  }

  /** macOS: where the window stood as the hand took the tomato; null while nobody holds it. */
  private carriedFrom: Rectangle | null = null
  /** The pet's own window: since when a press on the tomato, or on its handle, was last heard of; 0 with none. */
  private holding = 0

  /** macOS: the page carries the tomato, since a drag region tells nobody of a press that went nowhere, which opens the deck. */
  carryBy(dx: number, dy: number, done: boolean) {
    if (!petWindow || this.win.isDestroyed() || this.mode !== 'field') {
      this.carriedFrom = null
      return
    }
    const from = (this.carriedFrom ??= this.win.getBounds())
    this.win.setPosition(whole(from.x + dx), whole(from.y + dy))
    this.onMoving()
    if (done) this.carriedFrom = null
    this.holding = done ? 0 : Date.now()
  }

  /** The move settled: read the tomato's new place off the window, re-hang the window around it, remember it. */
  private onMoved() {
    // A hand that holds still has not let go.
    if (this.carriedFrom) {
      this.settle = setTimeout(() => this.onMoved(), MOVE_SETTLE_MS)
      return
    }
    this.settle = null
    this.dragging = false
    this.carry = null
    const b = this.win.getBounds()
    const wa = this.display().workArea
    const a: Anchor = anchorInBox(b, this.side(wa, this.anchor ?? this.defaultAnchor(wa)), this.scale, this.worn)
    const nearest = screen.getDisplayNearestPoint(a)
    this.displayId = nearest.id
    this.anchor = this.clampAnchor(a, nearest.workArea)
    this.fit()
    this.saveAnchor()
    this.sendLayout()
    this.startHoverPoll()
  }

  toggleVisible() {
    if (this.win.isVisible()) {
      lettingGo(this.win)
      this.win.hide()
      this.setCaption(null)
      this.stopHoverPoll()
    } else {
      this.win.showInactive()
      this.pin()
      this.startHoverPoll()
    }
    this.syncChore()
  }

  displays() {
    const primary = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      label: `Display ${i + 1}  ${d.size.width}x${d.size.height}${d.id === primary ? '  (primary)' : ''}`,
      primary: d.id === primary,
      current: d.id === this.displayId,
    }))
  }

  moveTo(displayId: number) {
    this.displayId = displayId
    this.anchor = this.defaultAnchor(this.display().workArea)
    this.saveAnchor()
    this.sendLayout()
    this.fit()
  }

  // ---- geometry ----------------------------------------------------------------

  display(): Display {
    return screen.getAllDisplays().find((d) => d.id === this.displayId) ?? screen.getPrimaryDisplay()
  }

  /** Windows: put the overlay back on its display's work area when anything left it elsewhere; says so in the log. */
  private ensureFit() {
    if (petWindow || this.win.isDestroyed()) return
    const b = this.win.getBounds()
    const wa = this.display().workArea
    if (b.x === wa.x && b.y === wa.y && b.width === wa.width && b.height === wa.height) return
    console.warn(`[overlay] was at ${b.x},${b.y} ${b.width}x${b.height}, off its display; back to ${wa.x},${wa.y} ${wa.width}x${wa.height}`)
    this.fit()
  }

  private fit() {
    const target = this.display()
    this.displayId = target.id
    this.fitting = true
    this.win.setBounds(petWindow && this.mode === 'field' ? this.fieldBounds(target) : target.workArea)
    this.fitting = false
    this.pin()
    this.syncChore()
    // The page places the pet by the window it is in; tell it in the same step the window changes.
    this.sendLayout()
  }

  private side(wa: Rectangle, a: Anchor): Layout['side'] {
    return sideOf(wa, a)
  }

  private defaultAnchor(wa: Rectangle, side: Side = 'right'): Anchor {
    return homeAnchor(wa, this.scale, side, this.taskbarReserve(wa))
  }

  /** Windows: a work area that is the whole display means the taskbar hides itself and slides over the bottom when it shows. */
  private taskbarReserve(wa: Rectangle): number {
    if (petWindow) return 0
    const d = screen.getAllDisplays().find((x) => x.workArea.x === wa.x && x.workArea.y === wa.y && x.workArea.width === wa.width && x.workArea.height === wa.height)
    return d && d.workArea.height === d.bounds.height && d.workArea.width === d.bounds.width ? TASKBAR : 0
  }

  private clampAnchor(a: Anchor, wa: Rectangle): Anchor {
    return clampAnchor(a, wa, this.scale)
  }

  /** The field window, hung off the tomato on the side it favours, kept on screen. */
  private fieldBounds(display: Display): Rectangle {
    const wa = display.workArea
    const a = this.anchor ?? (this.anchor = this.defaultAnchor(wa))
    return petBox(a, wa, this.scale, this.text, this.worn)
  }

  layout(): Layout {
    const wa = this.display().workArea
    const a = this.anchor ?? this.defaultAnchor(wa)
    // Windows: the overlay is the work area, so the page gets the tomato in its own pixels, and the
    // chore's card. On a Mac the card's own window reads there which side of the pet it stands on.
    const card = this.chorePlace()
    return { compact: petWindow, side: this.side(wa, a), dragging: this.dragging, pet: petWindow ? null : { x: a.x - wa.x, y: a.y - wa.y }, immersive: this.petHidden(), ...(card ? { chore: { ...card, x: card.x - wa.x, y: card.y - wa.y } } : {}) }
  }

  /**
   * A rest asks for a chore: a card beside the pet says it, with Done, Another and Not now, until you
   * answer or the rest is over. It waits while anything else of ours is open or the pet is hidden or
   * carried. `asks`: 0 for the chore asked for, else how many there are to pick from; null for none.
   */
  setChore(asks: number | null, must = false) {
    if ((asks === this.choreAsks && must === this.choreMust) || this.win.isDestroyed()) return
    this.choreAsks = asks
    this.choreMust = must
    this.syncChore()
    this.placeCaption()
  }

  /** Where the chore's card stands now, on the screen; null when it does not show. */
  private chorePlace(): (Rectangle & { where: PanelWhere }) | null {
    if (this.choreAsks === null || this.mode !== 'field' || this.dragging || this.dark || this.win.isDestroyed()) return null
    if (!(petWindow && this.choreMust) && (this.petHidden() || !this.win.isVisible())) return null
    if ([this.drawer, this.switchLog].some((w) => w && !w.isDestroyed() && w.isVisible())) return null
    const wa = this.display().workArea
    const a = this.anchor ?? this.defaultAnchor(wa)
    return choreBox(petBox(a, wa, this.scale, this.text, this.worn), wa, this.side(wa, a), this.choreAsks, this.text)
  }

  /**
   * The card as it should be, told again whenever what hides it opens or closes. Windows: the page draws it,
   * from the layout. macOS: a window of its own, which never takes the focus: it comes while you type elsewhere.
   */
  private syncChore() {
    if (!petWindow) return this.sendLayout()
    const place = this.chorePlace()
    if (this.choreLeaves) clearTimeout(this.choreLeaves)
    this.choreLeaves = null
    if (!place) {
      // Answered: its page fades the card, then the window goes. Anything else takes its place at once.
      if (this.choreAsks === null) this.choreLeaves = setTimeout(() => this.chore && !this.chore.isDestroyed() && this.chore.hide(), 220)
      else if (this.chore && !this.chore.isDestroyed()) this.chore.hide()
      return
    }
    const { where: _where, ...box } = place
    if (!this.chore || this.chore.isDestroyed()) {
      const win = new BrowserWindow({
        ...box,
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hiddenInMissionControl: true,
        focusable: false,
        alwaysOnTop: true,
        ...(mac ? { type: 'panel' as const } : {}),
        title: 'Mayorly chore',
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/index.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          spellcheck: false,
        },
      })
      this.chore = win
      this.pin()
      if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?chore` : null
      if (page) void win.loadURL(page)
      else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { chore: '1' } })
      win.on('closed', () => {
        if (this.chore === win) this.chore = null
      })
    }
    this.chore.setBounds(box)
    this.chore.webContents.send(IPC.layout, this.layout())
    if (!this.chore.isVisible()) this.chore.showInactive()
  }

  /** Immersive is up (the screen is the timer) or an eye break is (it is black): the pet hides and its place lets the pointer through. */
  private petHidden(): boolean {
    return this.dark || (!!this.immersive && !this.immersive.isDestroyed())
  }

  /** The screens go black for an eye break, or come back (eyescreens.ts). */
  setDark(on: boolean) {
    if (this.dark === on || this.win.isDestroyed()) return
    this.dark = on
    if (on) this.setCaption(null)
    this.syncChore()
    this.sendLayout()
    this.fieldMouse()
  }

  /** Something of ours is open or in the hand: the deck, a menu, the drawer, the switch log, the tomato being carried. */
  inUse(): boolean {
    const open = (w: BrowserWindow | null) => !!w && !w.isDestroyed() && w.isVisible()
    return this.mode !== 'field' || this.dragging || open(this.drawer) || open(this.switchLog)
  }

  /** The pet's window in field mode takes the pointer only where the pet is, and nowhere while it hides. */
  private fieldMouse() {
    if (this.win.isDestroyed() || this.mode !== 'field') return
    if (petWindow) this.win.setIgnoreMouseEvents(this.petHidden() || this.through)
    else this.win.setIgnoreMouseEvents(this.petHidden() || !this.hit, { forward: true })
  }

  /**
   * The quick drawer: its own window hung under the pet (over it when the pet sits low), so
   * the pet's window never changes and the tomato never moves. Focusable, since you type in
   * it; it closes when it loses focus, on Esc from its page, or on the hotkey again.
   */
  toggleDrawer() {
    if (!petWindow || this.win.isDestroyed()) return
    if (this.drawer && !this.drawer.isDestroyed() && this.drawer.isVisible()) {
      this.closeDrawer()
      return
    }
    this.setCaption(null)
    if (this.chore && !this.chore.isDestroyed()) this.chore.hide()
    if (!this.drawer || this.drawer.isDestroyed()) {
      this.drawer = new BrowserWindow({
        width: DRAWER.width,
        height: DRAWER.height,
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hiddenInMissionControl: true,
        focusable: true,
        alwaysOnTop: true,
        ...(mac ? { type: 'panel' as const } : {}),
        title: 'Mayorly drawer',
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/index.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          spellcheck: false,
        },
      })
      this.drawer.setAlwaysOnTop(true, 'screen-saver')
      if (mac) this.drawer.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?drawer` : null
      if (page) void this.drawer.loadURL(page)
      else void this.drawer.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { drawer: '1' } })
      // Losing focus closes it, like every other interface; the first moments after showing are ignored, since taking focus can bounce once.
      this.drawer.on('blur', () => {
        if (Date.now() - this.drawerShownAt > 400) this.closeDrawer()
      })
      this.drawer.on('closed', () => {
        this.drawer = null
      })
    }
    this.drawer.setBounds(this.drawerPlace(this.display()))
    this.drawerShownAt = Date.now()
    this.drawer.show()
    this.drawer.focus()
    this.drawer.webContents.focus()
  }

  closeDrawer() {
    if (this.drawer && !this.drawer.isDestroyed() && this.drawer.isVisible()) {
      lettingGo(this.drawer)
      this.drawer.hide()
    }
    this.syncChore()
  }

  /**
   * macOS: the switch log, a window of its own under the pet (over or beside it where there is no
   * room, `panelBox`), like the drawer's. It reads only, and closes on blur, Esc or the hotkey again.
   */
  toggleSwitchLog() {
    if (!petWindow || this.win.isDestroyed()) return
    if (this.switchLog && !this.switchLog.isDestroyed() && this.switchLog.isVisible()) {
      this.closeSwitchLog()
      return
    }
    this.closeDrawer()
    this.setCaption(null)
    if (this.chore && !this.chore.isDestroyed()) this.chore.hide()
    if (!this.switchLog || this.switchLog.isDestroyed()) {
      this.switchLog = new BrowserWindow({
        width: LOG.width,
        height: LOG.height,
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        hiddenInMissionControl: true,
        focusable: true,
        alwaysOnTop: true,
        ...(mac ? { type: 'panel' as const } : {}),
        title: 'Mayorly switch log',
        webPreferences: {
          preload: join(import.meta.dirname, '../preload/index.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false,
          spellcheck: false,
        },
      })
      this.switchLog.setAlwaysOnTop(true, 'screen-saver')
      if (mac) this.switchLog.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
      const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?switchlog` : null
      if (page) void this.switchLog.loadURL(page)
      else void this.switchLog.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { switchlog: '1' } })
      this.switchLog.on('blur', () => {
        if (Date.now() - this.switchLogShownAt > 400) this.closeSwitchLog()
      })
      this.switchLog.on('closed', () => {
        this.switchLog = null
      })
    }
    const display = this.display()
    const wa = display.workArea
    const { where: _where, ...box } = panelBox(this.fieldBounds(display), wa, this.side(wa, this.anchor ?? this.defaultAnchor(wa)), LOG)
    this.switchLog.setBounds(box)
    this.switchLogShownAt = Date.now()
    this.switchLog.show()
    this.switchLog.focus()
    this.switchLog.webContents.focus()
  }

  closeSwitchLog() {
    if (this.switchLog && !this.switchLog.isDestroyed() && this.switchLog.isVisible()) {
      lettingGo(this.switchLog)
      this.switchLog.hide()
    }
    this.syncChore()
  }

  /**
   * Immersive: the display the tomato is on becomes the timer. A window of its own covering the
   * whole display (simple full screen on a Mac, so no Space of its own and no menu bar; full screen
   * elsewhere), under the pet's window, which stays on top as always, so the swap menu, the
   * switcher and the deck still open over it. The display is kept awake while it is up. Esc or
   * the hotkey again closes it; the window is made afresh each time.
   */
  toggleImmersive() {
    if (this.immersive && !this.immersive.isDestroyed()) {
      this.closeImmersive()
      return
    }
    const { bounds } = this.display()
    const win = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      // The page lays a dark veil as thick as the setting says; what is behind shows through.
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: !mac,
      title: 'Mayorly immersive',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    this.immersive = win
    const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?immersive` : null
    if (page) void win.loadURL(page)
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { immersive: '1' } })
    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return
      if (mac) win.setSimpleFullScreen(true)
      else win.setFullScreen(true)
      win.show()
      if (mac) app.focus({ steal: true })
      win.focus()
      win.webContents.focus()
      this.pin()
      this.onImmersive()
    })
    win.on('closed', () => {
      if (this.immersive === win) this.immersive = null
      this.onImmersive()
      // The pet comes back.
      this.syncChore()
      this.sendLayout()
      this.fieldMouse()
      if (this.wakeLock !== null && !this.immersive) {
        powerSaveBlocker.stop(this.wakeLock)
        this.wakeLock = null
      }
    })
    if (this.wakeLock === null) this.wakeLock = powerSaveBlocker.start('prevent-display-sleep')
    // The pet hides while the screen is the timer, and its notices with it.
    this.setCaption(null)
    this.syncChore()
    this.sendLayout()
    this.fieldMouse()
  }

  closeImmersive() {
    const win = this.immersive
    if (!win || win.isDestroyed()) return
    lettingGo(win)
    if (mac && win.isSimpleFullScreen()) win.setSimpleFullScreen(false)
    win.close()
  }

  /** Every page of ours that renders state: the pet's window, and the drawer, the switch log and the chore while they exist (hidden or not, since they are reused). */
  pages(): Electron.WebContents[] {
    const out: Electron.WebContents[] = []
    if (!this.win.isDestroyed()) out.push(this.win.webContents)
    if (this.drawer && !this.drawer.isDestroyed()) out.push(this.drawer.webContents)
    if (this.switchLog && !this.switchLog.isDestroyed()) out.push(this.switchLog.webContents)
    if (this.chore && !this.chore.isDestroyed()) out.push(this.chore.webContents)
    if (this.immersive && !this.immersive.isDestroyed()) out.push(this.immersive.webContents)
    return out
  }

  /** Under the pet when there is room, over it otherwise, flush with the pet's outer side. */
  private drawerPlace(display: Display): Rectangle {
    const wa = display.workArea
    return drawerBox(this.fieldBounds(display), wa, this.side(wa, this.anchor ?? this.defaultAnchor(wa)))
  }

  private sendLayout() {
    if (this.win.isDestroyed()) return
    const layout = this.layout()
    this.win.webContents.send(IPC.layout, layout)
    this.onLayout?.(layout)
  }

  private loadAnchor(): Anchor | null {
    try {
      if (!existsSync(this.anchorFile)) return null
      const raw = JSON.parse(readFileSync(this.anchorFile, 'utf8')) as { anchor?: Anchor }
      const a = raw.anchor
      if (!a || typeof a.x !== 'number' || typeof a.y !== 'number') return null
      return this.clampAnchor(a, screen.getDisplayNearestPoint(a).workArea)
    } catch {
      return null
    }
  }

  private saveAnchor() {
    if (!this.anchor) return
    try {
      writeFileSync(this.anchorFile, JSON.stringify({ anchor: this.anchor }))
    } catch (err) {
      console.error('[overlay] could not save the HUD position:', err)
    }
  }

  // ---- hover --------------------------------------------------------------------
  // macOS: AppKit only delivers mouse-moved events to the key window, and in field mode the
  // panel never is one, so the cursor is sampled and the page gets the same mousemove.
  //
  // Windows: the overlay is click-through, and the pet takes clicks only while the window stops
  // being click-through over it. The page's hit test does that as soon as it hears the pointer,
  // through Electron's forwarded moves; but those ride a low-level mouse hook that Windows starves
  // while a program running as administrator is in front (a game with anti-cheat) and drops for
  // good when the app once answers it late, and a long-running Mayorly still stopped taking the
  // tomato after hours. So the shell decides too, from the cursor and the pet's own box: arriving
  // over the pet takes the pointer, leaving lets it go. scripts/e2e-drag.ps1 drags the tomato with
  // real mouse input to hold this to account.

  private carry: Carry | null = null
  /** Which way the tomato looks, as the page was last told, and the pointer's last place and when it got there. */
  private looks: number | null = null
  private lookFrom = { x: NaN, y: NaN, at: 0 }

  /** The tomato looks at a pointer that moves near it, and back to what it was doing once that has gone or lies still. */
  private lookFor(p: Anchor | null) {
    const now = Date.now()
    if (p && (p.x !== this.lookFrom.x || p.y !== this.lookFrom.y)) this.lookFrom = { x: p.x, y: p.y, at: now }
    const a = this.anchor ?? this.defaultAnchor(this.display().workArea)
    const way = p && !this.dragging && !this.heldTimer && this.mode === 'field' && !this.petHidden() && now - this.lookFrom.at < LOOK.restMs ? lookAt(p, a, this.scale, this.looks) : null
    if (way === this.looks) return
    this.looks = way
    if (!this.win.isDestroyed()) this.win.webContents.send(IPC.petWay, { look: way })
  }

  private startHoverPoll() {
    if (this.hoverTimer) return
    this.scheduleHoverPoll(HOVER_POLL_MS)
  }
  /** Fast while the pointer is near the pet, slow while it is across the screen: an all-day app should cost nothing idle. */
  private scheduleHoverPoll(ms: number) {
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = null
      const near = this.pollCursor()
      // Behind a locked screen, or one that is off, nobody points at anything (pace.ts).
      this.scheduleHoverPoll(pace.away() ? HOVER_AWAY_MS : near ? HOVER_POLL_MS : petWindow ? HOVER_IDLE_MS : TAKE_IDLE_MS)
    }, ms)
  }

  private stopHoverPoll() {
    this.lookFor(null)
    if (!this.hoverTimer) return
    clearTimeout(this.hoverTimer)
    this.hoverTimer = null
    this.cursor = { x: NaN, y: NaN, inside: false }
    this.over = false
    this.through = false
  }

  /** Feeds the page the pointer; true when the pointer is near enough to keep polling fast. */
  private pollCursor(): boolean {
    if (!petWindow) return this.pollCursorWin()
    if (this.win.isDestroyed() || this.mode !== 'field' || !this.win.isVisible()) return false
    // Under a finger the pointer is left alone: a made-up move says that no button is down, and one between the press and
    // the first few pixels of a drag let go of the tomato before it had moved.
    if (Date.now() - this.holding < HOLD_MAX_MS) return true
    const p = screen.getCursorScreenPoint()
    const b = this.win.getBounds()
    const near = (mac && this.pollChore(p)) || (p.x >= b.x - HOVER_NEAR_PX && p.x < b.x + b.width + HOVER_NEAR_PX && p.y >= b.y - HOVER_NEAR_PX && p.y < b.y + b.height + HOVER_NEAR_PX)
    const rests = p.x === this.cursor.x && p.y === this.cursor.y
    this.lookFor(p)
    // Only once it rests there: on its way to the tomato, a press must not fall through to what is under it.
    const through = rests && near && !!this.worn.over && !this.dragging && besideStats(p, b, sideOf(this.display().workArea, this.anchor ?? p), this.scale, this.text, this.worn)
    if (through !== this.through) {
      this.through = through
      this.fieldMouse()
    }
    if (rests) return near
    const x = p.x - b.x
    const y = p.y - b.y
    const inside = x >= 0 && y >= 0 && x < b.width && y < b.height
    const wasInside = this.cursor.inside
    this.cursor = { x: p.x, y: p.y, inside }
    if (linux) return near
    const wc = this.win.webContents
    if (inside) wc.sendInputEvent({ type: 'mouseMove', x, y })
    else if (wasInside) wc.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 })
    return near
  }

  /** macOS: the same for the chore's window, which never has the keyboard either; true while the pointer is on it. */
  private choreHover = { x: NaN, y: NaN, inside: false }
  private pollChore(p: Anchor): boolean {
    const w = this.chore && !this.chore.isDestroyed() && this.chore.isVisible() ? this.chore : null
    if (!w) {
      this.choreHover = { x: NaN, y: NaN, inside: false }
      return false
    }
    const b = w.getBounds()
    const was = this.choreHover
    const inside = p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height
    this.choreHover = { x: p.x, y: p.y, inside }
    if (inside && (p.x !== was.x || p.y !== was.y)) w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x - b.x, y: p.y - b.y })
    else if (!inside && was.inside) w.webContents.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 })
    return inside
  }

  /**
   * Windows: the pointer arriving over the pet (or the open drawer) makes the window take it, and
   * leaving lets it go, whatever the page last said; the page's own hit test still answers first
   * whenever it hears the pointer. While the tomato is carried the window keeps it. No made-up
   * mouse moves: one says no button is down and ends a drag the moment it starts. True while near.
   */
  private pollState = ''
  private pollCursorWin(): boolean {
    if (process.env.MAYORLY_DEBUG) {
      const st = `${this.mode} hit=${this.hit} held=${!!this.heldTimer} over=${this.over}`
      if (st !== this.pollState) debug('poll state', (this.pollState = st))
    }
    if (this.win.isDestroyed() || (this.mode !== 'field' && !besidePet(this.mode)) || !this.win.isVisible()) return false
    if (this.mode === 'field' && this.petHidden()) return false
    if (this.heldTimer) return true
    const p = screen.getCursorScreenPoint()
    const b = this.win.getBounds()
    const a = this.anchor ?? this.defaultAnchor(b)
    const over = this.onPet(p, a, b, 0)
    const near = over || this.onPet(p, a, b, PET_NEAR_PX)
    const moved = p.x !== this.cursor.x || p.y !== this.cursor.y
    this.lookFor(p)
    this.cursor = { x: p.x, y: p.y, inside: over }
    const now = Date.now()
    if (over && !this.over) {
      // Arriving: take the pointer, and stand on top again in case a window got above this one.
      this.overAt = now
      this.pin()
      if (!this.hit) this.takeHit(true)
    } else if (!near && this.hit) {
      // Gone: click-through again, and the page hears the pointer leave.
      this.takeHit(false)
      this.win.webContents.sendInputEvent({ type: 'mouseLeave', x: 0, y: 0 })
    }
    this.over = over
    // The window takes the pointer over the pet and the pointer moves there, yet the page hears
    // nothing: say so in the log, with what the shell believes. Only a report; a menu of ours that
    // is open holds the mouse, so it is no case.
    if (over && this.hit && moved && !this.menuOpen && now - this.overAt > DEAF_MS && now - this.heardAt > DEAF_MS && now - this.deafAt > 60_000) {
      this.deafAt = now
      console.warn('[overlay] deaf: the pointer is on the pet and the page hears nothing', JSON.stringify({ mode: this.mode, cursor: p, bounds: b, anchor: a, display: this.displayId, heardMsAgo: now - this.heardAt }))
    }
    return near
  }

  /** The shell's own call on the pointer; the page is told, so its hit test carries on from there rather than from what it last said. */
  private takeHit(hit: boolean) {
    this.setHit(hit)
    this.win.webContents.send(IPC.hit, hit)
  }

  /** The pointer is over the pet's box, or the open drawer's, switch log's or chore's, give or take `margin`. */
  private onPet(p: Anchor, a: Anchor, b: Rectangle, margin: number): boolean {
    if (nearPet(p, a, b, this.scale, this.text, margin, this.worn)) return true
    const pet = petBox(a, b, this.scale, this.text, this.worn)
    const d = this.mode === 'drawer' ? drawerBox(pet, b, sideOf(b, a)) : besidePet(this.mode) ? panelBox(pet, b, sideOf(b, a), LOG) : this.chorePlace()
    if (!d) return false
    return p.x >= d.x - margin && p.x < d.x + d.width + margin && p.y >= d.y - margin && p.y < d.y + d.height + margin
  }
}

/**
 * A display-only window over one display's work area that plays effects: a Mac's coins and impacts,
 * and on any platform an impact on a screen the overlay is not on. It ignores the mouse, never takes
 * focus, and shows only while something plays. Made on first use; closed a while after its last
 * effect (EFFECTS_KEPT_MS), unless `keep` says every screen is on, when it stays warm.
 */
class EffectsWindow {
  private win: BrowserWindow | null = null
  private ready = false
  /** What came while its page was loading, and when. */
  private queue: { e: Effect; from: number }[] = []
  /** How many effects this window was sent: a page that is done with fewer has another on its way. */
  private sent = 0
  private hideTimer: NodeJS.Timeout | null = null
  private closeTimer: NodeJS.Timeout | null = null
  /** Until when what it shows may take. */
  private stays = 0

  constructor(
    private readonly displayId: number,
    private readonly keep: () => boolean,
  ) {}

  private area(): Rectangle | null {
    return screen.getAllDisplays().find((d) => d.id === this.displayId)?.workArea ?? null
  }

  owns(wc: WebContents): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.webContents === wc
  }

  warm() {
    this.make()
    if (!this.win?.isVisible()) this.closeLater()
  }

  play(e: Effect) {
    // Nothing is up that this could end, and one that waits for the page to load need not come up any more.
    if (e.kind === 'voice' && !e.board && !(this.ready && this.win?.isVisible())) {
      this.queue = this.queue.filter((x) => x.e.kind !== 'voice')
      return
    }
    this.make()
    if (this.ready) this.send(e)
    else this.queue.push({ e, from: Date.now() })
  }

  private make() {
    if (this.win) return
    const area = this.area()
    if (!area) return
    const win = new BrowserWindow({
      ...area,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hiddenInMissionControl: true,
      focusable: false,
      alwaysOnTop: true,
      ...(mac ? { type: 'panel' as const } : {}),
      title: 'Mayorly effects',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    this.win = win
    this.sent = 0
    win.setAlwaysOnTop(true, 'screen-saver')
    if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    win.setIgnoreMouseEvents(true)
    const page = process.env.ELECTRON_RENDERER_URL ? `${process.env.ELECTRON_RENDERER_URL}?effects` : null
    if (page) void win.loadURL(page)
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { effects: '1' } })
    win.webContents.on('did-finish-load', () => {
      this.ready = true
      // It begins now and not in its middle, but where other screens play the same wave and are at it.
      for (const { e, from } of this.queue.splice(0)) this.send(e.kind === 'impact' && !this.keep() ? { ...e, at: e.at + Date.now() - from } : e)
    })
    win.on('closed', () => {
      if (this.win !== win) return
      this.win = null
      this.ready = false
    })
  }

  private send(e: Effect) {
    const win = this.win
    const area = this.area()
    if (!win || win.isDestroyed() || !area) return
    if (this.closeTimer) clearTimeout(this.closeTimer)
    this.closeTimer = null
    win.setBounds(area)
    debug('effect', e.kind, e.kind === 'cashin' ? `${e.amount} from ${e.from.x},${e.from.y}` : e.kind === 'impact' ? `${e.impact.style} on display ${this.displayId}` : '')
    win.webContents.send(IPC.effect, e)
    this.sent++
    if (!win.isVisible()) win.showInactive()
    // Whatever happens in the page, the window does not stay, but a question of voice's does until its time is up.
    const now = Date.now()
    this.stays = Math.max(now + 6000, e.kind === 'voice' ? (e.board?.until ?? 0) + 1500 : this.stays)
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = setTimeout(() => this.done(), this.stays - now)
  }

  /** Its page has finished with all it was sent: hide, and close after a while unless it is kept warm. */
  done(heard?: number) {
    if (heard !== undefined && heard < this.sent) return
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
    this.win?.hide()
    this.closeLater()
  }

  private closeLater() {
    if (this.closeTimer) clearTimeout(this.closeTimer)
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null
      if (this.keep()) return
      if (this.win && !this.win.isDestroyed() && !this.win.isVisible()) this.win.close()
    }, EFFECTS_KEPT_MS)
  }

  close() {
    if (this.hideTimer) clearTimeout(this.hideTimer)
    if (this.closeTimer) clearTimeout(this.closeTimer)
    if (this.win && !this.win.isDestroyed()) this.win.close()
    this.win = null
    this.ready = false
  }
}
