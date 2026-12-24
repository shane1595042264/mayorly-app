import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, MessageChannelMain, session, utilityProcess, type UtilityProcess } from 'electron'
import type { Ears } from './service'
import { MIC_PORT, MIC_SAYS, MIC_TALK, type FromEar, type FromMic, type MicWant } from './wire'

// What voice hears with: a process of its own for the models (ear.ts) and a hidden page for the microphone
// (renderer/src/mic), which also plays what Mayorly says out loud. What is heard goes from the one to the other over a
// port, never through here.

/** Where the engine is found: beside the packaged app's own files, as electron-builder.yml puts it there. */
export const engineRoot = () => (app.isPackaged ? join(process.resourcesPath, 'voice-engine/') : join(app.getAppPath(), '/'))

/** In memory only, and nobody else's: what it may do is said below. */
const PARTITION = 'mayorly-mic'

export function realEars(models: string): Ears {
  let ear: UtilityProcess | null = null
  let fromEar: Parameters<Ears['start']>[0] = () => {}
  let win: BrowserWindow | null = null
  let loaded = false
  let wanted: MicWant | null = null
  let fromMic: (m: FromMic) => void = () => {}

  ipcMain.on(MIC_SAYS, (e, m: FromMic) => {
    if (win && !win.isDestroyed() && e.sender === win.webContents) fromMic(m)
  })

  const join_ = () => {
    if (!ear || !win || !loaded || !wanted) return
    const { port1, port2 } = new MessageChannelMain()
    ear.postMessage({ type: 'sound' }, [port2])
    win.webContents.postMessage(MIC_PORT, wanted, [port1])
    wanted = null
  }

  /** The microphone's page may open a microphone, and nothing else may do anything there. */
  const page = () => {
    const ses = session.fromPartition(PARTITION)
    const its = (wc: Electron.WebContents | null) => !!win && !win.isDestroyed() && wc === win.webContents
    ses.setPermissionRequestHandler((wc, permission, done, d) => done(permission === 'media' && its(wc) && !(d as { mediaTypes?: string[] }).mediaTypes?.includes('video')))
    ses.setPermissionCheckHandler((wc, permission, _from, d) => permission === 'media' && its(wc) && d.mediaType !== 'video')
    const w = new BrowserWindow({
      show: false, width: 200, height: 100, frame: false, focusable: false, skipTaskbar: true, title: 'Mayorly microphone',
      webPreferences: { preload: join(import.meta.dirname, '../preload/mic.cjs'), partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' },
    })
    win = w
    loaded = false
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.on('did-finish-load', () => {
      if (win !== w) return
      loaded = true
      join_()
    })
    w.webContents.on('render-process-gone', (_e, d) => {
      if (win === w) fromEar({ type: 'gone', why: `its microphone's page went: ${d.reason}` })
    })
    void w.loadFile(join(import.meta.dirname, '../renderer/mic.html'))
  }

  return {
    start(on) {
      fromEar = on
      const p = utilityProcess.fork(join(import.meta.dirname, 'ear.js'), [], { serviceName: 'Mayorly voice', stdio: 'pipe' })
      ear = p
      let errors = ''
      p.stdout?.resume()
      p.stderr?.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
      p.on('message', (m: FromEar) => {
        if (ear === p) on(m)
      })
      p.on('exit', (code) => {
        if (ear !== p) return
        ear = null
        on({ type: 'gone', why: `code ${code}${errors.trim() ? `, ${errors.trim().replace(/\s+/g, ' ')}` : ''}` })
      })
      p.postMessage({ type: 'start', root: engineRoot(), models })
    },
    post: (m) => void ear?.postMessage(m),
    talk(m) {
      if (win && loaded && !win.isDestroyed()) win.webContents.send(MIC_TALK, m)
    },
    open(want, on) {
      fromMic = on
      wanted = want
      if (win) join_()
      else page()
    },
    stop() {
      const [p, w] = [ear, win]
      ear = win = wanted = null
      loaded = false
      // One started in this same instant has no process to end yet.
      if (p && p.pid === undefined) p.once('spawn', () => p.kill())
      else p?.kill()
      if (w && !w.isDestroyed()) w.destroy()
    },
  }
}
