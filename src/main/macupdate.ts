import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { app, net } from 'electron'
import { BUILD } from '../shared/build'
import { log } from './log'
import { parseFeed, pickZip, shouldOffer, type MacFeed } from './macfeed'
import { goingDown, NEWEST, NO_ANSWER, NO_UPDATES, takeFailed, updateReady, type Updates } from './updates'

// Updates for a Mac build without a Developer ID. Squirrel refuses those, so this does what it
// would: read the release feed, download the zip for this Mac, check its sha512 against the
// feed, unpack it, check the app inside is Mayorly and its signature holds, and keep it ready.
// Installing is a small shell script that waits for this process to exit, puts the new bundle
// where the old one was, and opens it. The asking (Update now or Later, never over a running
// focus block) is the shell's, as on Windows. Later installs on the next launch, not on quit:
// ship:mac quits the app too, and two installs racing for one bundle could leave neither. A
// build installed meanwhile is newer than the release, so the staged one is simply dropped. The
// script opens the old app again when it cannot put the new one in, and that one would find the
// same update waiting and try again, for ever: so each try is counted before it is made, and one
// that came to nothing twice is dropped, said once, and left alone until the next launch.

const REPO = 'shane1595042264/mayorly-app'
const FEED = `https://github.com/${REPO}/releases/latest/download/mayorly-mac.yml`
const CHECK_AFTER_MS = 30_000
const CHECK_EVERY_MS = 30 * 60_000
/** How often one staged update is tried. */
export const STAGED_TRIES = 2

interface Staged {
  feed: MacFeed
  app: string
  /** How often it was tried. An app from before 2026-12-28 did not count. */
  tries?: number
}

/** The running bundle: …/Mayorly.app, three levels above Contents/MacOS/Mayorly. */
export const bundlePath = () => resolve(process.execPath, '../../..')

/** Whether this build carries a Developer ID signature, which electron-updater can handle itself. */
export function signedWithDeveloperId(): boolean {
  const r = spawnSync('codesign', ['-dv', '--verbose=2', bundlePath()], { encoding: 'utf8' })
  return /Authority=Developer ID Application/.test(`${r.stderr}${r.stdout}`)
}

// Waits for the app to exit, copies the new bundle in beside the old, swaps them, and opens the
// result. Every step is logged to update.log in the data folder; a failure keeps the old app.
const SWAP = `
pid=$1; new=$2; dest=$3; out=$4
exec >>"$out" 2>&1
say() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $*"; }
reopen() { open "$dest"; exit "$1"; }
say "waiting for $pid to quit"
i=0
while kill -0 "$pid" 2>/dev/null; do
  i=$((i+1)); [ $i -gt 300 ] && { say "the app did not quit in a minute; not updating"; exit 1; }
  sleep 0.2
done
tmp="$dest.updating"; old="$dest.previous"
rm -rf "$tmp" "$old"
ditto "$new" "$tmp" || { say "copy failed; keeping the old app"; rm -rf "$tmp"; reopen 1; }
xattr -dr com.apple.quarantine "$tmp" 2>/dev/null
mv "$dest" "$old" || { say "could not move the old app; keeping it"; rm -rf "$tmp"; reopen 1; }
if mv "$tmp" "$dest"; then rm -rf "$old"; say "installed $new"; else mv "$old" "$dest"; say "swap failed; old app restored"; fi
reopen 0
`

export function installMacUpdates(dataDir: string): Updates {
  const root = join(dataDir, 'updates')
  const meta = join(root, 'staged.json')
  let ready: string | null = null
  let staged: Staged | null = null
  let busy = false
  /** The script at work, waiting for this process to be gone. */
  let waiting: ChildProcess | null = null
  const subs = new Set<(version: string) => void>()

  /** One more try, written down before it is made: what cannot be counted is not tried. */
  const count = (s: Staged) => {
    s.tries = (s.tries ?? 0) + 1
    writeFileSync(meta, JSON.stringify(s))
  }
  const swap = (s: Staged) => {
    if (!updates.atLaunch) count(s)
    log.info('[updates] installing', ready, `try ${s.tries}`)
    const child = spawn('/bin/sh', ['-c', SWAP, 'mayorly-update', String(process.pid), s.app, bundlePath(), join(dataDir, 'logs', 'update.log')], { detached: true, stdio: 'ignore' })
    child.on('error', (err) => going.failed(err.message))
    child.unref()
    waiting = child
  }

  const updates: Updates = {
    ready: () => ready,
    onReady: (fn) => void subs.add(fn),
    beforeInstall: null,
    install: async () => {
      const s = staged
      if (s) await going.down(() => {
        swap(s)
        app.quit()
      })
    },
    onFailed: null,
    failedBefore: takeFailed(dataDir),
    check: async () => (ready ? updateReady(ready) : NO_UPDATES),
  }
  const going = goingDown(dataDir, updates, undefined, () => {
    // Left alone it would put the new app in under the one that comes back.
    waiting?.kill()
    waiting = null
  })

  // Somewhere this process can replace itself: not a disk image, not a translocated copy.
  const bundle = bundlePath()
  try {
    if (!bundle.endsWith('.app') || bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/')) throw new Error(`runs from ${bundle}`)
    accessSync(dirname(bundle), constants.W_OK)
    accessSync(bundle, constants.W_OK)
  } catch (err) {
    log.info('[updates] off:', err instanceof Error ? err.message : String(err))
    return updates
  }
  // What an earlier launch left: an update put off with Later is installed now, unless this
  // build is already newer; anything else there is the leftover of an install and goes.
  let gaveUp: string | null = null
  try {
    const left = JSON.parse(readFileSync(meta, 'utf8')) as Staged
    if (existsSync(left.app) && shouldOffer(left.feed, BUILD)) {
      if ((left.tries ?? 0) >= STAGED_TRIES) {
        updates.failedBefore = gaveUp = left.feed.version
        log.warn('[updates] dropped', gaveUp, `after ${left.tries} tries: see update.log`)
      } else {
        count(left)
        staged = left
        ready = left.feed.version
        updates.atLaunch = true
        log.info('[updates] installing', ready, 'left from the last launch')
        return updates
      }
    }
  } catch {
    // Nothing staged, or no room to count a try.
  }
  rmSync(root, { recursive: true, force: true })

  let answered = false
  const check = async () => {
    if (busy || staged) return
    answered = false
    busy = true
    try {
      const res = await net.fetch(FEED, { cache: 'no-store' })
      if (!res.ok) {
        if (res.status !== 404) console.warn('[updates] feed', res.status)
        return
      }
      answered = true
      const feed = parseFeed(await res.text())
      if (!feed || feed.version === gaveUp || !shouldOffer(feed, BUILD)) return
      const file = pickZip(feed, process.arch)
      if (!file) return
      log.info('[updates] downloading', feed.version)
      const dir = join(root, feed.version)
      rmSync(root, { recursive: true, force: true })
      mkdirSync(dir, { recursive: true })
      const zip = join(dir, file.url)
      const got = await net.fetch(`https://github.com/${REPO}/releases/download/v${feed.version}/${file.url}`, { cache: 'no-store' })
      if (!got.ok || !got.body) throw new Error(`download ${got.status}`)
      const hash = createHash('sha512')
      let size = 0
      const tap = new Transform({
        transform(chunk: Buffer, _enc, done) {
          hash.update(chunk)
          size += chunk.length
          done(null, chunk)
        },
      })
      await pipeline(Readable.fromWeb(got.body as import('node:stream/web').ReadableStream), tap, createWriteStream(zip))
      if (hash.digest('base64') !== file.sha512 || (file.size && size !== file.size)) throw new Error('the download does not match the feed')
      if (spawnSync('ditto', ['-x', '-k', zip, dir]).status !== 0) throw new Error('could not unpack the zip')
      rmSync(zip, { force: true })
      const appDir = join(dir, 'Mayorly.app')
      if (!existsSync(appDir)) throw new Error('no Mayorly.app in the zip')
      const id = spawnSync('codesign', ['-dv', appDir], { encoding: 'utf8' })
      if (!/Identifier=app\.mayorly\b/.test(`${id.stderr}${id.stdout}`)) throw new Error('the app in the zip is not Mayorly')
      if (spawnSync('codesign', ['--verify', '--deep', '--strict', appDir]).status !== 0) throw new Error('the app in the zip fails its signature check')
      const here: Staged = { feed, app: appDir }
      writeFileSync(meta, JSON.stringify(here))
      staged = here
      ready = feed.version
      log.info('[updates] ready', feed.version)
      for (const fn of subs) fn(feed.version)
    } catch (err) {
      console.warn('[updates]', err instanceof Error ? err.message : String(err))
      rmSync(root, { recursive: true, force: true })
    } finally {
      busy = false
    }
  }

  updates.check = async () => {
    if (busy) return 'An update is on its way'
    await check()
    return ready ? updateReady(ready) : gaveUp ? `Version ${gaveUp} did not install. The download page has it to put in by hand` : answered ? NEWEST : NO_ANSWER
  }
  setTimeout(() => void check(), CHECK_AFTER_MS)
  setInterval(() => void check(), CHECK_EVERY_MS)
  return updates
}
