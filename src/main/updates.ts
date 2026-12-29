import { accessSync, constants, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, autoUpdater as squirrel } from 'electron'
import { AppImageUpdater, autoUpdater as automatic } from 'electron-updater'
import { imageMoved } from './linux'
import { linuxPackage } from '../shared/linux'
import { BUILD } from '../shared/build'
import { NOT_LOOKED, whyNoUpdate, type NoUpdates, type UpdateView } from '../shared/updateview'
import { log } from './log'
import { APP_UPDATE_YML, shouldOffer } from './macfeed'
import { bundlePath, installMacUpdates, signedWithDeveloperId } from './macupdate'

// Updates for the direct-download build: every push to main publishes a GitHub release, checked
// after launch and every half hour, downloaded quietly, installed when the user says so. The
// shell does the asking. The Mac App Store build updates through the store, and a Mac build
// without a Developer ID signature, which Squirrel refuses, updates through macupdate.ts.
// Failures are logged, and stand in Settings, About this Mayorly (shared/updateview.ts); nothing else says them.

export interface Updates {
  /** The version downloaded and waiting, or null. */
  ready: () => string | null
  onReady: (fn: (version: string) => void) => void
  /** Set by the shell: what has to happen before the app goes down. */
  beforeInstall: (() => Promise<void>) | null
  install: () => Promise<void>
  /**
   * Set by the shell: the update did not go in, so the app has to go on. beforeInstall has put everything away by then,
   * and a Mac has closed its windows, so what comes back whole is an ordinary start (app.relaunch, app.exit).
   */
  onFailed: ((why: string) => void) | null
  /** The version that did not go in before this start, for the shell to say once (DID_NOT_INSTALL); or null. */
  failedBefore: string | null
  /** Looks now, because somebody asked, and says in a line what came of it. */
  check: () => Promise<string>
  /** How it stands: when it last looked, what came of it, and why not. */
  view: () => UpdateView
  onView: (fn: (v: UpdateView) => void) => void
  /** An update put off at the last launch, to install before this one gets going (Mac). */
  atLaunch?: boolean
}

/** What Check for updates says in a copy that does not update itself: a run from the code, the portable exe. */
export const NO_UPDATES = 'This copy does not update itself'
export const NEWEST = 'This is the newest version'
export const NO_ANSWER = 'Could not look for an update. Are you online?'
export const onItsWay = (v: string) => `Version ${v} is on its way`
export const updateReady = (v: string) => `Version ${v} is here and waits for you to install it`

const CHECK_AFTER_MS = 30_000
const CHECK_EVERY_MS = 30 * 60_000
/** How long this process may still be here after Update now. */
export const INSTALL_MS = 30_000
/** The same where macOS has to ask for an administrator's password first, which somebody has to find and type. */
const PASSWORD_MS = 5 * 60_000

/** What the pet says once, at the start after an update that did not go in. */
export const DID_NOT_INSTALL = 'The update did not install. Mayorly goes on as it was'
/** This build and no other one: two of the same commit have the same version. */
export const BUILD_ID = `${BUILD.version} ${BUILD.commit} ${BUILD.builtAt}`

const failedFile = (dataDir: string) => join(dataDir, 'update-failed.json')

export function keepFailed(dataDir: string, version: string | null) {
  try {
    if (version) writeFileSync(failedFile(dataDir), JSON.stringify({ version, build: BUILD_ID }))
  } catch {
    // A full disk: then nobody is told.
  }
}

/** The version that did not go in before this start, read once. Null when another build runs now: something did go in. */
export function takeFailed(dataDir: string): string | null {
  try {
    const { version, build } = JSON.parse(readFileSync(failedFile(dataDir), 'utf8')) as { version?: unknown; build?: unknown }
    rmSync(failedFile(dataDir), { force: true })
    return typeof version === 'string' && build === BUILD_ID ? version : null
  } catch {
    return null
  }
}

export interface Going {
  /** From here on the app goes down, or `failed` is heard. `go` is the installer's own way to do it. */
  down(go: () => void): Promise<void>
  /** It will not: said by the installer. Nothing when no update is going in. */
  failed(why: string): void
  /** Whether an update is going in now. */
  now(): boolean
}

/**
 * The way down for an update. An installer that gives up says so in an event or not at all, and until 2026-12-28 nobody
 * listened: a Mayorly with everything put away stayed on the screen, its clock standing. So the app is believed to go
 * only once it is gone: still here after `limit`, or told that it failed, and the shell brings it back.
 */
export function goingDown(dataDir: string, updates: Updates, limit: () => number = () => INSTALL_MS, undo?: () => void): Going {
  let timer: NodeJS.Timeout | null = null
  const failed = (why: string) => {
    if (!timer) return
    clearTimeout(timer)
    timer = null
    log.warn('[updates] did not install', updates.ready(), why)
    undo?.()
    keepFailed(dataDir, updates.ready())
    updates.onFailed?.(why)
  }
  return {
    failed,
    now: () => timer !== null,
    async down(go) {
      if (timer) return
      const ms = limit()
      timer = setTimeout(() => failed(`still here after ${ms / 1000} s`), ms)
      try {
        // What cannot be put away (no server to push to) keeps no update from going in.
        await updates.beforeInstall?.()
      } catch (err) {
        log.warn('[updates] not all put away', err)
      }
      try {
        if (timer) go()
      } catch (err) {
        failed(err instanceof Error ? err.message : String(err))
      }
    },
  }
}

/** What Settings says of it, kept up by whichever updater runs. */
export function updateTeller(off: NoUpdates | null) {
  let v: UpdateView = { ...NOT_LOOKED, off }
  const subs = new Set<(v: UpdateView) => void>()
  return {
    view: () => v,
    onView: (fn: (v: UpdateView) => void) => void subs.add(fn),
    set(p: Partial<UpdateView>) {
      v = { ...v, ...p }
      for (const fn of subs) fn(v)
    },
    /** A look, or a fetch, that came to nothing. One that is here already stays here. */
    failed(message: string) {
      const why = whyNoUpdate(message)
      this.set(v.went === 'ready' ? { looking: false } : { looking: false, went: 'failed', version: v.went === 'coming' ? v.version : null, why })
    },
  }
}

export function installUpdates(dataDir: string): Updates {
  const mac = process.platform === 'darwin'
  // Builder leaves the deb marker in linux-unpacked too. Only the installed path is a deb.
  const linux = process.platform === 'linux' && app.isPackaged
  const marker = linux && join(process.resourcesPath, 'package-type')
  const kind = linux && linuxPackage(process.env.APPIMAGE, process.execPath, marker && existsSync(marker) ? readFileSync(marker, 'utf8') : '')
  // Both targets use the same staging folder. A deb marker can also end up inside the image.
  const autoUpdater = kind === 'AppImage' ? new AppImageUpdater() : automatic
  if (kind === 'AppImage') autoUpdater.on('appimage-filename-updated', imageMoved)
  const tell = updateTeller(kind === 'unpacked' ? 'unpacked' : process.mas ? 'store' : process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : app.isPackaged ? null : 'code')
  let ready: string | null = null
  const subs = new Set<(version: string) => void>()
  const updates: Updates = {
    ready: () => ready,
    onReady: (fn) => void subs.add(fn),
    beforeInstall: null,
    // Silent, and back up afterwards: the installer's own pages are for a first install.
    install: () => going.down(() => autoUpdater.quitAndInstall(true, true)),
    onFailed: null,
    failedBefore: null,
    check: async () => NO_UPDATES,
    view: tell.view,
    onView: tell.onView,
  }
  const going = goingDown(dataDir, updates, () => (kind === 'deb' || (mac && !mayReplace()) ? PASSWORD_MS : INSTALL_MS))
  // The portable Windows exe is packed from the same folder as the installer and so carries the
  // feed; left alone it would download the setup and run it on quit. Portable means portable.
  if (tell.view().off) return updates
  // A Mac build without a Developer ID (every build until the certificate exists, and every
  // ship:mac) updates itself from the same releases: see macupdate.ts.
  if (mac && !signedWithDeveloperId()) return installMacUpdates(dataDir)
  updates.failedBefore = takeFailed(dataDir)
  if (!existsSync(join(process.resourcesPath, 'app-update.yml'))) {
    // A build installed by ship:mac carries no app-update.yml: electron-builder writes it only for
    // a dmg or a zip. On Windows there is then no feed to ask; a Mac with the Developer ID (since
    // 2026-12-02) reads one of our own, written beside the save. setFeedURL is not enough: it
    // answers the check, but the download reads the file itself for its cache folder's name.
    if (!mac) {
      tell.set({ off: 'feed' })
      return updates
    }
    const config = join(dataDir, 'app-update.yml')
    try {
      writeFileSync(config, APP_UPDATE_YML)
    } catch (err) {
      console.warn('[updates] off:', err instanceof Error ? err.message : String(err))
      tell.set({ off: 'feed' })
      return updates
    }
    autoUpdater.updateConfigPath = config
  }
  // On a Mac a release is downloaded only when macupdate.ts would have offered it: never one from
  // the commit this build was made from, nor one published before it, so a ship:mac ahead of CI
  // is not undone by the release CI is still notarizing. dist.yml stamps latest-mac.yml with the
  // commit.
  let coming: string | null = null
  autoUpdater.autoDownload = !mac
  // Only ask for an administrator password after an explicit Update now.
  autoUpdater.autoInstallOnAppQuit = kind !== 'deb'
  autoUpdater.logger = null
  autoUpdater.on('error', (err) => {
    console.warn('[updates]', err.message)
    // What was on its way is no longer: the next look finds it again.
    coming = null
    tell.failed(err.message)
    // Nothing is looked for or fetched while one goes in, so this is the installer giving up.
    going.failed(err.message)
  })
  let passed: string | null = null
  autoUpdater.on('update-available', (info) => {
    if (mac) {
      // Here already: asked for again, it would be handed to macOS again every half hour.
      if (info.version === ready) return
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
    tell.set({ went: 'coming', version: info.version, why: null })
    log.info('[updates] downloading', info.version)
  })
  const isReady = (version: string) => {
    if (version === ready) return
    log.info('[updates] ready', version)
    ready = version
    tell.set({ went: 'ready', version, why: null })
    for (const fn of subs) fn(version)
  }
  let fetched: string | null = null
  autoUpdater.on('update-downloaded', (info) => {
    if (!mac) return isReady(info.version)
    // On a Mac that says only that the file is here. macOS's own updater fetches it from this process next, unpacks it
    // and checks who signed it, and may turn it down (a disk image, a translocated copy, a full disk): offered before
    // its word, Update now put everything away and then waited for one that never came.
    fetched = info.version
    log.info('[updates] downloaded', info.version)
  })
  if (mac) squirrel.on('update-downloaded', () => fetched && isReady(fetched))
  const check = async () => {
    if (going.now()) return null
    tell.set({ looking: true })
    // Why it could not is told by the event above, which comes with every one of these.
    const got = await autoUpdater.checkForUpdates().catch((err: unknown) => console.warn('[updates]', err instanceof Error ? err.message : String(err)))
    tell.set({ looking: false, at: Date.now(), ...(ready || coming ? {} : got ? { went: 'newest', version: null, why: null } : tell.view().went === 'failed' ? {} : { went: 'failed', version: null, why: whyNoUpdate('') }) })
    return got
  }
  updates.check = async () => {
    if (ready) return updateReady(ready)
    const got = await check()
    return ready ? updateReady(ready) : coming ? onItsWay(coming) : got ? NEWEST : NO_ANSWER
  }
  setTimeout(() => void check(), CHECK_AFTER_MS)
  setInterval(() => void check(), CHECK_EVERY_MS)
  return updates
}

/** Whether this user may put another app where this one is, without a password. */
function mayReplace(): boolean {
  try {
    accessSync(join(bundlePath(), '..'), constants.W_OK)
    accessSync(bundlePath(), constants.W_OK)
    return true
  } catch {
    return false
  }
}
