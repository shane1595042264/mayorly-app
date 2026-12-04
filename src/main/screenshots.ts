import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, statSync, watch, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, clipboard, nativeImage, type NativeImage } from 'electron'
import { FEEDBACK_SHOT_PX } from '../shared/feedback'
import { log } from './log'

// A screenshot taken while the deck is open is offered as feedback (MAYOR-45): the deck opens
// its feedback card with the picture attached. Two ways a screenshot arrives: a file in the
// folder the system saves them to (a Mac's screencapture location, else the Desktop; Windows'
// Pictures\Screenshots), or a picture put on the clipboard (Cmd+Ctrl+Shift+4, Win+Shift+S).
// The folder is watched from the first time the deck opens, not at launch, so the Mac asks
// for the Desktop only when the deck is in use; the clipboard is read once a second only while
// the deck is open. Nothing is read while it is closed, and nothing is sent until you press Send.

const FRESH_MS = 15_000

function screenshotDir(): Promise<string | null> {
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      execFile('defaults', ['read', 'com.apple.screencapture', 'location'], (err, out) => {
        const dir = !err && out.trim() ? out.trim().replace(/^~/, homedir()) : join(homedir(), 'Desktop')
        resolve(existsSync(dir) ? dir : null)
      })
    })
  }
  if (process.platform === 'win32') {
    const dirs = [join(app.getPath('pictures'), 'Screenshots'), process.env.OneDrive ? join(process.env.OneDrive, 'Pictures', 'Screenshots') : '']
    return Promise.resolve(dirs.find((d) => d && existsSync(d)) ?? null)
  }
  return Promise.resolve(null)
}

const shrink = (img: NativeImage): string => {
  const { width, height } = img.getSize()
  const scale = Math.min(1, FEEDBACK_SHOT_PX / Math.max(width, height))
  const out = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' }) : img
  return `data:image/jpeg;base64,${out.toJPEG(85).toString('base64')}`
}

/** The clipboard's picture as PNG bytes, or null (Electron 44's clipboard is async, as the web's). */
async function clipPng(): Promise<Buffer | null> {
  try {
    if (!(await clipboard.has('image/png'))) return null
    const item = (await clipboard.read()).find((i) => i.types.includes('image/png'))
    if (!item) return null
    const blob = (await item.getType('image/png')) as Blob
    return Buffer.from(await blob.arrayBuffer())
  } catch {
    return null
  }
}

const sigOf = (b: Buffer | null) => (b ? createHash('sha1').update(b).digest('hex') : null)

export function screenshotWatch(offer: (dataUrl: string) => void) {
  let open = false
  let watcher: FSWatcher | null = null
  let watching = false
  let poll: NodeJS.Timeout | null = null
  let lastClip: string | null = null
  const seen = new Set<string>()

  const fromFile = (dir: string, name: string) => {
    if (!open || name.startsWith('.') || !/\.(png|jpe?g)$/i.test(name) || seen.has(name)) return
    const file = join(dir, name)
    // The system writes the file in steps; read it once it has settled.
    setTimeout(() => {
      try {
        if (!open || seen.has(name) || Date.now() - statSync(file).mtimeMs > FRESH_MS) return
        const img = nativeImage.createFromPath(file)
        if (img.isEmpty()) return
        seen.add(name)
        offer(shrink(img))
        log.info('[feedback] screenshot offered from the folder')
      } catch {
        // gone or unreadable: not a screenshot for us
      }
    }, 700)
  }

  const startWatching = async () => {
    if (watching) return
    watching = true
    const dir = await screenshotDir()
    if (!dir) return
    try {
      watcher = watch(dir, (_ev, name) => name && fromFile(dir, name.toString()))
    } catch (err) {
      log.warn('[feedback] cannot watch', dir, err instanceof Error ? err.message : String(err))
    }
  }

  return {
    /** The deck opened or closed. */
    deck(isOpen: boolean) {
      if (isOpen === open) return
      open = isOpen
      if (poll) clearInterval(poll)
      poll = null
      if (!open) return
      void startWatching()
      void clipPng().then((b) => (lastClip = sigOf(b)))
      let busy = false
      poll = setInterval(() => {
        if (busy) return
        busy = true
        void clipPng().then((b) => {
          busy = false
          const sig = sigOf(b)
          if (!b || !sig || sig === lastClip || !open) return
          lastClip = sig
          const img = nativeImage.createFromBuffer(b)
          if (img.isEmpty()) return
          offer(shrink(img))
          log.info('[feedback] screenshot offered from the clipboard')
        })
      }, 1000)
    },
    stop() {
      if (poll) clearInterval(poll)
      watcher?.close()
    },
  }
}
