import { Menu, Tray, nativeImage, shell, app, type BrowserWindow, type MenuItemConstructorOptions, type NativeImage } from 'electron'
import { blockView, clock, type MayorlyState } from '@core/index'
import tray1x from '../../build/tomato@1x.png?asset'
import tray2x from '../../build/tray.png?asset'
import type { Engine } from './engine'
import type { Overlay } from './overlay'
import type { Updates } from './updates'
import type { VoiceService } from './voice/service'

export interface TrayActions {
  command: (cmd: 'plus' | 'capture' | 'palette' | 'deck' | 'feedback') => void
  togglePause: () => void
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

  const rebuild = (s: MayorlyState) => {
    const status = statusOf(s)
    tray.setToolTip(`Mayorly  ${status}`)
    tray.setContextMenu(Menu.buildFromTemplate(items(s, status)))
  }

  const items = (s: MayorlyState, status: string): MenuItemConstructorOptions[] => {
    const hk = s.settings.hotkeys
    const voice = act.voice.status()
    return [
      { label: status, enabled: false },
      { type: 'separator' },
      { label: 'Swap', accelerator: hk.plus, click: () => act.command('plus') },
      { label: 'Capture', accelerator: hk.capture, click: () => act.command('capture') },
      { label: 'Do anything', accelerator: hk.palette || undefined, click: () => act.command('palette') },
      { label: 'Deck', accelerator: hk.deck, click: () => act.command('deck') },
      { label: 'Immersive', accelerator: hk.immersive || undefined, click: () => overlay.toggleImmersive() },
      { label: 'Send feedback', click: () => act.command('feedback') },
      {
        label: s.desk.status === 'running' ? 'Hold' : 'Resume',
        accelerator: hk.pause,
        enabled: s.desk.status !== 'idle',
        click: act.togglePause,
      },
      { label: overlay.win.isVisible() ? 'Hide HUD' : 'Show HUD', accelerator: hk.hide, click: () => { overlay.toggleVisible(); rebuild(engine.state) } },
      { label: s.desk.holster ? `Switch to ${s.desk.holster.block.label}` : 'Switch session', accelerator: hk.switch, enabled: !!s.desk.holster, click: () => engine.act({ type: 'desk/switch' }, { cause: 'you', via: 'The tray menu: Switch' }) },
      { label: 'Clear entry', accelerator: hk.clear, enabled: !!s.desk.block?.entryId, click: () => { const id = engine.state.desk.block?.entryId; if (id) engine.act({ type: 'entry/complete', id }) } },
      ...(voice.phase === 'on' ? [{ label: voice.asleep ? 'Wake voice' : 'Put voice to sleep', accelerator: hk.voice || undefined, click: () => act.voice.toggle() }] : []),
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
      { label: 'Quit Mayorly', click: () => app.quit() },
    ]
  }
  const statusOf = (s: MayorlyState) => {
    const v = blockView(s, Date.now())
    return !v ? 'Desk idle'
      : v.status === 'paused' ? `Holding  ${v.block.label}`
        : v.block.kind === 'leisure' ? `Couch  ${v.block.label}  ${v.remainingMs !== null ? clock(v.remainingMs) : ''}`
          : v.block.kind === 'rest' ? `${v.block.label}  ${v.remainingMs !== null ? clock(v.remainingMs) : ''}`
            : `${v.ledger?.code ?? 'FREE'}  ${v.entry?.title ?? v.block.label}`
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
    const key = JSON.stringify([s.desk.status, s.desk.block?.label, s.desk.block?.entryId, s.desk.holster?.block.label ?? null, s.settings.hotkeys, s.settings.openAtLogin])
    if (key !== last) {
      last = key
      rebuild(s)
    }
  })
  const popup = (win: BrowserWindow) => {
    const s = engine.state
    overlay.menuOpen = true
    Menu.buildFromTemplate(items(s, statusOf(s))).popup({ window: win, callback: () => { overlay.menuOpen = false } })
  }
  return { tray, popup, again: () => rebuild(engine.state) }
}
