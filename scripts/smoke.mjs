// Starts the packaged app as somebody new would, in a data folder of its own (MAYORLY_DATA_DIR), and passes only when it
// comes up: its log says so, its save is written, and half a minute later it is still there with nothing in the log that
// means it fell over. What no other check sees: that the app electron-builder made starts at all, on a Mac and on
// Windows, signed and with its fuses as electron-builder.yml has them. mac.yml and windows.yml run it on the very build that is released.
//
//   node scripts/smoke.mjs [the app: dist/win-unpacked/Mayorly.exe, dist/mac-arm64/Mayorly.app]
//
// On a CI runner alone (CI=true), never on anybody's own computer: it takes the shortcuts, puts a window over the screen
// and ends what it started by force. About a minute.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** How long until the first line of the log and the save, on a runner that has never run it. */
const START_MS = 90_000
/** How long it has to stay, after which what goes wrong at a start has gone wrong. */
const STAY_MS = 40_000
/** And how long the boot guard may take to say that the HUD was up for its 30 seconds (src/main/bootguard.ts). */
const UP_MS = 120_000

/**
 * The lines of a log that mean it did not come up, whatever else runs on: an error nobody caught, a page that went
 * down, a launch that broke off (boot, in src/main/index.ts). A graphics process that goes and comes back is a runner
 * without a card.
 */
export function faults(log) {
  const lines = log.split('\n')
  return lines.filter((line, i) => {
    if (/ fatal\s/.test(line)) return true
    if (line.includes('render-process-gone')) return !line.includes('"reason":"clean-exit"')
    if (!line.includes('unhandledRejection')) return false
    // Its stack, on the lines under it: only what broke the launch off.
    const stack = []
    for (let k = i + 1; k < lines.length && /^\s+at /.test(lines[k]); k++) stack.push(lines[k])
    return stack.some((l) => /\bat (async )?boot\b/.test(l))
  })
}

/** Whether this is a save Mayorly wrote whole. */
export function wholeSave(text) {
  try {
    const { state } = JSON.parse(text)
    return state?.schema === 1 && Array.isArray(state.ledgers) && !!state.settings && !!state.desk
  } catch {
    return false
  }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const read = (file) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/** The fuses electron-builder.yml asks for, read off the finished app: a wire that was not flipped starts just as well. */
async function fuses(app) {
  const yml = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
  const asked = [...(/^electronFuses:\n((?: {2}.*\n)+)/m.exec(yml.replaceAll('\r', ''))?.[1] ?? '').matchAll(/^ {2}(\w+): (true|false)$/gm)]
  // electron-builder's own copy of it.
  const { FuseV1Options, getCurrentFuseWire } = await import('@electron/fuses')
  const wire = await getCurrentFuseWire(app)
  const wrong = asked.filter(([, name, want]) => String.fromCharCode(wire[FuseV1Options[name[0].toUpperCase() + name.slice(1)]]) !== (want === 'true' ? '1' : '0'))
  if (wrong.length) throw new Error(`Not as electron-builder.yml has them: ${wrong.map(([, name]) => name).join(', ')}`)
  return asked.length
}

async function main() {
  if (!process.env.CI) throw new Error('This starts a Mayorly of its own, so it runs on a CI runner only')
  const mac = process.platform === 'darwin'
  const linux = process.platform === 'linux'
  const unpacked = process.arch === 'arm64' ? 'linux-arm64-unpacked' : 'linux-unpacked'
  const app = resolve(process.argv[2] ?? (linux ? `dist/${unpacked}/mayorly` : mac ? `dist/${process.arch === 'arm64' ? 'mac-arm64' : 'mac'}/Mayorly.app` : 'dist/win-unpacked/Mayorly.exe'))
  if (!existsSync(app)) throw new Error(`No app at ${app}`)
  const flipped = await fuses(app)

  const data = mkdtempSync(join(tmpdir(), 'mayorly-smoke-'))
  const logFile = join(data, 'logs', 'mayorly.log')
  const boot = join(data, 'boot.json')
  const env = { ...process.env, MAYORLY_DATA_DIR: data }
  const args = linux ? ['--ozone-platform=x11'] : []
  const child = spawn(mac ? join(app, 'Contents', 'MacOS', 'Mayorly') : app, args, { env, stdio: linux ? 'inherit' : 'ignore' })
  let over = null
  child.on('error', (err) => (over = err.message))
  child.on('exit', (code, signal) => (over ??= `it went, ${signal ?? `code ${code}`}`))
  const began = Date.now()
  const seconds = () => Math.round((Date.now() - began) / 1000)
  let guarded = false
  /** Until something is so, with the app still there. */
  const until = async (what, ms, so) => {
    const end = Date.now() + ms
    for (;;) {
      guarded ||= existsSync(boot)
      const bad = faults(read(logFile))
      if (bad.length) throw new Error(`After ${seconds()} s: ${bad[0].slice(0, 400)}`)
      if (over) throw new Error(`After ${seconds()} s: ${over}`)
      if (so()) return
      if (Date.now() > end) throw new Error(`${what} did not come within ${ms / 1000} s`)
      await sleep(500)
    }
  }
  try {
    await until('The first line of its log', START_MS, () => /Mayorly \S+ .*packaged=true/.test(read(logFile)))
    const up = Date.now()
    console.log(`[smoke] ${read(logFile).split('\n')[0]}`)
    await until('Its save', START_MS, () => wholeSave(read(join(data, 'mayorly.json'))))
    console.log(`[smoke] its save was written, ${seconds()} s after the start`)
    // Taken away by the app itself once its page has run for 30 seconds.
    await until('The HUD, up for 30 seconds (boot.json is still there),', UP_MS, () => Date.now() - up > STAY_MS && !(guarded && existsSync(boot)))
    if (linux) {
      const second = spawnSync(app, [...args, '--do=capture'], { env, timeout: 30_000, stdio: 'inherit' })
      if (second.status !== 0) throw new Error(`Second launch failed: ${second.error ?? second.status}`)
      await until('Capture in the first copy', 15_000, () => read(logFile).includes('[shortcut] second-instance capture'))
    }
    console.log(`[smoke] still up after ${seconds()} s${guarded ? ', and the HUD with it' : ''}; ${flipped} fuses as they should be`)
  } finally {
    console.log(read(logFile).split('\n').slice(-60).join('\n'))
    if (mac || linux) child.kill('SIGKILL')
    else spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    await sleep(2000)
    try {
      rmSync(data, { recursive: true, force: true })
    } catch {
      // A file still held open on Windows: the runner goes anyway.
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(() => process.exit(0), (err) => {
    // A public repository's logs need a sign-in to read, its annotations do not.
    console.log(`::error title=It does not start::${String(err?.message ?? err).replaceAll('%', '%25').replaceAll('\r', '').replaceAll('\n', '%0A')}`)
    process.exit(1)
  })
}
