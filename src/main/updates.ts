import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { BUILD } from '../shared/build'
import { log } from './log'
import { APP_UPDATE_YML, shouldOffer } from './macfeed'
import { installMacUpdates, signedWithDeveloperId } from './macupdate'

// Updates for the direct-download build: every push to main publishes a GitHub release, checked
// after launch and every half hour, downloaded quietly, installed when the user says so. The
// shell does the asking. The Mac App Store build updates through the store, and a Mac build
// without a Developer ID signature, which Squirrel refuses, updates through macupdate.ts.
// Failures are logged, never shown.

export interface Updates {
  /** The version downloaded and waiting, or null. */
  ready: () => string | null
  onReady: (fn: (version: string) => void) => void
  /** Set by the shell: what has to happen before the app goes down. */
  beforeInstall: (() => Promise<void>) | null
  install: () => Promise<void>
  /** Looks now, because somebody asked, and says in a line what came of it. */
  check: () => Promise<string>
  /** An update put off at the last launch, to install before this one gets going (Mac). */
  atLaunch?: boolean
}

/** What Check for updates says in a copy that does not update itself: a run from the code, the portable exe. */
export const NO_UPDATES = 'This copy does not update itself'
export const NEWEST = 'This is the newest version'
export const NO_ANSWER = 'Could not look for an update. Are you online?'
export const updateReady = (v: string) => `Version ${v} is here and waits for you to install it`

const CHECK_AFTER_MS = 30_000
const CHECK_EVERY_MS = 30 * 60_000

export function installUpdates(dataDir: string): Updates {
  let ready: string | null = null
  const subs = new Set<(version: string) => void>()
  const updates: Updates = {
    ready: () => ready,
    onReady: (fn) => void subs.add(fn),
    beforeInstall: null,
    install: async () => {
      await updates.beforeInstall?.()
      // Silent, and back up afterwards: the installer's own pages are for a first install.
      autoUpdater.quitAndInstall(true, true)
    },
    check: async () => NO_UPDATES,
  }
  // The portable Windows exe is packed from the same folder as the installer and so carries the
  // feed; left alone it would download the setup and run it on quit. Portable means portable.
  if (!app.isPackaged || process.mas || process.env.PORTABLE_EXECUTABLE_DIR) return updates
  // A Mac build without a Developer ID (every build until the certificate exists, and every
  // ship:mac) updates itself from the same releases: see macupdate.ts.
  if (process.platform === 'darwin' && !signedWithDeveloperId()) return installMacUpdates(dataDir)
  const mac = process.platform === 'darwin'
  if (!existsSync(join(process.resourcesPath, 'app-update.yml'))) {
    // A build installed by ship:mac carries no app-update.yml: electron-builder writes it only for
    // a dmg or a zip. On Windows there is then no feed to ask; a Mac with the Developer ID (since
    // 2026-12-02) reads one of our own, written beside the save. setFeedURL is not enough: it
    // answers the check, but the download reads the file itself for its cache folder's name.
    if (!mac) return updates
    const config = join(dataDir, 'app-update.yml')
    try {
      writeFileSync(config, APP_UPDATE_YML)
    } catch (err) {
      console.warn('[updates] off:', err instanceof Error ? err.message : String(err))
      return updates
    }
    autoUpdater.updateConfigPath = config
  }
  // On a Mac a release is downloaded only when macupdate.ts would have offered it: never one from
  // the commit this build was made from, nor one published before it, so a ship:mac ahead of CI
  // is not undone by the release CI is still notarizing. dist.yml stamps latest-mac.yml with the
  // commit.
  autoUpdater.autoDownload = !mac
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.logger = null
  autoUpdater.on('error', (err) => console.warn('[updates]', err.message))
  let passed: string | null = null
  let coming: string | null = null
  autoUpdater.on('update-available', (info) => {
    if (mac) {
      const commit = (info as { commit?: unknown }).commit
      const feed = { version: info.version, commit: typeof commit === 'string' ? commit : null, releaseDate: info.releaseDate ?? null, files: [] }
      if (!shouldOffer(feed, BUILD)) {
        if (passed !== info.version) log.info('[updates] not offered', info.version, '(not newer than this build)')
        passed = info.version
        return
      }
      autoUpdater.downloadUpdate().catch((err: unknown) => console.warn('[updates]', err instanceof Error ? err.message : String(err)))
    }
    coming = info.version
    log.info('[updates] downloading', info.version)
  })
  autoUpdater.on('update-downloaded', (info) => {
    log.info('[updates] ready', info.version)
    ready = info.version
    for (const fn of subs) fn(info.version)
  })
  const check = () => autoUpdater.checkForUpdates().catch((err: unknown) => console.warn('[updates]', err instanceof Error ? err.message : String(err)))
  updates.check = async () => {
    if (ready) return updateReady(ready)
    const got = await check()
    return ready ? updateReady(ready) : coming ? `Version ${coming} is on its way` : got ? NEWEST : NO_ANSWER
  }
  setTimeout(() => void check(), CHECK_AFTER_MS)
  setInterval(() => void check(), CHECK_EVERY_MS)
  return updates
}
