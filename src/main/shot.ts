import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, desktopCapturer, screen, shell } from 'electron'
import type { Picture } from '../shared/ai/answer'
import { log } from './log'

// The screen as it was when somebody asked an AI something (MAYOR-101): taken as they ask, only where they have turned
// that on, handed to whoever answers and kept nowhere. On a Mac by a helper (shot.swift, built into the app's Resources by
// scripts/mac-watch.mjs), which knows the screen in use and leaves Mayorly's own windows out, once macOS allows it, under
// Screen & System Audio Recording. Elsewhere, and on a Mac before macOS 14, by Electron.

/** No side longer than this: small print can still be read, and it goes out in a moment. */
const MOST = 1920
const mac = process.platform === 'darwin'
const helper = () => (app.isPackaged ? join(process.resourcesPath, 'shot') : join(app.getAppPath(), 'build', 'mac', 'shot'))
const PAGE = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
export const NOT_ALLOWED = 'macOS has not allowed Mayorly to see the screen'

export interface Shots {
  /** Whether the computer lets Mayorly see the screen, as far as is known; null: nobody has looked. */
  sees(): boolean | null
  /** Looks again. */
  check(): Promise<void>
  /** macOS's own question the first time, its page in System Settings after that. */
  ask(): Promise<void>
  /** The screen, or why there is none. */
  take(which: 'active' | 'main'): Promise<Picture | string>
}

interface Told { ok?: boolean; why?: string; data?: string; width?: number; height?: number }

export function shots(o: { dataDir: string; changed(): void }): Shots {
  const file = join(o.dataDir, 'screen.json')
  let sees: boolean | null = mac ? null : true
  const set = (now: boolean) => {
    if (now === sees) return
    sees = now
    o.changed()
  }
  const run = (args: string[], timeout: number): Promise<Told> =>
    new Promise((done) => {
      execFile(helper(), args, { timeout, maxBuffer: 32 << 20 }, (err, out) => {
        try {
          done(JSON.parse(String(out)) as Told)
        } catch {
          done({ ok: false, why: err?.message.split('\n')[0].slice(0, 200) ?? 'It said nothing' })
        }
      })
    })
  const has = () => mac && existsSync(helper())

  async function check() {
    if (has()) set((await run(['status'], 5_000)).ok === true)
  }
  async function byElectron(which: 'active' | 'main'): Promise<Picture | string> {
    // Which screen is in use nobody tells it: the one with the pointer.
    const d = which === 'main' ? screen.getPrimaryDisplay() : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const real = { width: d.size.width * d.scaleFactor, height: d.size.height * d.scaleFactor }
    const k = Math.min(1, MOST / Math.max(real.width, real.height))
    const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(real.width * k), height: Math.round(real.height * k) } })
    const at = all.find((x) => x.display_id === String(d.id)) ?? all[screen.getAllDisplays().findIndex((x) => x.id === d.id)] ?? all[0]
    return at && !at.thumbnail.isEmpty() ? { type: 'image/jpeg', data: at.thumbnail.toJPEG(75).toString('base64') } : 'The screen gave no picture'
  }

  return {
    sees: () => sees,
    check,
    async ask() {
      if (!mac) return
      await check()
      if (sees) return
      const asked = (() => {
        try {
          return typeof (JSON.parse(readFileSync(file, 'utf8')) as { askedAt?: unknown }).askedAt === 'number'
        } catch {
          return false
        }
      })()
      if (asked || !has()) return void shell.openExternal(PAGE)
      log.info('[ask]', 'asked macOS to let Mayorly see the screen')
      try {
        writeFileSync(file, JSON.stringify({ askedAt: Date.now() }))
      } catch {
        // Then macOS is asked again, which it answers by itself.
      }
      set((await run(['ask'], 10 * 60_000)).ok === true)
    },
    async take(which) {
      const started = Date.now()
      let is: Picture | string
      if (has()) {
        const r = await run(['take', which, String(MOST), 'app.mayorly'], 8_000)
        if (r.ok) set(true)
        else if (r.why === 'permission') set(false)
        is = r.ok && r.data ? { type: 'image/jpeg', data: r.data } : r.why === 'permission' ? NOT_ALLOWED : r.why === 'old' ? await byElectron(which) : r.why ?? 'The screen gave no picture'
      } else is = await byElectron(which)
      if (typeof is === 'string') log.warn('[ask]', 'no picture of the screen:', is)
      else log.info('[ask]', `the screen, ${Math.round((is.data.length * 0.75) / 1024)} KB in ${Date.now() - started} ms`)
      return is
    },
  }
}
