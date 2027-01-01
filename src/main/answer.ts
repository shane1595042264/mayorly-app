import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, clipboard, ipcMain, screen, shell, systemPreferences, type Rectangle } from 'electron'
import { makeAsks, type AsksDeps, type AskWho } from '../shared/ask'
import { ASK, askBox, askPlace, askSide, GLIDE_MS, glided, movedTo, SIDE, sideBox, sidedTo, type AskPlace, type AskSide } from '../shared/askbox'
import { PLAN_IDS, type PlanId } from '../shared/ai/plans'
import { IPC, type AskSet } from '../shared/bridge'
import { lettingGo } from './keyback'
import { log } from './log'

// The window with an AI's answer (MAYOR-89, shared/ask.ts, hud/Answer.tsx): over everything, on every desktop, and it never
// takes the keyboard by itself, since "ask AI" is said while one types somewhere else. As tall as what is in it, so its
// shortcut brings up one line to write in, which grows with the answer (MAYOR-146); or a panel down the side of the screen,
// as a browser's own. Where it was moved to is kept for the next time (answer.json beside the save).

const mac = process.platform === 'darwin'
/** Kept unseen so long after it was closed: the next question is up at once, and then its page is given back. */
const KEEP_MS = 10 * 60_000
/** It shows as its page says how tall it is, so that nothing jumps, and after so long whatever that does. */
const SHOW_MS = 700
/** A window is let go of when it has stood still for so long. */
const STILL_MS = 250
/** As a screen comes or goes the system moves windows by itself for a moment. */
const SCREENS_MS = 1_500
/** The keyboard may come and go as it is brought up. */
const COMES_MS = 400

export interface AnswersDeps extends Pick<AsksDeps, 'tz' | 'how' | 'answer' | 'look'> {
  dataDir: string
  /** The tomato's screen, without its menu bar and dock. */
  home(): Rectangle
  about(): { canSay: boolean; hears: boolean; who: AskWho; text: number; sound: boolean }
  /** It was opened to ask something, so what is said next is the question; or no more. */
  listen(on: boolean): void
  /** The side the tomato is not on. */
  free(): 'left' | 'right'
  /** Something was set in the window itself. */
  set(patch: AskSet): void
  /** Settings looks: who is signed in, and whether the screen may be seen. `anew`: somebody asked for it. */
  check(anew: boolean): void
  /** The screen is to be seen: macOS's question for that. */
  letSee(): void
  /** One of the makers' programs is to be brought here, or signed in. */
  setUp(id: PlanId): void
  /** Reads these out loud, or no more (null). Why not, or null when it does. */
  read(pieces: string[] | null): string | null
  /** What was asked out loud is answered out loud too. */
  reads(): boolean
  /** Settings, where it says who can answer. */
  keys(): void
  /** It came up, or is closed. */
  changed(): void
  /** Settings shows who may answer, too. */
  tell(who: AskWho): void
  /** A panel of Mayorly's own is open, over everything: under it an answer would come up unseen. */
  covered(): boolean
  /** The screens are black, or Immersive is on one. */
  dark(): boolean
  immersive(): boolean
  /** The pet goes over it, where the system has the window that came up last on top. */
  under(): void
}

export function makeAnswers(o: AnswersDeps) {
  const file = join(o.dataDir, 'answer.json')
  let [place, side] = ((): [AskPlace | null, AskSide | null] => {
    try {
      const x: unknown = JSON.parse(readFileSync(file, 'utf8'))
      return [askPlace(x), askSide(x)]
    } catch {
      return [null, null]
    }
  })()
  const sided = () => o.about().who.place === 'panel'
  /** Only the line to write in: nothing has been asked. */
  const bare = () => !sided() && !asks.view().turns.length
  const areas = () => screen.getAllDisplays().map((d) => d.workArea)
  const box = () => (sided() ? sideBox(o.about().text, side, areas(), o.home(), o.free()) : askBox(wants, o.about().text, place, areas(), o.home()))
  let win: BrowserWindow | null = null
  let up = false
  let wants: number = ASK.bar
  /** The box it was given last: what differs from it was done by hand. */
  let given: Rectangle | null = null
  let glides: NodeJS.Timeout | undefined
  let still: NodeJS.Timeout | undefined
  let late: NodeJS.Timeout | undefined
  let gone: NodeJS.Timeout | undefined
  let screens = 0
  /** Opened by its shortcut: it has the keyboard as it comes up. */
  let keys = false
  let came = 0
  /** Something is written in it that nobody was asked yet. */
  let typed = false
  let seen = ''
  /** When it was asked for last, or came, or was read: "say that again" is of it for a while. */
  let at = 0

  const alive = () => (win && !win.isDestroyed() ? win : null)
  const asks = makeAsks({
    now: () => Date.now(), tz: o.tz, how: o.how, about: o.about, answer: o.answer, look: o.look,
    show: (v) => alive()?.webContents.send(IPC.ask, v),
    done(pieces, said) {
      at = Date.now()
      if (said && up && o.reads() && pieces.length) o.read(pieces)
    },
    log: (...a) => log.info('[ask]', ...a),
  })

  /** What somebody did to it by hand is kept. */
  function byHand() {
    const w = alive()
    if (!w || !given || !w.isVisible() || Date.now() - screens < SCREENS_MS) return
    const is = w.getBounds()
    if (sided()) {
      const now = sidedTo(given, is, side, areas(), o.home())
      if (!now) return
      side = now
      // Let go anywhere, it goes to the side.
      given = box()
      w.setBounds(given)
    } else {
      const now = movedTo(given, is, place, bare())
      if (!now) return
      place = now
      given = is
    }
    try {
      writeFileSync(file, JSON.stringify({ ...place, ...(side ? { side } : {}) }))
    } catch (err) {
      log.warn('[ask]', 'where its window stands was not kept:', err instanceof Error ? err.message : String(err))
    }
  }
  /** A dialog of the system's is up, which no window of ours may stand over. */
  let yields = false
  /**
   * Under the pet, and over everything else: a panel that is open, Immersive, and on Windows a game or a film in full
   * screen and the taskbar, where "floating" is beneath those. On a Mac it is over an app in full screen all the same,
   * and out of the way of the menus. Under the black of an eye break.
   */
  function level() {
    const w = alive()
    if (!w) return
    if (yields) return w.setAlwaysOnTop(false)
    if (o.dark()) return w.setAlwaysOnTop(true, 'floating')
    const covered = o.covered()
    if (mac && !covered && !o.immersive()) w.setAlwaysOnTop(true, 'floating')
    else w.setAlwaysOnTop(true, 'screen-saver', covered ? 1 : -1)
    if (!w.isVisible()) return
    if (covered) w.moveTop()
    else o.under()
  }
  const put = (w: BrowserWindow, to: Rectangle) => w.setBounds((given = to))
  /** `screens`: they have changed, and what the system did with the window meanwhile was nobody's doing. */
  function stand(screens = false) {
    const w = alive()
    if (!w || !up) return
    clearInterval(glides)
    if (!screens) byHand()
    const [from, to] = [given, box()]
    // It grows and shrinks before one's eyes, and jumps only where there is nothing to see of it, or somebody wants no motion.
    if (screens || !from || !w.isVisible() || sided() || Math.abs(from.height - to.height) < 2 || systemPreferences.getAnimationSettings().prefersReducedMotion) return put(w, to)
    const t0 = Date.now()
    glides = setInterval(() => {
      if (w.isDestroyed() || !up || Date.now() - t0 >= GLIDE_MS) clearInterval(glides)
      if (w.isDestroyed() || !up) return
      // Taken hold of on its way, it goes with the hand.
      if (movedTo(given!, w.getBounds(), place, true)) return stand()
      put(w, glided(from, to, Date.now() - t0))
    }, 1000 / 60)
  }
  function reveal() {
    clearTimeout(late)
    const w = alive()
    if (!w || !up || w.isVisible()) return
    given = null
    stand()
    came = Date.now()
    if (keys) toKeys(w)
    else w.showInactive()
    level()
  }
  function toKeys(w: BrowserWindow) {
    w.show()
    w.focus()
    w.webContents.focus()
  }

  function make(): BrowserWindow {
    const w = new BrowserWindow({
      ...box(),
      minWidth: Math.min(ASK.least.width, SIDE.least),
      minHeight: ASK.least.height,
      show: false,
      frame: false,
      roundedCorners: false,
      backgroundColor: '#101315',
      hasShadow: true,
      resizable: true,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      // The first click on a button is that click, and no click to wake the window.
      acceptFirstMouse: true,
      ...(mac ? { type: 'panel' } : {}),
      title: 'Mayorly: Ask AI',
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/index.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        spellcheck: false,
      },
    })
    w.setAlwaysOnTop(true, 'floating')
    if (mac) w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    // What an answer links to opens in the browser, never in here.
    w.webContents.setWindowOpenHandler(({ url }) => (open(url), { action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('render-process-gone', (_e, d) => {
      log.warn('[ask]', `its page went: ${d.reason}`)
      if (!w.isDestroyed()) w.destroy()
    })
    for (const what of ['move', 'resize'] as const) w.on(what as 'move', () => {
      clearTimeout(still)
      still = setTimeout(byHand, STILL_MS)
    })
    // Left with nothing asked and nothing written, the line would only stand in the way.
    w.on('blur', () => {
      if (up && !typed && Date.now() - came > COMES_MS && bare()) close()
    })
    w.on('closed', () => {
      if (win !== w) return
      win = null
      if (up) close()
    })
    if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}?answer`)
    else void w.loadFile(join(import.meta.dirname, '../renderer/index.html'), { query: { answer: '1' } })
    return w
  }

  function ask(words: string, or: string | null, said: boolean, to: PlanId[] | null = null) {
    o.read(null)
    if (keys) o.listen(false)
    clearTimeout(gone)
    const was = up
    up = true
    at = Date.now()
    asks.ask(words, or, said, to)
    if (!asks.view().turns.length) return void (was || (up = false))
    if (!alive()) win = make()
    level()
    if (!win!.isVisible()) {
      clearTimeout(late)
      late = setTimeout(reveal, SHOW_MS)
    }
    if (!was) o.changed()
  }
  /**
   * Its shortcut (MAYOR-132): up at once with the cursor in it, and with the screen as it was when it was pressed. Pressed
   * again with the cursor there, it goes.
   */
  async function toAsk() {
    const was = up
    if (was && alive()?.isFocused()) return close()
    o.read(null)
    clearTimeout(gone)
    up = keys = true
    at = came = Date.now()
    const looked = asks.open(o.look())
    if (!alive()) win = make()
    // On a Mac the picture leaves Mayorly's own windows out. Elsewhere it is taken first, or this one would be on it.
    if (!mac && !win!.isVisible()) await Promise.race([looked, new Promise((r) => setTimeout(r, SHOW_MS))])
    if (!up || !alive()) return
    level()
    if (win!.isVisible()) toKeys(win!)
    else {
      clearTimeout(late)
      late = setTimeout(reveal, was ? 0 : SHOW_MS)
    }
    o.listen(true)
    if (!was) o.changed()
  }
  function close() {
    if (!up) return
    clearInterval(glides)
    byHand()
    up = typed = false
    if (keys) o.listen(false)
    keys = false
    clearTimeout(late)
    o.read(null)
    asks.clear()
    const w = alive()
    if (w) {
      // Empty by the time it comes up again.
      w.webContents.send(IPC.ask, asks.view())
      lettingGo(w)
      w.hide()
      clearTimeout(gone)
      gone = setTimeout(() => {
        if (!up) alive()?.destroy()
      }, KEEP_MS)
    }
    o.changed()
  }
  function copy(): string {
    const a = asks.last()
    if (a) clipboard.writeText(a.text)
    return a ? 'Copied the answer' : 'There is no answer yet'
  }
  const read = (): string | null => ((a) => (a ? o.read(a.pieces) : 'There is no answer yet'))(asks.last())
  function open(url: unknown) {
    if (typeof url === 'string' && /^(?:https?:\/\/|mailto:)/i.test(url)) void shell.openExternal(url)
  }

  for (const what of ['display-added', 'display-removed', 'display-metrics-changed'] as const) screen.on(what as 'display-added', () => {
    screens = Date.now()
    if (up) setTimeout(() => stand(true), SCREENS_MS + 50)
  })
  ipcMain.handle(IPC.askGet, () => asks.view())
  ipcMain.handle(IPC.askWho, () => o.about().who)
  ipcMain.on(IPC.askText, (_e, text: unknown) => typeof text === 'string' && ask(text.slice(0, 2000), null, false))
  ipcMain.on(IPC.askDo, (_e, what: unknown) => {
    if (what === 'again') {
      o.read(null)
      asks.again()
    } else if (what === 'stop') {
      asks.stop()
      // Nothing had come yet, and nothing was asked before it: there is nothing to look at.
      if (!asks.view().turns.length) close()
    }
    else if (what === 'leave') asks.leave()
    else if (what === 'writes') {
      typed = true
      o.listen(false)
    }
    else if (what === 'empty') typed = false
    else if (what === 'copy') copy()
    // Settings opens over the same place, and a click on this window would close it again.
    else if (what === 'keys') {
      close()
      o.keys()
    }
    else if (what === 'close') close()
  })
  ipcMain.on(IPC.askSet, (_e, patch: unknown) => {
    if (!patch || typeof patch !== 'object') return
    // Where it stood as the other kind is that one's.
    if (up) byHand()
    const p = patch as AskSet
    o.set({
      ...(typeof p.askModel === 'string' ? { askModel: p.askModel } : {}),
      ...(p.askScreen === 'off' || p.askScreen === 'active' || p.askScreen === 'main' ? { askScreen: p.askScreen } : {}),
      ...(p.askPlace === 'panel' || p.askPlace === 'window' ? { askPlace: p.askPlace } : {}),
    })
  })
  ipcMain.on(IPC.askCheck, (_e, anew: unknown) => o.check(anew === true))
  ipcMain.on(IPC.askSee, () => o.letSee())
  ipcMain.on(IPC.askSetUp, (_e, id: unknown) => PLAN_IDS.includes(id as PlanId) && o.setUp(id as PlanId))
  ipcMain.on(IPC.askSay, (_e, on: unknown) => void (on ? read() : o.read(null)))
  ipcMain.on(IPC.askOpen, (_e, url: unknown) => open(url))
  ipcMain.on(IPC.askFit, (e, height: unknown) => {
    if (e.sender !== alive()?.webContents || typeof height !== 'number' || !(height > 0)) return
    const same = Math.ceil(height) === wants
    wants = Math.ceil(height)
    if (!win!.isVisible()) reveal()
    else if (!same) stand()
  })

  return {
    /** Asked out loud. */
    ask: (words: string, or: string | null, to: PlanId[] | null = null) => ask(words, or, true, to),
    /** What is asked now goes on from what is in it. */
    follows: () => up && (asks.follows() || keys),
    /** Its shortcut. */
    open: () => void toAsk(),
    /** When it was asked for last, or came, or was read; null while it is not on the screen. */
    at: () => (up ? at : null),
    close,
    /** What there is to say of it that the window does not show. */
    does(what: 'close' | 'read' | 'copy'): string | null {
      if (what === 'copy') return copy()
      if (what === 'read') return read()
      close()
      return null
    },
    /** It is being read out loud, or no more. */
    said(on: boolean) {
      at = Date.now()
      asks.saying(on)
    },
    /** Something it goes by has changed: a key, a plan, voice, how big its text is, where it stands. */
    look() {
      const now = JSON.stringify(o.about())
      if (now === seen) return
      seen = now
      if (up) {
        alive()?.webContents.send(IPC.ask, asks.view())
        given = null
        stand()
      }
      o.tell(o.about().who)
    },
    /** A panel of Mayorly's own opened or closed, Immersive too, or the screens go black. */
    level,
    /** While a dialog of the system's is up. */
    yieldTo(on: boolean) {
      yields = on
      level()
    },
    /** It has the keyboard. */
    focused: () => !!alive()?.isFocused(),
  }
}
