import { Menu, Tray, nativeImage, shell, type BrowserWindow, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { blockView, clearing, clock, clockHere, quickSwitch, type MayorlyState } from '@core/index'
import { trayDesk } from '../shared/traydesk'
import tray1x from '../../build/tomato@1x.png?asset'
import tray2x from '../../build/tray.png?asset'
import type { Engine } from './engine'
import type { Overlay } from './overlay'
import type { Updates } from './updates'
import type { VoiceService } from './voice/service'

export interface TrayActions {
  command: (cmd: 'plus' | 'capture' | 'find' | 'palette' | 'deck' | 'feedback' | 'run:help' | 'run:welcome') => void
  togglePause: () => void
  quit: () => void
  dataDir: string
  updates: Updates
  voice: Pick<VoiceService, 'toggle' | 'status'>
}

/**
 * Windows takes the 2x tomato and scales it to the tray. The macOS menu bar is 16 points,
 * so it gets the hand-drawn 16 px tomato as 1x and the same pixels doubled as 2x; file
 * name conventions (@2x) do not survive bundling, so the pair is built here.
 */
function trayImage(): NativeImage {
  if (process.platform !== 'darwin') return nativeImage.createFromPath(tray2x)
  const img = nativeImage.createFromPath(tray1x)
  const twice = nativeImage.createFromPath(tray2x)
  img.addRepresentation({ scaleFactor: 2, width: 32, height: 32, buffer: twice.toBitmap() })
  return img
}

/** The tray icon, `popup`: the same menu at the pointer, for a right click on the tomato, and `again`: something it shows changed. */
export function createTray(engine: Engine, overlay: Overlay, act: TrayActions): { tray: Tray; popup: (win: BrowserWindow) => void; again: () => void } {
  const tray = new Tray(trayImage())
  tray.setToolTip('Mayorly')
  // On macOS a click opens the menu itself (and would fire this as well); Deck is in the menu.
  if (process.platform !== 'darwin') tray.on('click', () => act.command('deck'))

  const time = clockHere
  /** Looks again once the chore just done has stopped showing: that is no change of the desk, so nothing else would. */
  let again: ReturnType<typeof setTimeout> | null = null
  const rebuild = (s: MayorlyState) => {
    // Both are gone in the last moments of a quit, when something may still have changed.
    if (tray.isDestroyed() || overlay.win.isDestroyed()) return
    const d = trayDesk(s, Date.now(), time)
    if (again) clearTimeout(again)
    again = d.soon ? setTimeout(() => rebuild(engine.state), 4500) : null
    tray.setToolTip(`Mayorly  ${d.status}`)
    tray.setContextMenu(Menu.buildFromTemplate(items(s)))
  }

  const items = (s: MayorlyState): MenuItemConstructorOptions[] => {
    const hk = s.settings.hotkeys
    const voice = act.voice.status()
    const d = trayDesk(s, Date.now(), time)
    // What each comes to is asked again as it is pressed: a menu can stand open while the desk goes on.
    const switchNow = () => {
      const a = quickSwitch(engine.state)
      if (a) engine.act(a, { cause: 'you', via: 'The tray menu: Switch' })
    }
    const doneNow = () => {
      const c = clearing(engine.state, Date.now())
      if (c) engine.act(c.action, { cause: 'you', via: c.what === 'couch' ? 'The tray menu: Done; back to the task before it' : 'The tray menu: Done; the desk took the next' })
    }
    return [
      { label: d.status, enabled: false },
      { label: d.pause.label, accelerator: hk.pause || undefined, enabled: d.pause.on, click: act.togglePause },
      { label: d.switch.label, accelerator: hk.switch || undefined, enabled: !!d.switch.go, click: switchNow },
      { label: d.done.label, accelerator: hk.clear || undefined, enabled: !!d.done.go, click: doneNow },
      { type: 'separator' },
      { label: 'Write something down', accelerator: hk.capture || undefined, click: () => act.command('capture') },
      { label: 'Find or start a task', accelerator: hk.find || undefined, click: () => act.command('find') },
      { label: 'Swap menu', accelerator: hk.plus || undefined, click: () => act.command('plus') },
      { label: 'Do anything', accelerator: hk.palette || undefined, click: () => act.command('palette') },
      { type: 'separator' },
      { label: 'Open the deck', accelerator: hk.deck || undefined, click: () => act.command('deck') },
      { label: 'Immersive', accelerator: hk.immersive || undefined, click: () => overlay.toggleImmersive() },
      { label: overlay.win.isVisible() ? 'Hide the tomato' : 'Show the tomato', accelerator: hk.hide || undefined, click: () => { overlay.toggleVisible(); rebuild(engine.state) } },
      ...(voice.phase === 'on' ? [{ label: voice.asleep ? 'Wake voice' : 'Put voice to sleep', accelerator: hk.voice || undefined, click: () => act.voice.toggle() }] : []),
      { type: 'separator' },
      { label: 'Help', click: () => act.command('run:help') },
      { label: 'Show the welcome again', click: () => act.command('run:welcome') },
      { label: 'Send feedback', click: () => act.command('feedback') },
      { type: 'separator' },
      {
        label: 'Display',
        submenu: overlay.displays().map((d) => ({
          label: d.label,
          type: 'radio' as const,
          checked: d.current,
          click: () => overlay.moveTo(d.id),
        })),
      },
      {
        label: 'Open at login',
        type: 'checkbox',
        checked: s.settings.openAtLogin,
        click: (item) => engine.act({ type: 'settings/update', patch: { openAtLogin: item.checked } }),
      },
      { label: 'Open data folder', click: () => void shell.openPath(act.dataDir) },
      { type: 'separator' },
      ...(act.updates.ready() ? [{ label: `Restart to update to ${act.updates.ready()}`, click: () => act.updates.install() }] : []),
      { label: 'Quit Mayorly', click: act.quit },
    ]
  }

  rebuild(engine.state)
  act.updates.onReady(() => rebuild(engine.state))
  // macOS: the running block's clock beside the tomato, when asked for. The heartbeat only
  // pushes state when something is due, so the title keeps its own second.
  let lastTitle = ''
  const title = () => {
    if (process.platform !== 'darwin') return
    const s = engine.state
    const v = s.settings.trayTimer ? blockView(s, Date.now()) : null
    const next = v && v.status === 'running' && v.remainingMs !== null ? ` ${clock(v.remainingMs)}` : v && v.status === 'paused' ? ' held' : ''
    if (next === lastTitle) return
    lastTitle = next
    tray.setTitle(next, { fontType: 'monospacedDigit' })
  }
  if (process.platform === 'darwin') setInterval(title, 1000)
  let last = ''
  engine.on((s) => {
    title()
    // Only rebuild when something the menu shows has changed, not on every tick.
    const key = JSON.stringify([trayDesk(s, Date.now(), time), s.settings.hotkeys, s.settings.openAtLogin])
    if (key !== last) {
      last = key
      rebuild(s)
    }
  })
  const popup = (win: BrowserWindow) => {
    overlay.menuOpen = true
    Menu.buildFromTemplate(items(engine.state)).popup({ window: win, callback: () => { overlay.menuOpen = false } })
  }
  return { tray, popup, again: () => rebuild(engine.state) }
}
